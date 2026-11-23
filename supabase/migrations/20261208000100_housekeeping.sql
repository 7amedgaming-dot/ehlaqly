-- Scheduled clean-up, every night at 03:41 UTC:
--  * one-time codes (otp_codes) and WhatsApp checks (wa_checks) older than a day: expired and useless;
--  * notifications older than 90 days: already shown and pushed (push sends only fresh ones).
-- otp_cleanup() existed but nothing ran it; housekeeping() covers it (otp_cleanup stays, closed to browsers).

create or replace function housekeeping() returns jsonb
language plpgsql security definer set search_path = public as $$
declare n_otp int; n_wa int; n_notif int;
begin
  delete from otp_codes where created_at < now() - interval '1 day';
  get diagnostics n_otp = row_count;
  delete from wa_checks where created_at < now() - interval '1 day';
  get diagnostics n_wa = row_count;
  delete from notifications where created_at < now() - interval '90 days';
  get diagnostics n_notif = row_count;
  return jsonb_build_object('otp_codes', n_otp, 'wa_checks', n_wa, 'notifications', n_notif);
end $$;

do $$
declare f text;
begin
  foreach f in array array['housekeeping()', 'otp_cleanup()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$
      select cron.schedule('ehlaqly-housekeeping', '41 3 * * *', 'select public.housekeeping()')
      where not exists (select 1 from cron.job where jobname = 'ehlaqly-housekeeping')
    $q$;
  end if;
end $$;
