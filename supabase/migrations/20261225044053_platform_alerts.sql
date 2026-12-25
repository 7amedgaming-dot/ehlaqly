-- Admin 4.0 (4.8a): one alerts centre. Fixed rules read the real numbers each time it opens (no AI model, nothing is sent
-- and nothing is changed). A problem is its rule key, so it can never be listed twice. Someone can own it, write a note,
-- or close it: closed means hidden for 7 days, or until the same problem gets a higher level.

create table platform_alerts (
  key text primary key,
  assignee uuid references profiles(id) on delete set null,
  note text not null default '' check (char_length(note) <= 300),
  closed_until timestamptz,
  closed_level smallint check (closed_level between 1 and 3),
  updated_at timestamptz not null default now(),
  updated_by uuid references profiles(id) on delete set null
);
alter table platform_alerts enable row level security;
revoke all on platform_alerts from public, anon, authenticated;
create trigger platform_audit after insert or update or delete on platform_alerts for each row execute function platform_audit_row('always', 'key');

/** Level: 1 information, 2 warning, 3 danger. Each rule needs the permission of the screen its number comes from. */
create function admin_alerts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Africa/Cairo')::date;
  d0 timestamptz := (today - 14)::timestamp at time zone 'Africa/Cairo';
  d1 timestamptz := (today - 7)::timestamp at time zone 'Africa/Cairo';
  d2 timestamptz := today::timestamp at time zone 'Africa/Cairo';
  shops boolean; money boolean; support boolean; books boolean; g jsonb;
begin
  if not platform_can('stats') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  shops := platform_can('shops.read'); money := platform_can('payments'); support := platform_can('support.tickets'); books := platform_can('books');
  g := admin_goals();
  return jsonb_build_object('checked_at', now(), 'items', (with found(key, level, value, base, detail) as (
      -- 7 full days against the 7 before them; under 20 a drop means nothing
      select 'signups_down', case when n < b * 0.4 then 3 else 2 end, n, b, null::jsonb from (
        select count(*) filter (where at >= d1) as n, count(*) filter (where at < d1) as b from (
          select p.created_at as at from profiles p where p.role = 'customer' and p.deleted_at is null and p.created_at >= d0 and p.created_at < d2 and not is_test_profile(p.id)
          union all select s.created_at from shops s where s.deleted_at is null and s.created_at >= d0 and s.created_at < d2 and not is_test_shop(s.id)) a) x
        where b >= 20 and n <= b * 0.7
      union all select 'bookings_down', case when n < b * 0.4 then 3 else 2 end, n, b, null from (
        select count(*) filter (where t.created_at >= d1) as n, count(*) filter (where t.created_at < d1) as b
        from tickets t where t.source = 'app' and t.created_at >= d0 and t.created_at < d2 and not is_test_shop(t.shop_id)) x
        where b >= 20 and n <= b * 0.7
      union all select 'codes_failed', case when n >= b * 0.3 then 3 else 2 end, n, b, null from (
        select coalesce(sum(o.failed), 0) as n, coalesce(sum(o.requested), 0) as b from otp_daily o where o.day >= today - 1) x
        where n >= 5 and n >= b * 0.1
      union all select 'codes_unused', 2, n, b, null from (
        select coalesce(sum(o.confirmed), 0) as n, coalesce(sum(o.requested), 0) as b from otp_daily o where o.day >= today - 7 and o.day < today) x
        where b >= 20 and n < b * 0.5
      union all select 'push_failed', case when n > b * 0.5 then 3 else 2 end, n, b, null from (
        select count(*) filter (where x.failed_at is not null) as n, count(*) as b from notifications x
        where x.failed_at >= now() - interval '24 hours' or x.sent_at >= now() - interval '24 hours') x
        where n >= 5 and n >= b * 0.2
      union all select 'db_size', case when n >= b * 0.95 then 3 else 2 end, n, b, null from (
        select round(pg_database_size(current_database()) / 1048576.0) as n, 500 as b) x   -- the free plan, in MB
        where n >= b * 0.8
      union all select 'payments_late', case when old < now() - interval '72 hours' then 3 else 2 end, n, null, null from (
        select count(*) as n, min(i.submitted_at) as old from invoices i
        where i.status = 'pending' and i.submitted_at < now() - interval '24 hours' and not is_test_shop(i.shop_id)) x where money and n > 0
      union all select 'support_late', case when old < now() - interval '72 hours' then 3 else 2 end, n, null, null from (
        select count(*) as n, min(t.created_at) as old from support_tickets t where t.stage not in ('resolved', 'closed')
          and t.first_response_at is null and t.created_at < now() - interval '24 hours' and not is_test_profile(t.requester)) x where support and n > 0
      union all select 'complaints_repeat', 2, sum(n), null, jsonb_agg(category order by n desc) from (
        select t.category, count(*) as n from support_tickets t where t.created_at >= now() - interval '7 days' and t.category <> 'other'
          and not is_test_profile(t.requester) group by 1 having count(*) >= 5) x where support having count(*) > 0
      union all select 'plans_ending', 1, n, null, null from (
        select count(*) as n from shops s cross join lateral effective_subscription(s.id, now()) e
        where shops and s.deleted_at is null and s.main_shop_id is null and not is_test_shop(s.id) and sub_state(s.id) in ('trial', 'active')
          and case when e.status = 'trial' then e.trial_ends_at else e.period_end end < now() + interval '7 days'
          and not exists (select 1 from invoices i where i.id = e.next_plan_invoice and i.status = 'paid')) x where n > 0
      union all select 'shops_idle', case when n >= b * 0.8 then 3 else 2 end, n, b, null from (
        select count(*) as b, count(*) filter (where not exists (select 1 from tickets t where t.shop_id = s.id and t.created_at >= now() - interval '14 days')
            and not exists (select 1 from receipts r where r.shop_id = s.id and r.created_at >= now() - interval '14 days')) as n
        from shops s where shops and s.deleted_at is null and s.is_verified and not s.admin_hidden and not s.admin_suspended
          and s.created_at < now() - interval '14 days' and not is_test_shop(s.id)) x where b >= 10 and n >= b * 0.5
      union all select 'areas_empty', 1, count(*), null, jsonb_agg(name order by sort, name) from platform_areas a
        where shops and a.active and not exists (select 1 from shops s where s.area = a.name and s.deleted_at is null and not is_test_shop(s.id) and shop_listed(s.id))
        having count(*) > 0
      union all select 'expenses_high', case when n > b then 3 else 2 end, n, b, null from (
        select (i ->> 'actual')::numeric as n, (i ->> 'target')::numeric as b from jsonb_array_elements(g -> 'items') i where i ->> 'key' = 'expenses') x
        where n >= b * 0.8
      union all select 'goals_behind', 2, count(*), null, jsonb_agg(i ->> 'key') from jsonb_array_elements(g -> 'items') i
        where i ->> 'key' not in ('profit', 'expenses') and (g ->> 'passed')::numeric >= 0.2
          and (i ->> 'actual')::numeric / (g ->> 'passed')::numeric < (i ->> 'target')::numeric * 0.7 having count(*) > 0
    )
    select coalesce(jsonb_agg(jsonb_build_object('key', f.key, 'level', f.level, 'value', f.value, 'base', f.base, 'detail', f.detail,
        'assignee', a.assignee, 'assignee_name', coalesce(nullif(p.full_name, ''), right(p.phone, 4)), 'note', coalesce(a.note, ''),
        'closed', coalesce(a.closed_until > now() and a.closed_level >= f.level, false), 'closed_until', a.closed_until)
      order by f.level desc, f.key), '[]'::jsonb)
    from found f left join platform_alerts a on a.key = f.key left join profiles p on p.id = a.assignee and p.deleted_at is null));
end $$;

/** Only a problem this person can see now can be owned, noted or closed. */
create function admin_alert_save(p_key text, p_assignee uuid, p_note text, p_closed boolean) returns void
language plpgsql security definer set search_path = public as $$
declare lvl smallint; until_at timestamptz;
begin
  select (i ->> 'level')::smallint into lvl from jsonb_array_elements(admin_alerts() -> 'items') i where i ->> 'key' = p_key;
  if lvl is null then raise exception 'التنبيه ده مابقاش موجود. حدّث الصفحة.' using errcode = 'P0001', hint = 'bad_settings'; end if;
  if char_length(coalesce(p_note, '')) > 300 then raise exception 'الملاحظة طويلة.' using errcode = 'P0001', hint = 'bad_settings'; end if;
  if p_assignee is not null and platform_role(p_assignee) is null then raise exception 'الشخص ده مش في فريق الإدارة.' using errcode = 'P0001', hint = 'bad_settings'; end if;
  if p_closed then until_at := now() + interval '7 days'; else lvl := null; end if;
  insert into platform_alerts (key, assignee, note, closed_until, closed_level, updated_by)
  values (p_key, p_assignee, btrim(coalesce(p_note, '')), until_at, lvl, auth.uid())
  on conflict (key) do update set assignee = excluded.assignee, note = excluded.note, closed_until = excluded.closed_until,
    closed_level = excluded.closed_level, updated_at = now(), updated_by = excluded.updated_by;
end $$;

revoke all on function admin_alerts(), admin_alert_save(text, uuid, text, boolean) from public, anon;
grant execute on function admin_alerts(), admin_alert_save(text, uuid, text, boolean) to authenticated;
