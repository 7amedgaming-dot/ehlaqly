-- Booking Rules V4 item 7.2: sales leads, shops that are not on Ehlaqly yet, and «do not contact».
-- The CRM (admin_crm) starts from a registered shop. This adds the step before it: a list the team imports from
-- its own file. The mobile number is the key, so nobody is in the list twice, a shop that is already registered is
-- never imported, and a number that asked not to be contacted stays out for good (also after a second import).
-- The stage is worked out from what happened (contact notes, an open draft, a registered shop), never typed.
-- Leads are people who gave us nothing yet, so reading them needs «shops.edit», not only «shops.read».
-- Nothing here sends a message.

create table do_not_contact (
  phone text primary key check (phone ~ '^\+[1-9][0-9]{7,14}$'),
  active boolean not null default true,
  changed_at timestamptz not null default now(),
  changed_by uuid references profiles (id) on delete set null
);
create table shop_leads (
  id uuid primary key default gen_random_uuid(),
  phone text not null unique check (phone ~ '^\+201[0125][0-9]{8}$'),
  shop_name text not null check (char_length(shop_name) between 2 and 80),
  owner_name text not null default '' check (char_length(owner_name) <= 80),
  area text not null default '' check (char_length(area) <= 120),
  source text not null check (char_length(source) between 2 and 40),
  owner_staff uuid references profiles (id) on delete set null,
  next_follow_up date,
  created_at timestamptz not null default now(),
  created_by uuid references profiles (id) on delete set null
);
create table shop_lead_notes (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references shop_leads (id) on delete cascade,
  author uuid references profiles (id) on delete set null,
  kind text not null check (kind in ('call', 'whatsapp', 'visit', 'note')),
  outcome text check (outcome is null or outcome in ('reached', 'no_answer', 'interested', 'not_interested', 'will_pay', 'paid', 'needs_help')),
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index shop_lead_notes_lead on shop_lead_notes (lead_id, created_at desc);
alter table do_not_contact enable row level security;
alter table shop_leads enable row level security;
alter table shop_lead_notes enable row level security;
revoke all on do_not_contact, shop_leads, shop_lead_notes from public, anon, authenticated;

/** Internal: an Egyptian mobile as people type it or Excel keeps it (Arabic digits, spaces, a lost first zero), as +20…; null when it is not one. */
create function lead_phone(p text) returns text
language sql immutable set search_path = public as $$
  select '+20' || (regexp_match(
    regexp_replace(regexp_replace(translate(coalesce(p, ''), '٠١٢٣٤٥٦٧٨٩', '0123456789'), '\.0+$', ''), '[^0-9]', '', 'g'),
    '^(?:0020|20|0)?(1[0125][0-9]{8})$'))[1]
$$;

/** Internal: one audit row for a lead action, without the phone number. */
create function lead_audit(p_action text, p_table text, p_target text, p_after jsonb) returns void
language sql security definer set search_path = public as $$
  insert into platform_audit_log (actor, actor_role, aal, action, target_table, target_id, after)
  values (auth.uid(), platform_role(auth.uid()), jwt_claims() ->> 'aal', p_action, p_table, p_target, p_after)
$$;

/** Internal: only the team members who follow shops, and only a team member can be put in charge. */
create function lead_guard(p_owner uuid default null) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('shops.edit') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_owner is not null and not exists (select 1 from profiles where id = p_owner and role = 'admin' and deleted_at is null) then
    raise exception 'المسؤول لازم يكون من فريق الإدارة.' using errcode = 'P0001';
  end if;
end $$;

/**
 * Check a file of leads, or add it. p_rows: [{line, name, owner, phone, area}], 500 at most.
 * The answer says what happens to every line: new, bad_name, bad_phone, repeated (earlier in this file),
 * lead (already in the list), shop (already registered) or dnc (asked not to be contacted). Only «new» lines are added,
 * and only with p_save.
 */
create function admin_leads_import(p_rows jsonb, p_source text, p_owner uuid default null, p_save boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare src text := btrim(coalesce(p_source, '')); res jsonb; n int := 0;
begin
  perform lead_guard(p_owner);
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) not between 1 and 500 then
    raise exception 'الملف لازم يكون فيه من محل لحد 500 محل.' using errcode = 'P0001';
  end if;
  if char_length(src) not between 2 and 40 then
    raise exception 'اكتب جبت الأرقام منين (من 2 لـ 40 حرف).' using errcode = 'P0001';
  end if;
  with rows as (
    select x.ord, (x.r ->> 'line') as line, btrim(coalesce(x.r ->> 'name', '')) as name, left(btrim(coalesce(x.r ->> 'owner', '')), 80) as owner,
           left(btrim(coalesce(x.r ->> 'area', '')), 120) as area, lead_phone(x.r ->> 'phone') as phone
    from jsonb_array_elements(p_rows) with ordinality x (r, ord)
  ), numbered as (
    select r.*, row_number() over (partition by r.phone, char_length(r.name) between 2 and 80 order by r.ord) as nth from rows r
  ), checked as (
    select r.*, case
        when char_length(r.name) not between 2 and 80 then 'bad_name'
        when r.phone is null then 'bad_phone'
        when r.nth > 1 then 'repeated'
        when exists (select 1 from do_not_contact d where d.phone = r.phone and d.active) then 'dnc'
        when exists (select 1 from shops s left join profiles p on p.id = s.owner_id and p.deleted_at is null
                     where s.deleted_at is null and (s.contact_phone in (r.phone, booking_phone_key(r.phone))
                       or p.phone in (r.phone, booking_phone_key(r.phone)))) then 'shop'
        when exists (select 1 from shop_leads l where l.phone = r.phone) then 'lead'
        else 'new' end as result
    from numbered r
  ), added as (
    insert into shop_leads (phone, shop_name, owner_name, area, source, owner_staff, created_by)
    select c.phone, c.name, c.owner, c.area, src, p_owner, auth.uid() from checked c where p_save and c.result = 'new' order by c.ord
    on conflict (phone) do nothing returning 1
  )
  select jsonb_agg(jsonb_build_object('line', c.line, 'result', c.result) order by c.ord), (select count(*) from added) into res, n from checked c;
  if n > 0 then perform lead_audit('insert', 'shop_leads', null, jsonb_build_object('added', n, 'source', src, 'owner_staff', p_owner)); end if;
  return jsonb_build_object('added', n, 'rows', res);
end $$;

/** The leads with their stage: new, contacted, interested, refused, started (a saved draft), registered, dnc. */
create function admin_leads(p_stage text default null, p_owner uuid default null, p_due boolean default false, p_q text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := nullif(btrim(left(btrim(coalesce(p_q, '')), 80)), ''); today date := (now() at time zone 'Africa/Cairo')::date;
begin
  perform lead_guard();
  return (with shop_phones as (
      select distinct on (x.phone) x.phone, x.id from (
        select lead_phone(p.phone) as phone, s.id, s.created_at from shops s join profiles p on p.id = s.owner_id where s.deleted_at is null and p.deleted_at is null
        union all select lead_phone(s.contact_phone), s.id, s.created_at from shops s where s.deleted_at is null and s.contact_phone is not null) x
      where x.phone is not null order by x.phone, x.created_at
    ), rows as (
      select l.id, l.shop_name as name, l.owner_name as owner, l.area, l.source, l.created_at, l.owner_staff, st.full_name as owner_staff_name,
             case when d.phone is null then l.phone end as phone, s.id as shop_id,
             case when s.id is null and d.phone is null then l.next_follow_up end as next_follow_up,
             n.last_note,
             case when s.id is not null then 'registered'
                  when d.phone is not null then 'dnc'
                  when exists (select 1 from shop_drafts f where f.owner_phone = l.phone and f.claimed_at is null and f.cancelled_at is null) then 'started'
                  when o.outcome = 'not_interested' then 'refused'
                  when o.outcome in ('interested', 'will_pay', 'paid', 'needs_help') then 'interested'
                  when n.last_note is not null then 'contacted'
                  else 'new' end as stage
      from shop_leads l
      left join profiles st on st.id = l.owner_staff
      left join do_not_contact d on d.phone = l.phone and d.active
      left join shop_phones s on s.phone = l.phone
      left join lateral (select jsonb_build_object('kind', x.kind, 'outcome', x.outcome, 'body', left(x.body, 140), 'at', x.created_at) as last_note
        from shop_lead_notes x where x.lead_id = l.id order by x.created_at desc, x.id limit 1) n on true
      -- «no answer» and a plain note do not undo an earlier yes or no
      left join lateral (select x.outcome from shop_lead_notes x where x.lead_id = l.id and x.outcome not in ('no_answer', 'reached')
        order by x.created_at desc, x.id limit 1) o on true
      where (q is null or strpos(lower(l.shop_name), lower(q)) > 0 or strpos(lower(l.owner_name), lower(q)) > 0 or strpos(lower(l.area), lower(q)) > 0
             or l.phone = lead_phone(q))
        and (p_owner is null or l.owner_staff = p_owner)
    ), shown as (
      select * from rows r where (p_stage is null or r.stage = p_stage) and (not coalesce(p_due, false) or r.next_follow_up <= today)
    )
    select jsonb_build_object(
      'counts', (select coalesce(jsonb_object_agg(stage, c), '{}'::jsonb) from (select stage, count(*) c from rows group by stage) x),
      'due', (select count(*) from rows where next_follow_up <= today),
      'total', (select count(*) from shown),
      'items', coalesce((select jsonb_agg(to_jsonb(r) order by r.next_follow_up nulls last, r.created_at desc, r.name)
        from (select * from shown order by next_follow_up nulls last, created_at desc, name limit 300) r), '[]'::jsonb)));
end $$;

create function admin_lead_notes(p_lead uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform lead_guard();
  return coalesce((select jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'outcome', n.outcome, 'body', n.body, 'at', n.created_at,
             'by', coalesce(p.full_name, '')) order by n.created_at desc)
    from shop_lead_notes n left join profiles p on p.id = n.author where n.lead_id = p_lead), '[]'::jsonb);
end $$;

/** One contact with a lead and the next follow-up day (empty = none). Notes are never edited or deleted. */
create function admin_lead_note_add(p_lead uuid, p_kind text, p_outcome text, p_body text, p_next date default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare b text := btrim(coalesce(p_body, '')); ph text; new_id uuid;
begin
  perform lead_guard();
  select phone into ph from shop_leads where id = p_lead for update;
  if ph is null then raise exception 'المحل مش موجود في القائمة.' using errcode = 'P0001'; end if;
  if exists (select 1 from do_not_contact where phone = ph and active) then raise exception 'صاحب الرقم طلب ما نتواصلش معاه.' using errcode = 'P0001', hint = 'do_not_contact'; end if;
  if coalesce(p_kind, '') not in ('call', 'whatsapp', 'visit', 'note') then raise exception 'نوع التواصل مش مظبوط.' using errcode = 'P0001'; end if;
  if p_outcome is not null and p_outcome not in ('reached', 'no_answer', 'interested', 'not_interested', 'will_pay', 'paid', 'needs_help') then
    raise exception 'نتيجة التواصل مش مظبوطة.' using errcode = 'P0001';
  end if;
  if char_length(b) not between 1 and 1000 then raise exception 'اكتب الملاحظة (1000 حرف بالكتير).' using errcode = 'P0001'; end if;
  if p_next < (now() at time zone 'Africa/Cairo')::date then raise exception 'ميعاد المتابعة لازم يكون النهارده أو بعده.' using errcode = 'P0001'; end if;
  insert into shop_lead_notes (lead_id, author, kind, outcome, body) values (p_lead, auth.uid(), p_kind, p_outcome, b) returning id into new_id;
  update shop_leads set next_follow_up = p_next where id = p_lead;
  perform lead_audit('insert', 'shop_lead_notes', new_id::text, jsonb_build_object('lead_id', p_lead, 'kind', p_kind, 'outcome', p_outcome));
  return new_id;
end $$;

/** Give leads to one team member (or to nobody). */
create function admin_leads_assign(p_leads uuid[], p_owner uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform lead_guard(p_owner);
  if coalesce(cardinality(p_leads), 0) not between 1 and 500 then raise exception 'اختار من محل لحد 500 محل.' using errcode = 'P0001'; end if;
  update shop_leads set owner_staff = p_owner where id = any (p_leads);
  get diagnostics n = row_count;
  perform lead_audit('update', 'shop_leads', case when cardinality(p_leads) = 1 then p_leads[1]::text end, jsonb_build_object('assigned', n, 'owner_staff', p_owner));
  return n;
end $$;

/**
 * «Do not contact me again», for a lead or for a registered shop's owner. The team then no longer sees the number in
 * the lead list or the CRM, an import skips it, and a lead's owner name and follow-up day are cleared.
 * Booking, sign-in and payment messages are not marketing and are not touched.
 */
create function admin_do_not_contact(p_lead uuid, p_shop uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
declare ph text;
begin
  perform lead_guard();
  if p_on is null or (p_lead is null) = (p_shop is null) then raise exception 'اختار المحل الأول.' using errcode = 'P0001'; end if;
  if p_lead is not null then select phone into ph from shop_leads where id = p_lead;
  else select lead_phone(p.phone) into ph from shops s join profiles p on p.id = s.owner_id where s.id = p_shop and s.deleted_at is null; end if;
  if ph is null then raise exception 'مفيش رقم موبايل مصري متسجل للمحل ده.' using errcode = 'P0001'; end if;
  insert into do_not_contact (phone, active, changed_by) values (ph, p_on, auth.uid())
  on conflict (phone) do update set active = excluded.active, changed_at = now(), changed_by = excluded.changed_by;
  if p_on then update shop_leads set owner_name = '', next_follow_up = null where phone = ph; end if;
  perform lead_audit('update', 'do_not_contact', coalesce(p_lead, p_shop)::text, jsonb_build_object('active', p_on));
end $$;

/** The CRM list (last defined in 20261212000341): the number of an owner who asked not to be contacted is left out. */
create or replace function admin_crm(p_stage text default null, p_owner uuid default null, p_due boolean default false, p_q text default null)
returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := nullif(left(btrim(coalesce(p_q, '')), 80), '');
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return (with rows as (
      select s.id, s.name, s.area, s.created_at, p.full_name as owner, case when d.phone is null then p.phone end as phone, d.phone is not null as dnc, crm_stage(s.id) as stage,
             c.owner_staff, st.full_name as owner_staff_name, coalesce(c.priority, 'normal') as priority, c.next_follow_up, c.lost_reason,
             (select jsonb_build_object('kind', n.kind, 'outcome', n.outcome, 'body', left(n.body, 140), 'at', n.created_at)
                from shop_crm_notes n where n.shop_id = s.id order by n.created_at desc limit 1) as last_note
      from shops s left join profiles p on p.id = s.owner_id left join shop_crm c on c.shop_id = s.id
      left join profiles st on st.id = c.owner_staff
      left join do_not_contact d on d.phone = lead_phone(p.phone) and d.active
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

do $$ begin
  revoke all on function lead_phone(text), lead_audit(text, text, text, jsonb), lead_guard(uuid) from public, anon, authenticated;
  revoke all on function admin_leads_import(jsonb, text, uuid, boolean), admin_leads(text, uuid, boolean, text), admin_lead_notes(uuid),
    admin_lead_note_add(uuid, text, text, text, date), admin_leads_assign(uuid[], uuid), admin_do_not_contact(uuid, uuid, boolean),
    admin_crm(text, uuid, boolean, text) from public, anon;
  grant execute on function admin_leads_import(jsonb, text, uuid, boolean), admin_leads(text, uuid, boolean, text), admin_lead_notes(uuid),
    admin_lead_note_add(uuid, text, text, text, date), admin_leads_assign(uuid[], uuid), admin_do_not_contact(uuid, uuid, boolean),
    admin_crm(text, uuid, boolean, text) to authenticated;
end $$;
