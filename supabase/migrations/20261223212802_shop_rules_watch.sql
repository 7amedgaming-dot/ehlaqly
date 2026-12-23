-- Booking Rules V4 2.6 and AC-04: the shop rules the owner approved (docs/تحكم الادمن.md section 4) as settings, with a
-- preview, exemptions and a log. WATCHING ONLY: nothing here hides, freezes, warns or messages a shop. AC-05 will.

create table shop_rule_log (
  id bigint generated always as identity primary key,
  shop_id uuid not null references shops(id) on delete cascade,
  kind text not null check (kind in ('quiet', 'reply')),
  level text not null check (level in ('warn', 'freeze')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  evidence jsonb not null,
  rules jsonb not null
);
create unique index shop_rule_log_open on shop_rule_log (shop_id, kind, level) where ended_at is null;
create index shop_rule_log_started on shop_rule_log (started_at desc);
create table shop_rule_exemptions (
  shop_id uuid primary key references shops(id) on delete cascade,
  reason text not null check (length(btrim(reason)) between 3 and 180),
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table shop_rule_log enable row level security;
alter table shop_rule_exemptions enable row level security;
revoke all on shop_rule_log, shop_rule_exemptions from public, anon, authenticated;
create trigger platform_audit after insert or update or delete on shop_rule_exemptions
  for each row execute function platform_audit_row('always', 'shop_id');

-- The approved values, until the admin saves others.
create function shop_rules() returns jsonb
language sql stable security definer set search_path = public as $$
  select '{"quiet_warn":7,"quiet_freeze":14,"window":7,"min_requests":10,"reply_warn":40,"reply_freeze":60,"new_days":7}'::jsonb
    || coalesce((select value from app_settings where key = 'shop_rules'), '{}'::jsonb)
$$;

create function shop_rules_check(p_rules jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare lim constant jsonb := '{"quiet_warn":[1,90],"quiet_freeze":[2,180],"window":[1,30],"min_requests":[1,200],"reply_warn":[1,99],"reply_freeze":[2,100],"new_days":[0,60]}';
begin
  if p_rules is null or jsonb_typeof(p_rules) <> 'object' or exists (
       select 1 from jsonb_object_keys(lim) k where coalesce(p_rules ->> k, '') !~ '^[0-9]{1,3}$')
     or exists (select 1 from jsonb_object_keys(p_rules) k where not lim ? k) then
    raise exception 'اكتب كل الأرقام صح.' using errcode = 'P0001', hint = 'bad_settings';
  end if;
  if exists (select 1 from jsonb_each(lim) l where (p_rules ->> l.key)::int not between (l.value ->> 0)::int and (l.value ->> 1)::int) then
    raise exception 'فيه رقم برّه الحدود المسموحة.' using errcode = 'P0001', hint = 'bad_settings';
  end if;
  if (p_rules ->> 'quiet_warn')::int >= (p_rules ->> 'quiet_freeze')::int or (p_rules ->> 'reply_warn')::int >= (p_rules ->> 'reply_freeze')::int then
    raise exception 'حد التنبيه لازم يكون أقل من حد التجميد.' using errcode = 'P0001', hint = 'bad_settings';
  end if;
  return (select jsonb_object_agg(k, (p_rules ->> k)::int) from jsonb_object_keys(lim) k);
end $$;

-- Which shops reach a limit now. Only shops customers can book at: System, hidden, suspended and ended shops are out, and so
-- are test, exempt and paused shops.
create function shop_rules_eval(p_rules jsonb) returns table (shop_id uuid, kind text, freeze boolean, evidence jsonb)
language sql stable security definer set search_path = public as $$
  with r as (select (p_rules ->> 'quiet_warn')::int as q_warn, (p_rules ->> 'quiet_freeze')::int as q_freeze, (p_rules ->> 'window')::int as win,
      (p_rules ->> 'min_requests')::int as least_n, (p_rules ->> 'reply_warn')::int as r_warn, (p_rules ->> 'reply_freeze')::int as r_freeze,
      (p_rules ->> 'new_days')::int as new_days, (now() at time zone 'Africa/Cairo')::date as today, (select min(day) from activity_days) as since),
  live as materialized (
    select s.id, s.owner_id, (s.created_at at time zone 'Africa/Cairo')::date as joined from shops s, r
    where shop_bookable(s.id) and not is_test_shop(s.id) and not shop_bookings_paused(s.id)
      and (s.created_at at time zone 'Africa/Cairo')::date <= r.today - r.new_days
      and not exists (select 1 from shop_rule_exemptions e where e.shop_id = s.id)),
  quiet as (
    -- days before the records began are unknown, not quiet
    select l.id, u.last_day, r.today - greatest(u.last_day, r.since, l.joined) as days
    from live l cross join r cross join lateral (
      select max(a.day) as last_day from activity_days a
      where a.user_id = l.owner_id or a.user_id in (select c.profile_id from chairs c where c.shop_id = l.id)) u
    where r.since is not null),
  reply as (
    select q.shop_id as id, count(*)::int as asked, count(*) filter (where q.result = 'expired' and not p.proposed)::int as missed
    from r cross join lateral booking_quality_rows(now() - make_interval(days => r.win), now(), null, null) q
    -- the shop did answer with another time, the customer let it expire
    cross join lateral (select exists (select 1 from tickets t where t.group_id = q.booking_id and t.proposed_at is not null) as proposed) p
    where (q.accepted and not q.auto) or q.result in ('rejected', 'expired') group by 1)
  select q.id, 'quiet', q.days >= r.q_freeze, jsonb_build_object('days', q.days, 'last_day', q.last_day) from quiet q, r where q.days >= r.q_warn
  union all
  select l.id, 'reply', p.missed * 100 >= r.r_freeze * p.asked, jsonb_build_object('asked', p.asked, 'missed', p.missed, 'pct', round(p.missed * 100.0 / p.asked)::int)
  from reply p join live l on l.id = p.id cross join r where p.asked >= r.least_n and p.missed * 100 >= r.r_warn * p.asked
$$;

-- Once a day: opens a line when a shop reaches a limit and closes it when it is back under it.
create function shop_rules_tick() returns int
language plpgsql security definer set search_path = public as $$
declare rules_ jsonb := shop_rules(); n int;
begin
  with reached as materialized (
    select e.shop_id, e.kind, l.level, e.evidence from shop_rules_eval(rules_) e
      cross join lateral (values ('warn', true), ('freeze', e.freeze)) l(level, yes) where l.yes),
  closed as (
    update shop_rule_log g set ended_at = now() where ended_at is null
      and not exists (select 1 from reached x where (x.shop_id, x.kind, x.level) = (g.shop_id, g.kind, g.level)))
  insert into shop_rule_log (shop_id, kind, level, evidence, rules) select shop_id, kind, level, evidence, rules_ from reached
    on conflict (shop_id, kind, level) where ended_at is null do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- p_rules: look at other values before saving them. Nothing is written.
create function admin_shop_rules(p_rules jsonb default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare rules_ jsonb;
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  rules_ := case when p_rules is null then shop_rules() else shop_rules_check(p_rules) end;
  return jsonb_build_object(
    'rules', rules_, 'since', (select min(day) from activity_days),
    'can_edit', platform_can('platform'), 'can_exempt', platform_can('shops.edit'),
    'items', coalesce((select jsonb_agg(jsonb_build_object('shop_id', s.id, 'shop', s.name, 'kind', e.kind, 'freeze', e.freeze) || e.evidence order by e.freeze desc, s.name)
      from shop_rules_eval(rules_) e join shops s on s.id = e.shop_id), '[]'::jsonb),
    'exempt', coalesce((select jsonb_agg(jsonb_build_object('shop_id', s.id, 'shop', s.name, 'reason', x.reason, 'by', p.full_name, 'at', x.created_at) order by x.created_at desc)
      from shop_rule_exemptions x join shops s on s.id = x.shop_id left join profiles p on p.id = x.created_by), '[]'::jsonb),
    'log', coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'shop_id', g.shop_id, 'shop', g.name, 'kind', g.kind, 'freeze', g.level = 'freeze', 'started_at', g.started_at, 'ended_at', g.ended_at) || g.evidence order by g.started_at desc, g.id desc)
      from (select l.*, s.name from shop_rule_log l join shops s on s.id = l.shop_id order by l.started_at desc, l.id desc limit 50) g), '[]'::jsonb));
end $$;

create function admin_shop_rules_save(p_rules jsonb) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('platform', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  insert into app_settings (key, value, updated_at, updated_by) values ('shop_rules', shop_rules_check(p_rules), now(), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
end $$;

-- No reason = the shop is watched again.
create function admin_shop_rule_exempt(p_shop uuid, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare why text := nullif(btrim(p_reason), '');
begin
  if not platform_can('shops.edit') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if why is null then delete from shop_rule_exemptions where shop_id = p_shop; return; end if;
  if length(why) not between 3 and 180 then raise exception 'اكتب سبب الاستثناء من 3 لـ 180 حرف.' using errcode = 'P0001'; end if;
  if not exists (select 1 from shops where id = p_shop and deleted_at is null) then raise exception 'المحل مش موجود.' using errcode = 'P0001'; end if;
  insert into shop_rule_exemptions (shop_id, reason, created_by) values (p_shop, why, auth.uid())
  on conflict (shop_id) do update set reason = excluded.reason, created_by = excluded.created_by, created_at = now();
end $$;

revoke all on function shop_rules(), shop_rules_check(jsonb), shop_rules_eval(jsonb), shop_rules_tick(),
  admin_shop_rules(jsonb), admin_shop_rules_save(jsonb), admin_shop_rule_exempt(uuid, text) from public, anon, authenticated;
grant execute on function admin_shop_rules(jsonb), admin_shop_rules_save(jsonb), admin_shop_rule_exempt(uuid, text) to authenticated;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$
      select cron.schedule('ehlaqly-shop-rules', '11 3 * * *', 'select public.shop_rules_tick()')
      where not exists (select 1 from cron.job where jobname = 'ehlaqly-shop-rules')
    $q$;
  end if;
end $$;
