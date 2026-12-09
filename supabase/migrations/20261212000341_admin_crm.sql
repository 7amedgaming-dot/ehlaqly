-- Admin 2.0 §10 (owner, 2026-12-09): follow each shop from sign-up to paying and renewing.
-- Every live shop has a stage worked out from what it did (never typed by hand), plus what the team adds:
-- who follows it, its priority, the next follow-up day and why it did not subscribe or renew. Contact notes
-- (call, WhatsApp, visit, note) with their outcome are kept for good: there is no edit or delete. WhatsApp
-- templates are text the admin edits; the screen only opens a chat with the text ready, it never sends.
-- Reading needs «shops.read», writing «shops.edit». Nothing here changes a shop, a plan or a payment.

create table shop_crm (
  shop_id uuid primary key references shops (id) on delete cascade,
  owner_staff uuid references profiles (id) on delete set null,
  priority text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  next_follow_up date,
  lost_reason text check (lost_reason is null or char_length(lost_reason) <= 200),
  updated_at timestamptz not null default now(),
  updated_by uuid references profiles (id) on delete set null
);
create table shop_crm_notes (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  author uuid references profiles (id) on delete set null,
  kind text not null check (kind in ('call', 'whatsapp', 'visit', 'note')),
  outcome text check (outcome is null or outcome in ('reached', 'no_answer', 'interested', 'not_interested', 'will_pay', 'paid', 'needs_help')),
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index shop_crm_notes_shop on shop_crm_notes (shop_id, created_at desc);
create index shop_crm_follow_up on shop_crm (next_follow_up) where next_follow_up is not null;
alter table shop_crm enable row level security;
alter table shop_crm_notes enable row level security;
revoke all on shop_crm, shop_crm_notes from public, anon, authenticated;
create trigger platform_audit after insert or update or delete on shop_crm for each row execute function platform_audit_row('always', 'shop_id');
create trigger platform_audit after insert on shop_crm_notes for each row execute function platform_audit_row('always', 'id');

/** Internal: the shop's stage in its journey, from what it did. */
create or replace function crm_stage(p_shop uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare s shops; st text; pe timestamptz; used_ever boolean; used_30 boolean;
begin
  select * into s from shops where id = p_shop;
  if s.id is null or s.deleted_at is not null then return null; end if;
  -- no services yet = sign-up not finished (opening hours have defaults, so they are not counted)
  if not exists (select 1 from shop_services v where v.shop_id = s.id) then
    return 'incomplete';
  end if;
  if not s.is_verified or s.approval_status in ('held', 'refused', 'resubmitted') then return 'needs_review'; end if;
  st := sub_state(s.id);
  used_ever := exists (select 1 from tickets t where t.shop_id = s.id) or exists (select 1 from receipts r where r.shop_id = s.id);
  used_30 := exists (select 1 from tickets t where t.shop_id = s.id and t.created_at > now() - interval '30 days')
          or exists (select 1 from receipts r where r.shop_id = s.id and r.created_at > now() - interval '30 days');
  if st = 'trial' then return case when used_ever then 'trial' else 'trial_unused' end; end if;
  if st = 'active' then
    select period_end into pe from subscriptions where shop_id = s.id;
    if pe is not null and pe < now() + interval '7 days' then return 'expiring'; end if;
    return case when used_30 then 'paying' else 'inactive' end;
  end if;
  if st in ('grace', 'ended') then return 'ended'; end if;
  return 'activated';
end $$;

/** The CRM list: every live shop (test accounts left out) with its stage and follow-up, filtered. */
create or replace function admin_crm(p_stage text default null, p_owner uuid default null, p_due boolean default false, p_q text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := nullif(left(btrim(coalesce(p_q, '')), 80), '');
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return (with rows as (
      select s.id, s.name, s.area, s.created_at, p.full_name as owner, p.phone, crm_stage(s.id) as stage,
             c.owner_staff, st.full_name as owner_staff_name, coalesce(c.priority, 'normal') as priority, c.next_follow_up, c.lost_reason,
             (select jsonb_build_object('kind', n.kind, 'outcome', n.outcome, 'body', left(n.body, 140), 'at', n.created_at)
                from shop_crm_notes n where n.shop_id = s.id order by n.created_at desc limit 1) as last_note
      from shops s left join profiles p on p.id = s.owner_id left join shop_crm c on c.shop_id = s.id
      left join profiles st on st.id = c.owner_staff
      where s.deleted_at is null and not is_test_profile(s.owner_id)
        and (q is null or strpos(lower(s.name), lower(q)) > 0 or strpos(lower(coalesce(p.full_name, '')), lower(q)) > 0)
      limit 1000)
    select jsonb_build_object(
      'counts', (select coalesce(jsonb_object_agg(stage, n), '{}'::jsonb) from (select stage, count(*) n from rows group by stage) x),
      'due', (select count(*) from rows where next_follow_up <= (now() at time zone 'Africa/Cairo')::date),
      'items', coalesce((select jsonb_agg(to_jsonb(r) order by (r.priority = 'high') desc, r.next_follow_up nulls last, r.created_at desc)
        from rows r
        where (p_stage is null or r.stage = p_stage) and (p_owner is null or r.owner_staff = p_owner)
          and (not coalesce(p_due, false) or r.next_follow_up <= (now() at time zone 'Africa/Cairo')::date)), '[]'::jsonb)));
end $$;

/** Who on the team can follow shops (platform staff), for the «مسؤول» picker. */
create or replace function admin_crm_staff() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', coalesce(nullif(p.full_name, ''), right(coalesce(p.phone, ''), 4))) order by p.full_name)
    from profiles p where p.role = 'admin' and p.deleted_at is null and platform_role(p.id) is not null), '[]'::jsonb);
end $$;

create or replace function admin_crm_save(p_shop uuid, p_owner uuid, p_priority text, p_next date, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not platform_can('shops.edit') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if not exists (select 1 from shops where id = p_shop and deleted_at is null) then
    raise exception 'المحل مش موجود.' using errcode = 'P0001', hint = 'shop_not_found';
  end if;
  if p_owner is not null and not exists (select 1 from profiles where id = p_owner and role = 'admin' and deleted_at is null) then
    raise exception 'المسؤول لازم يكون من فريق الإدارة.' using errcode = 'P0001';
  end if;
  if coalesce(p_priority, 'normal') not in ('low', 'normal', 'high') then raise exception 'الأولوية مش مظبوطة.' using errcode = 'P0001'; end if;
  if char_length(coalesce(r, '')) > 200 then raise exception 'السبب 200 حرف بالكتير.' using errcode = 'P0001'; end if;
  if p_next is not null and p_next < (now() at time zone 'Africa/Cairo')::date - 1 then
    raise exception 'ميعاد المتابعة لازم يكون النهارده أو بعده.' using errcode = 'P0001';
  end if;
  insert into shop_crm (shop_id, owner_staff, priority, next_follow_up, lost_reason, updated_at, updated_by)
  values (p_shop, p_owner, coalesce(p_priority, 'normal'), p_next, r, now(), auth.uid())
  on conflict (shop_id) do update set owner_staff = excluded.owner_staff, priority = excluded.priority,
    next_follow_up = excluded.next_follow_up, lost_reason = excluded.lost_reason, updated_at = now(), updated_by = auth.uid();
end $$;

create or replace function admin_crm_note_add(p_shop uuid, p_kind text, p_outcome text, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare b text := btrim(coalesce(p_body, '')); new_id uuid;
begin
  if not platform_can('shops.edit') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if not exists (select 1 from shops where id = p_shop and deleted_at is null) then
    raise exception 'المحل مش موجود.' using errcode = 'P0001', hint = 'shop_not_found';
  end if;
  if p_kind not in ('call', 'whatsapp', 'visit', 'note') then raise exception 'نوع التواصل مش مظبوط.' using errcode = 'P0001'; end if;
  if p_outcome is not null and p_outcome not in ('reached', 'no_answer', 'interested', 'not_interested', 'will_pay', 'paid', 'needs_help') then
    raise exception 'نتيجة التواصل مش مظبوطة.' using errcode = 'P0001';
  end if;
  if char_length(b) not between 1 and 1000 then raise exception 'اكتب الملاحظة (1000 حرف بالكتير).' using errcode = 'P0001'; end if;
  insert into shop_crm_notes (shop_id, author, kind, outcome, body) values (p_shop, auth.uid(), p_kind, p_outcome, b) returning id into new_id;
  return new_id;
end $$;

create or replace function admin_crm_notes(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'outcome', n.outcome, 'body', n.body, 'at', n.created_at,
             'by', coalesce(p.full_name, '')) order by n.created_at desc)
    from shop_crm_notes n left join profiles p on p.id = n.author where n.shop_id = p_shop), '[]'::jsonb);
end $$;

/** WhatsApp message templates. «{name}» becomes the owner's name and «{shop}» the shop's. */
create or replace function admin_crm_templates() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return coalesce((select value from app_settings where key = 'crm_templates'), jsonb_build_array(
    jsonb_build_object('key', 'welcome', 'title', 'ترحيب', 'text', 'أهلًا يا {name}، نورت احلقلي! محل «{shop}» اتسجل. لو محتاج أي مساعدة في التجهيز إحنا معاك.'),
    jsonb_build_object('key', 'finish', 'title', 'استكمال التسجيل', 'text', 'أهلًا يا {name}، فاضل خطوة صغيرة: ضيف الخدمات والمواعيد عشان «{shop}» يظهر للزباين.'),
    jsonb_build_object('key', 'howto', 'title', 'شرح الاستخدام', 'text', 'أهلًا يا {name}، تحب نشرحلك تستقبل الحجوزات وتدير الدور من الموبايل في 5 دقايق؟'),
    jsonb_build_object('key', 'plans', 'title', 'شرح الباقات', 'text', 'أهلًا يا {name}، دي الباقات المتاحة لـ «{shop}». قولي عدد الكراسي وأنا أرشحلك الأنسب.'),
    jsonb_build_object('key', 'invite', 'title', 'ادعي زباينك', 'text', 'يا {name}، ابعت لينك «{shop}» لزباينك عشان يحجزوا دورهم من غير انتظار.'),
    jsonb_build_object('key', 'expiring', 'title', 'قرب انتهاء الاشتراك', 'text', 'أهلًا يا {name}، اشتراك «{shop}» قرب يخلص. تحب نجدده عشان الحجوزات ما تقفش؟'),
    jsonb_build_object('key', 'paid', 'title', 'تأكيد الدفع', 'text', 'شكرًا يا {name}، الدفع وصل واشتراك «{shop}» اتفعّل.'),
    jsonb_build_object('key', 'inactive', 'title', 'محل مش نشط', 'text', 'أهلًا يا {name}، لاحظنا إن «{shop}» ما استقبلش حجوزات الفترة اللي فاتت. نقدر نساعدك في إيه؟')));
end $$;

create or replace function admin_crm_templates_save(p_templates jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('shops.edit') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if jsonb_typeof(p_templates) <> 'array' or jsonb_array_length(p_templates) not between 1 and 30
     or exists (select 1 from jsonb_array_elements(p_templates) x
                where char_length(coalesce(x->>'key', '')) not between 1 and 30 or char_length(coalesce(x->>'title', '')) not between 2 and 40
                   or char_length(coalesce(x->>'text', '')) not between 5 and 700) then
    raise exception 'كل قالب محتاج اسم (2–40 حرف) ونص (5–700 حرف)، و30 قالب بالكتير.' using errcode = 'P0001';
  end if;
  insert into app_settings (key, value, updated_at, updated_by) values ('crm_templates', p_templates, now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
end $$;

do $$ begin
  revoke all on function crm_stage(uuid) from public, anon, authenticated;
  revoke all on function admin_crm(text, uuid, boolean, text), admin_crm_staff(), admin_crm_save(uuid, uuid, text, date, text),
    admin_crm_note_add(uuid, text, text, text), admin_crm_notes(uuid), admin_crm_templates(), admin_crm_templates_save(jsonb) from public, anon;
  grant execute on function admin_crm(text, uuid, boolean, text), admin_crm_staff(), admin_crm_save(uuid, uuid, text, date, text),
    admin_crm_note_add(uuid, text, text, text), admin_crm_notes(uuid), admin_crm_templates(), admin_crm_templates_save(jsonb) to authenticated;
end $$;
