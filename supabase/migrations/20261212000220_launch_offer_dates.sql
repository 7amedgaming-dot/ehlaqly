-- Phase 12 (R19.8; conflict C-06 — the plan wins): the launch offer with dates set by the admin.
--  * Shops approved before the launch day are free until `free_until` (default 1 Feb 2027, so December 2026 and
--    January 2027 are free). Their first paid month is half price (the existing first-month discount), which makes
--    February 2027 50 % off.
--  * Shops approved on or after the launch day: the first month free (the trial), the second month half price.
-- Dates are Cairo calendar days in app_settings 'launch_offer'. Trials are only ever lengthened, never shortened;
-- paid periods and old invoices are untouched.

insert into app_settings (key, value) values ('launch_offer', '{"free_until": "2027-02-01", "launch_on": "2027-02-01"}'::jsonb)
on conflict (key) do nothing;

/** The launch offer dates as Cairo midnights. */
create function launch_offer_dates(out free_until timestamptz, out launch_on timestamptz)
language sql stable security definer set search_path = public as $$
  select ((v->>'free_until')::date)::timestamp at time zone 'Africa/Cairo',
         ((v->>'launch_on')::date)::timestamp at time zone 'Africa/Cairo'
  from (select coalesce((select value from app_settings where key = 'launch_offer'), '{}'::jsonb) v) x
$$;

/** Live version from 20261212000115_auto_approve_shops.sql: before the launch day the free period runs
    to free_until when that is later than one month. */
create or replace function begin_shop_approval_trial() returns trigger
language plpgsql security definer set search_path = public as $$
declare d record; ends timestamptz := now() + interval '1 month';
begin
  if new.is_verified and not new.approval_trial_started then
    select * into d from launch_offer_dates();
    if d.launch_on is not null and now() < d.launch_on and d.free_until is not null then ends := greatest(ends, d.free_until); end if;
    update subscriptions set trial_ends_at = greatest(coalesce(trial_ends_at, now()), ends),
      updated_at = now() where shop_id = new.id and status = 'trial';
    update shops set approval_trial_started = true where id = new.id;
  end if;
  return null;
end $$;

/** Gives every approved pre-launch shop still on its free period (or whose free period already ran out
    without paying) the free time up to free_until. Returns how many were lengthened. */
create function launch_offer_apply() returns int
language plpgsql security definer set search_path = public as $$
declare d record; n int;
begin
  select * into d from launch_offer_dates();
  if d.free_until is null or d.launch_on is null or now() >= d.launch_on then return 0; end if;
  update subscriptions su set trial_ends_at = d.free_until, updated_at = now()
    from shops s
    where s.id = su.shop_id and su.status = 'trial' and s.is_verified and s.approval_trial_started and s.deleted_at is null
      and coalesce(su.trial_ends_at, '-infinity') < d.free_until;
  get diagnostics n = row_count;
  return n;
end $$;

/** Admin: the launch offer dates. */
create function admin_launch_offer() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select value from app_settings where key = 'launch_offer'), '{}'::jsonb);
end $$;

/** Admin: sets the dates and lengthens the free period of approved pre-launch shops accordingly. */
create function admin_set_launch_offer(p_free_until date, p_launch_on date) returns int
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_free_until is null or p_launch_on is null or p_free_until < date '2026-01-01' or p_free_until > date '2030-01-01'
     or p_launch_on < date '2026-01-01' or p_launch_on > date '2030-01-01' then
    raise exception 'راجع التواريخ.' using errcode = 'P0001';
  end if;
  insert into app_settings (key, value, updated_by, updated_at)
  values ('launch_offer', jsonb_build_object('free_until', p_free_until, 'launch_on', p_launch_on), auth.uid(), now())
  on conflict (key) do update set value = excluded.value, updated_by = excluded.updated_by, updated_at = now();
  return launch_offer_apply();
end $$;

select launch_offer_apply();

do $$
declare f text;
begin
  foreach f in array array['launch_offer_dates()', 'launch_offer_apply()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  foreach f in array array['admin_launch_offer()', 'admin_set_launch_offer(date, date)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
