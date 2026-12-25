-- Admin 4.0 (4.6a): monthly goals next to what really happened. A goal stays in force every month until it is changed,
-- and a past month keeps the goal it had. A null target means «no goal from this month on».

create table platform_goals (
  key text not null check (key in ('customers_new', 'shops_new', 'shops_paid', 'bookings', 'revenue', 'profit', 'expenses')),
  month date not null check (extract(day from month) = 1),
  target int check (target between 1 and 100000000),
  updated_at timestamptz not null default now(),
  updated_by uuid references profiles(id) on delete set null,
  primary key (key, month)
);
alter table platform_goals enable row level security;
revoke all on platform_goals from public, anon, authenticated;
create trigger platform_audit after insert or update or delete on platform_goals for each row execute function platform_audit_row('always', 'key');

create function admin_goals(p_month date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Africa/Cairo')::date;
  m date := date_trunc('month', coalesce(p_month, today))::date;
  t0 timestamptz := m::timestamp at time zone 'Africa/Cairo';
  t1 timestamptz := (m + interval '1 month') at time zone 'Africa/Cairo';
  money boolean; b jsonb;
begin
  if not platform_can('stats') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if m > today or m < date '2026-11-01' then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  money := platform_can('books');
  if money then b := admin_books(m, least(today, (m + interval '1 month')::date - 1)); end if;
  return jsonb_build_object('month', m, 'first', date '2026-11-01',
    'left', greatest((m + interval '1 month')::date - 1 - today, 0),
    -- how much of the month has passed, for the estimate; 1 = over
    'passed', round(least(extract(epoch from now() - t0) / extract(epoch from t1 - t0), 1)::numeric, 4),
    'can_edit', platform_can('platform'),
    'items', (select jsonb_agg(jsonb_build_object('key', x.key, 'actual', x.actual,
        'target', (select g.target from platform_goals g where g.key = x.key and g.month <= m order by g.month desc limit 1)) order by x.sort)
      from (values   -- counted like admin_stats and admin_books, so the same number shows everywhere
        (1, 'shops_new', (select count(*) from shops s where s.created_at >= t0 and s.created_at < t1 and s.deleted_at is null and not is_test_shop(s.id))::numeric),
        (2, 'shops_paid', (select count(distinct i.shop_id) from invoices i where i.status = 'paid' and i.kind = 'plan' and i.egp > 0
            and i.settled_at >= t0 and i.settled_at < t1 and not is_test_shop(i.shop_id))::numeric),
        (3, 'customers_new', (select count(*) from profiles p where p.role = 'customer' and p.created_at >= t0 and p.created_at < t1 and p.deleted_at is null and not is_test_profile(p.id))::numeric),
        (4, 'bookings', (select count(*) from tickets t where t.source = 'app' and t.created_at >= t0 and t.created_at < t1 and not is_test_shop(t.shop_id))::numeric),
        (5, 'revenue', (b ->> 'revenue_egp')::numeric), (6, 'profit', (b ->> 'profit_egp')::numeric), (7, 'expenses', (b ->> 'expenses')::numeric)
      ) x(sort, key, actual) where money or x.sort < 5));
end $$;

/** Sets this month's goals: {"shops_new": 50, "revenue": null}. A key that is not sent keeps its goal. */
create function admin_goals_save(p_goals jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare m date := date_trunc('month', now() at time zone 'Africa/Cairo')::date;
begin
  if not platform_can('platform') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_goals is null or jsonb_typeof(p_goals) <> 'object' or exists (select 1 from jsonb_each(p_goals) x
       where x.key not in ('customers_new', 'shops_new', 'shops_paid', 'bookings', 'revenue', 'profit', 'expenses')
          or not (jsonb_typeof(x.value) = 'null' or x.value #>> '{}' ~ '^[1-9][0-9]{0,7}$')) then
    raise exception 'الهدف لازم يكون رقم صحيح أكبر من صفر.' using errcode = 'P0001', hint = 'bad_settings';
  end if;
  if p_goals ?| array['revenue', 'profit', 'expenses'] and not platform_can('books') then
    raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed';
  end if;
  insert into platform_goals (key, month, target, updated_by) select x.key, m, (x.value #>> '{}')::int, auth.uid() from jsonb_each(p_goals) x
  on conflict (key, month) do update set target = excluded.target, updated_at = now(), updated_by = auth.uid()
  where platform_goals.target is distinct from excluded.target;
end $$;

revoke all on function admin_goals(date), admin_goals_save(jsonb) from public, anon;
grant execute on function admin_goals(date), admin_goals_save(jsonb) to authenticated;
