-- V4 3.8: the admin sees how many sign-in codes were asked for, used and not sent.
-- otp_codes rows are deleted after a day, so a daily count is kept: Cairo day and purpose only, no phone, e-mail or IP.
-- Counting starts with this migration; older days are unknown, not zero.

alter table otp_codes add column failed_at timestamptz;   -- set by the server when WhatsApp, SMS or the e-mail service refused the message

create table public.otp_daily (
  day date not null,
  purpose text not null,
  requested integer not null default 0 check (requested >= 0),
  confirmed integer not null default 0 check (confirmed >= 0),
  failed integer not null default 0 check (failed >= 0),
  primary key (day, purpose)
);
alter table public.otp_daily enable row level security;
revoke all on public.otp_daily from public, anon, authenticated;

-- every number goes on the day the code was asked for, so confirmed and failed never pass requested
create function otp_daily_count() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  d date := (new.created_at at time zone 'Africa/Cairo')::date;
  used int := 0; bad int := 0;
begin
  if new.phone like '+20159999%' then return null; end if;   -- the team's test numbers
  if tg_op = 'INSERT' then
    insert into otp_daily as o (day, purpose, requested) values (d, new.purpose, 1)
    on conflict (day, purpose) do update set requested = o.requested + 1;
    return null;
  end if;
  used := (old.consumed_at is null and new.consumed_at is not null)::int;
  bad := (old.failed_at is null and new.failed_at is not null)::int;
  -- update only: a code asked for before the counting started is left out
  if used + bad > 0 then
    update otp_daily set confirmed = least(confirmed + used, requested), failed = least(failed + bad, requested) where day = d and purpose = new.purpose;
  end if;
  return null;
exception when others then
  raise warning 'otp_daily_count: %', sqlerrm;   -- a broken counter must never stop a sign-in
  return null;
end $$;
revoke all on function otp_daily_count() from public, anon, authenticated;
create trigger otp_daily_count after insert or update of consumed_at, failed_at on otp_codes
  for each row execute function otp_daily_count();

create function admin_otp_usage(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('stats') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_from is null or p_to is null or p_from > p_to then raise exception 'الفترة غير صالحة.' using errcode = '22023'; end if;
  return jsonb_build_object(
    'since', (select min(day) from otp_daily),
    'rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.requested desc, x.purpose) from (
      select purpose, sum(requested)::int as requested, sum(confirmed)::int as confirmed, sum(failed)::int as failed
      from otp_daily where day between p_from and p_to group by purpose) x), '[]'::jsonb));
end $$;
revoke all on function admin_otp_usage(date, date) from public, anon;
grant execute on function admin_otp_usage(date, date) to authenticated;
