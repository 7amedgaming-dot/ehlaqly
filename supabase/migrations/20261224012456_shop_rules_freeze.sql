-- Booking Rules V4 2.5, 2.6, AC-05 and AC-06: the shop rules can warn and freeze, behind a switch that starts OFF.
-- While it is off nothing changes: the daily run only writes its log, as before. A freeze hides the shop from customers and
-- stops new requests (shop_listed). Bookings already made, the subscription, the data and the desk carry on. It is kept
-- apart from admin_hidden and admin_suspended: lifting one never lifts the other.

create table shop_freezes (
  id bigint generated always as identity primary key,
  shop_id uuid not null references shops(id) on delete cascade,
  kind text not null check (kind in ('quiet', 'reply')),
  started_at timestamptz not null default now(),
  evidence jsonb not null,
  rules jsonb not null,
  appeal text check (length(appeal) between 3 and 500),
  appeal_at timestamptz,
  lifted_at timestamptz,
  lifted_how text check (lifted_how in ('owner', 'admin', 'exempt', 'off')),
  lifted_by uuid references profiles(id) on delete set null,
  note text,
  check ((lifted_at is null) = (lifted_how is null))
);
create unique index shop_freezes_open on shop_freezes (shop_id) where lifted_at is null;
create index shop_freezes_shop on shop_freezes (shop_id, started_at desc);
create index shop_freezes_lifter on shop_freezes (lifted_by) where lifted_by is not null;
alter table shop_freezes enable row level security;
revoke all on shop_freezes from public, anon, authenticated;
create trigger platform_audit after insert or update on shop_freezes for each row execute function platform_audit_row('always', 'shop_id');

-- When the owner was told. A freeze counts from here, never from the day the limit was reached.
alter table shop_rule_log add column warned_at timestamptz;

create function shop_rules_on() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select value = 'true'::jsonb from app_settings where key = 'shop_rules_on'), false)
$$;

create function shop_frozen(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from shop_freezes where shop_id = p_shop and lifted_at is null)
$$;

create or replace function shop_listed(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select (shop_plan(p_shop)).public_listing and not exists (select 1 from shop_freezes where shop_id = p_shop and lifted_at is null)
$$;

-- The owner may bring back a shop frozen for being quiet. The third freeze in 30 days, and any freeze for unanswered
-- requests, wait for the team.
create function shop_freeze_by_owner(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from shop_freezes f where f.shop_id = p_shop and f.lifted_at is null and f.kind = 'quiet')
    and (select count(*) from shop_freezes f where f.shop_id = p_shop and f.started_at > now() - interval '30 days') < 3
$$;

-- Ends the open freeze and the log lines behind it, so a new freeze needs a new warning and its waiting time.
create function shop_freeze_end(p_shop uuid, p_how text, p_by uuid, p_note text) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update shop_freezes set lifted_at = now(), lifted_how = p_how, lifted_by = p_by, note = p_note where shop_id = p_shop and lifted_at is null;
  if not found then return false; end if;
  update shop_rule_log set ended_at = now() where shop_id = p_shop and ended_at is null;
  return true;
end $$;

-- Warnings first; a freeze only after its waiting time: 72 hours for a quiet shop, 48 hours and 3 more finished requests
-- for unanswered ones (docs/تحكم الادمن.md section 4).
create function shop_rules_enforce() returns void
language plpgsql security definer set search_path = public as $$
declare g record;
begin
  for g in
    update shop_rule_log l set warned_at = now() from shops s
    where s.id = l.shop_id and l.level = 'warn' and l.ended_at is null and l.warned_at is null and not shop_frozen(l.shop_id)
    returning l.shop_id, l.kind, l.evidence, s.owner_id, s.name
  loop
    if g.kind = 'quiet' then
      perform notify_user(g.owner_id, g.shop_id, 'warn', 'محلك ساكت بقاله فترة',
        format('محدش من «%s» فتح التطبيق من %s يوم. افتحه عشان المحل يفضل ظاهر للزباين.', g.name, g.evidence ->> 'days'));
    else
      perform notify_user(g.owner_id, g.shop_id, 'warn', 'طلبات كتير من غير رد',
        format('%s من %s طلب في «%s» عدّى وقتهم من غير رد. اقبل أو ارفض كل طلب، عشان المحل ما يختفيش من عند الزباين.',
          g.evidence ->> 'missed', g.evidence ->> 'asked', g.name));
    end if;
  end loop;
  for g in
    select f.shop_id, f.kind, f.evidence, f.rules, s.owner_id, s.name
    from shop_rule_log f join shop_rule_log w on w.shop_id = f.shop_id and w.kind = f.kind and w.level = 'warn' and w.ended_at is null
      join shops s on s.id = f.shop_id
    where f.level = 'freeze' and f.ended_at is null and not shop_frozen(f.shop_id)
      and case f.kind when 'quiet' then w.warned_at <= now() - interval '72 hours'
        else w.warned_at <= now() - interval '48 hours'
          and (select count(*) from booking_quality_rows(w.warned_at, now(), null, null) q
               where q.shop_id = f.shop_id and ((q.accepted and not q.auto) or q.result in ('rejected', 'expired'))) >= 3 end
    order by f.kind desc   -- a shop at both limits is frozen for the requests, which the team reviews
  loop
    insert into shop_freezes (shop_id, kind, evidence, rules) values (g.shop_id, g.kind, g.evidence, g.rules)
      on conflict (shop_id) where lifted_at is null do nothing;
    if found then
      perform notify_user(g.owner_id, g.shop_id, 'warn', 'محلك مش ظاهر للزباين مؤقتًا',
        format('وقفنا ظهور «%s» والطلبات الجديدة. حجوزاتك واشتراكك زي ما هم. افتح لوحة المحل عشان ترجّعه.', g.name));
    end if;
  end loop;
end $$;

-- As before, plus the last line; a frozen shop keeps its log lines open until the freeze is lifted.
create or replace function shop_rules_tick() returns int
language plpgsql security definer set search_path = public as $$
declare rules_ jsonb := shop_rules(); n int;
begin
  with reached as materialized (
    select e.shop_id, e.kind, l.level, e.evidence from shop_rules_eval(rules_) e
      cross join lateral (values ('warn', true), ('freeze', e.freeze)) l(level, yes) where l.yes),
  closed as (
    update shop_rule_log g set ended_at = now() where ended_at is null and not shop_frozen(g.shop_id)
      and not exists (select 1 from reached x where (x.shop_id, x.kind, x.level) = (g.shop_id, g.kind, g.level)))
  insert into shop_rule_log (shop_id, kind, level, evidence, rules) select shop_id, kind, level, evidence, rules_ from reached
    on conflict (shop_id, kind, level) where ended_at is null do nothing;
  get diagnostics n = row_count;
  if shop_rules_on() then perform shop_rules_enforce(); end if;
  return n;
end $$;

-- Off lifts every freeze and forgets the warnings, so turning it on again starts from a new warning.
create function admin_shop_rules_switch(p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('platform', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_on is null then raise exception 'اختار تشغيل أو إيقاف.' using errcode = 'P0001'; end if;
  insert into app_settings (key, value, updated_at, updated_by) values ('shop_rules_on', to_jsonb(p_on), now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  if not p_on then
    perform shop_freeze_end(shop_id, 'off', auth.uid(), null) from shop_freezes where lifted_at is null;
    update shop_rule_log set warned_at = null where ended_at is null and warned_at is not null;
  end if;
end $$;

-- p_exempt: the shop also leaves the rules until the admin puts it back; otherwise it is watched again from now.
create function admin_shop_freeze_lift(p_shop uuid, p_reason text, p_exempt boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare why text := nullif(btrim(p_reason), '');
begin
  if not platform_can('shops.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if why is null or length(why) not between 3 and 180 then raise exception 'اكتب سبب فك التجميد من 3 لـ 180 حرف.' using errcode = 'P0001'; end if;
  if not shop_freeze_end(p_shop, case when p_exempt then 'exempt' else 'admin' end, auth.uid(), why) then
    raise exception 'المحل ده مش متجمد.' using errcode = 'P0001';
  end if;
  if p_exempt then perform admin_shop_rule_exempt(p_shop, why); end if;
  perform notify_user(s.owner_id, s.id, 'ok', 'محلك رجع يستقبل طلبات', format('فكّينا تجميد «%s».', s.name)) from shops s where s.id = p_shop;
end $$;

create function shop_freeze_lift(p_shop uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  if not shop_frozen(p_shop) then return; end if;
  if not shop_freeze_by_owner(p_shop) then raise exception 'المحل محتاج مراجعة من إدارة احلقلي الأول.' using errcode = 'P0001'; end if;
  perform shop_freeze_end(p_shop, 'owner', auth.uid(), null);
end $$;

create function shop_freeze_appeal(p_shop uuid, p_text text) returns void
language plpgsql security definer set search_path = public as $$
declare txt text := btrim(coalesce(p_text, ''));
begin
  perform require_owner(p_shop);
  if length(txt) not between 3 and 500 then raise exception 'اكتب كلامك من 3 لـ 500 حرف.' using errcode = 'P0001'; end if;
  update shop_freezes set appeal = txt, appeal_at = now() where shop_id = p_shop and lifted_at is null;
  if not found then raise exception 'المحل ده مش متجمد.' using errcode = 'P0001'; end if;
end $$;

-- As before, plus the switch and the frozen shops.
create or replace function admin_shop_rules(p_rules jsonb default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare rules_ jsonb;
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  rules_ := case when p_rules is null then shop_rules() else shop_rules_check(p_rules) end;
  return jsonb_build_object(
    'rules', rules_, 'on', shop_rules_on(), 'since', (select min(day) from activity_days),
    'can_edit', platform_can('platform'), 'can_exempt', platform_can('shops.edit'),
    'items', coalesce((select jsonb_agg(jsonb_build_object('shop_id', s.id, 'shop', s.name, 'kind', e.kind, 'freeze', e.freeze) || e.evidence order by e.freeze desc, s.name)
      from shop_rules_eval(rules_) e join shops s on s.id = e.shop_id), '[]'::jsonb),
    'exempt', coalesce((select jsonb_agg(jsonb_build_object('shop_id', s.id, 'shop', s.name, 'reason', x.reason, 'by', p.full_name, 'at', x.created_at) order by x.created_at desc)
      from shop_rule_exemptions x join shops s on s.id = x.shop_id left join profiles p on p.id = x.created_by), '[]'::jsonb),
    'frozen', coalesce((select jsonb_agg(jsonb_build_object('shop_id', s.id, 'shop', s.name, 'kind', f.kind, 'freeze', true, 'at', f.started_at, 'appeal', f.appeal,
        'times', (select count(*) from shop_freezes o where o.shop_id = f.shop_id and o.started_at > now() - interval '30 days')) || f.evidence
        order by f.appeal_at nulls last, f.started_at)
      from shop_freezes f join shops s on s.id = f.shop_id where f.lifted_at is null), '[]'::jsonb),
    'log', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'shop_id', g.shop_id, 'shop', g.name, 'kind', g.kind, 'freeze', g.level = 'freeze', 'started_at', g.started_at, 'ended_at', g.ended_at) || g.evidence order by g.started_at desc, g.id desc)
      from (select l.*, s.name from shop_rule_log l join shops s on s.id = l.shop_id order by l.started_at desc, l.id desc limit 50) g), '[]'::jsonb));
end $$;

-- As before, plus «frozen» as its own reason and what the owner can do about it.
create or replace function shop_home_status(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s shops; su subscriptions; st text; ends timestamptz; why text[] := '{}'; owner_ boolean; pr shop_home_prefs;
begin
  perform require_staff(p_shop);
  select * into s from shops where id = p_shop;
  owner_ := is_shop_owner(p_shop) or is_admin();
  st := sub_state(p_shop);
  if s.deleted_at is not null then why := why || 'deleted'::text; end if;
  if s.admin_hidden or s.admin_suspended then why := why || 'held'::text;
  elsif not s.is_verified then why := why || coalesce(shop_approval_issue(s), 'review'); end if;
  if st not in ('trial', 'active', 'grace') then why := why || 'subscription'::text; end if;
  if not (shop_plan(p_shop)).public_listing then why := why || 'plan'::text; end if;
  if shop_frozen(p_shop) then why := why || 'frozen'::text; end if;
  su := effective_subscription(p_shop, now());
  select * into pr from shop_home_prefs where shop_id = p_shop and profile_id = auth.uid();
  ends := case st when 'trial' then su.trial_ends_at when 'active' then su.period_end
                  when 'grace' then case when su.status = 'active' and now() < su.period_end + interval '7 days'
                                         then su.period_end + interval '7 days' else su.temp_until end end;
  return jsonb_build_object(
    'visible', cardinality(why) = 0,
    'hidden_reasons', to_jsonb(why),
    'sub', case when owner_ then jsonb_build_object('state', st, 'ends_at', ends, 'auto_renew', coalesce(su.auto_renew, false),
             'days_left', case when ends is not null then greatest(0, ceil(extract(epoch from ends - now()) / 86400))::int end) end,
    'freeze', case when owner_ then (select jsonb_build_object('kind', f.kind, 'can_lift', shop_freeze_by_owner(p_shop), 'appeal', f.appeal) || f.evidence
             from shop_freezes f where f.shop_id = p_shop and f.lifted_at is null) end,
    'hide', to_jsonb(coalesce(pr.hide, '{}'::text[])),
    'order', to_jsonb(coalesce(pr.card_order, '{}'::text[])),
    'module_hide', to_jsonb(coalesce(pr.module_hide, '{}'::text[])),
    'module_order', to_jsonb(coalesce(pr.module_order, '{}'::text[])));
end $$;

revoke all on function shop_rules_on(), shop_frozen(uuid), shop_freeze_by_owner(uuid), shop_freeze_end(uuid, text, uuid, text), shop_rules_enforce(),
  admin_shop_rules_switch(boolean), admin_shop_freeze_lift(uuid, text, boolean), shop_freeze_lift(uuid), shop_freeze_appeal(uuid, text)
  from public, anon, authenticated;
grant execute on function admin_shop_rules_switch(boolean), admin_shop_freeze_lift(uuid, text, boolean), shop_freeze_lift(uuid), shop_freeze_appeal(uuid, text)
  to authenticated;
