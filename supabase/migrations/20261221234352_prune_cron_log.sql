-- L04-17: the pg_cron run log grows by about 7,300 rows a day and was never pruned. The owner approved on
-- 2026-12-22 to delete rows older than 14 days every day. Same grants (create or replace keeps them).
-- live version: 20261212000328_manual_pay_settings.sql; adds the cron log
create or replace function housekeeping() returns jsonb
language plpgsql security definer set search_path = public as $$
declare n_otp int; n_wa int; n_notif int; n_rc int; n_cron int := 0;
begin
  delete from otp_codes where created_at < now() - interval '1 day';
  get diagnostics n_otp = row_count;
  delete from wa_checks where created_at < now() - interval '1 day';
  get diagnostics n_wa = row_count;
  delete from notifications where created_at < now() - interval '90 days';
  get diagnostics n_notif = row_count;
  n_rc := transfer_receipts_purge();
  -- pg_cron is not installed everywhere (tests, staging)
  if to_regclass('cron.job_run_details') is not null then
    execute $q$delete from cron.job_run_details where start_time < now() - interval '14 days'$q$;
    get diagnostics n_cron = row_count;
  end if;
  return jsonb_build_object('otp_codes', n_otp, 'wa_checks', n_wa, 'notifications', n_notif, 'transfer_pictures', n_rc, 'cron_log', n_cron);
end $$;
