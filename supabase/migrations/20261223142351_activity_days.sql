-- Booking Rules V4, 3.3 and 3.4 (AC-02): which days an account really used the app, and the admin's activity report.
-- One row per account per Cairo day and nothing else: no page, place, device or time. Nothing is filled in for the
-- days before this migration, so the report says since when it has records.

create table activity_days (
  user_id uuid not null references profiles(id) on delete cascade,
  day date not null,
  primary key (user_id, day)
);
create index activity_days_day on activity_days(day);
alter table activity_days enable row level security;
revoke all on activity_days from public, anon, authenticated;

-- The app calls it while it is on the screen. The server sets the day and the account, so nobody can write for another.
create function activity_ping() returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into activity_days(user_id, day) values (require_user(), (now() at time zone 'Africa/Cairo')::date)
  on conflict do nothing;
end $$;

create function activity_days_erase() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from activity_days where user_id = new.id;
  return null;
end $$;
create trigger activity_days_erase after update of deleted_at on profiles
  for each row when (old.deleted_at is null and new.deleted_at is not null) execute function activity_days_erase();

-- A number is null («غير متاح») when the records do not reach back far enough to know it.
create function admin_activity(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Africa/Cairo')::date;
  since date;
  start_at timestamptz;
  end_at timestamptz;
begin
  if not platform_can('stats') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to > today then
    raise exception 'الفترة غير صالحة.' using errcode = '22023';
  end if;
  select min(day) into since from activity_days;
  start_at := p_from::timestamp at time zone 'Africa/Cairo';
  end_at := (p_to + 1)::timestamp at time zone 'Africa/Cairo';
  return (
    with people as materialized (
      select p.id, p.role, (p.created_at at time zone 'Africa/Cairo')::date as joined, p.created_at
      from profiles p where p.role in ('customer', 'barber') and p.deleted_at is null and not is_test_profile(p.id)
    ),
    active as materialized (
      select p.role, a.user_id, max(a.day) as last_day
      from activity_days a join people p on p.id = a.user_id
      where a.day between p_to - 29 and p_to group by 1, 2
    ),
    live as materialized (
      select s.id, s.is_open, s.created_at, shop_bookable(s.id) as bookable from shops s
      where shop_visible(s.id) and not is_test_shop(s.id)
    ),
    -- the owner or a linked worker used the app
    shop_use as materialized (
      select l.id, (l.created_at at time zone 'Africa/Cairo')::date as joined, max(a.day) as last_day
      from live l join shops s on s.id = l.id
      left join activity_days a on a.day <= today
        and (a.user_id = s.owner_id or a.user_id in (select c.profile_id from chairs c where c.shop_id = l.id))
      group by 1, 2
    ),
    cohort as materialized (select p.id, p.joined, p.created_at from people p where p.role = 'customer' and p.created_at >= start_at and p.created_at < end_at),
    visits as materialized (
      select t.customer_id, coalesce(t.group_id, t.id) as booking, min(t.created_at) as at, bool_or(t.status in ('done', 'paid')) as finished
      from tickets t join people p on p.id = t.customer_id and p.role = 'customer'
      where t.source = 'app' and not is_test_shop(t.shop_id) group by 1, 2
    )
    select jsonb_build_object(
      'since', since,
      'customers', case when since <= p_to then (select jsonb_build_object(
          'day', count(*) filter (where last_day = p_to), 'week', count(*) filter (where last_day > p_to - 7), 'month', count(*))
        from active where role = 'customer') end,
      'barbers', case when since <= p_to then (select jsonb_build_object(
          'day', count(*) filter (where last_day = p_to), 'week', count(*) filter (where last_day > p_to - 7), 'month', count(*))
        from active where role = 'barber') end,
      -- now, whatever the period
      'quiet_customers', case when since <= today - 30 then (select count(*) from people p where p.role = 'customer' and p.joined <= today - 30
        and not exists (select 1 from activity_days a where a.user_id = p.id and a.day > today - 30)) end,
      'shops', (select jsonb_build_object('live', count(*), 'open', count(*) filter (where is_open), 'bookable', count(*) filter (where bookable)) from live)
        || jsonb_build_object(
          'quiet_7', case when since <= today - 7 then (select count(*) from shop_use where joined <= today - 7 and coalesce(last_day <= today - 7, true)) end,
          'quiet_14', case when since <= today - 14 then (select count(*) from shop_use where joined <= today - 14 and coalesce(last_day <= today - 14, true)) end),
      -- only customers whose sign-up and day N are both inside the records, and whose day N is over
      'retention', (select jsonb_agg(jsonb_build_object('day', n, 'of', x.total, 'back', x.back) order by n)
        from unnest(array[1, 7, 30]) n cross join lateral (
          select count(*) as total, count(*) filter (where exists (select 1 from activity_days a where a.user_id = c.id and a.day = c.joined + n)) as back
          from cohort c where c.joined >= since and c.joined + n < today) x),
      'journey', (select jsonb_build_object('joined', count(*),
          'booked', count(*) filter (where exists (select 1 from visits v where v.customer_id = c.id)),
          'finished', count(*) filter (where exists (select 1 from visits v where v.customer_id = c.id and v.finished))) from cohort c),
      'rebook', (select jsonb_build_object('of', count(*),
          'back', count(*) filter (where exists (select 1 from visits v where v.customer_id = f.customer_id and v.at > f.at)))
        from (select customer_id, min(at) as at from visits where finished and at >= start_at and at < end_at group by 1) f)
    ));
end $$;

-- The live version is 20261221234352_prune_cron_log.sql; only activity_days is new here.
create or replace function housekeeping() returns jsonb
language plpgsql security definer set search_path = public as $$
declare n_otp int; n_wa int; n_notif int; n_rc int; n_cron int := 0; n_activity int;
begin
  delete from otp_codes where created_at < now() - interval '1 day';
  get diagnostics n_otp = row_count;
  delete from wa_checks where created_at < now() - interval '1 day';
  get diagnostics n_wa = row_count;
  delete from notifications where created_at < now() - interval '90 days';
  get diagnostics n_notif = row_count;
  delete from activity_days where day < (now() at time zone 'Africa/Cairo')::date - 400;
  get diagnostics n_activity = row_count;
  n_rc := transfer_receipts_purge();
  -- pg_cron is not installed everywhere (tests, staging)
  if to_regclass('cron.job_run_details') is not null then
    execute $q$delete from cron.job_run_details where start_time < now() - interval '14 days'$q$;
    get diagnostics n_cron = row_count;
  end if;
  return jsonb_build_object('otp_codes', n_otp, 'wa_checks', n_wa, 'notifications', n_notif, 'transfer_pictures', n_rc, 'cron_log', n_cron,
    'activity_days', n_activity);
end $$;

revoke all on function activity_ping() from public, anon, authenticated;
revoke all on function activity_days_erase() from public, anon, authenticated;
revoke all on function admin_activity(date, date) from public, anon, authenticated;
grant execute on function activity_ping() to authenticated;
grant execute on function admin_activity(date, date) to authenticated;
