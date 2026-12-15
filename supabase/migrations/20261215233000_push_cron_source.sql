-- R27.9: the stopped-cron alert must hear pg_cron itself. push_flush_call() is also called by the trigger right after
-- new notifications, so on a busy day the site kept getting calls after the cron job had stopped. The job now marks
-- its own call (a transaction-local setting, sent as the header x-push-source: cron); the trigger's calls stay unmarked.
-- Who may call it, the secret and the allowed addresses are unchanged.

-- live version: 20261212011930_push_delivery_retry.sql; adds the x-push-source header for the cron job's call
create or replace function push_flush_call() returns void
language plpgsql security definer set search_path = public as $$
declare
  target_url text;
  cron_secret text;
begin
  select decrypted_secret into target_url from vault.decrypted_secrets where name = 'push_flush_url';
  select decrypted_secret into cron_secret from vault.decrypted_secrets where name = 'cron_secret';
  if nullif(cron_secret, '') is null or target_url is null or target_url not in (
    'https://ehlaqly.com/api/push/flush',
    'https://ehlaqly-staging-staging.up.railway.app/api/push/flush'
  ) then return; end if;

  perform net.http_post(
    url := target_url, body := '{}'::jsonb, timeout_milliseconds := 25000,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', cron_secret)
      || case when current_setting('ehlaqly.push_source', true) = 'cron'
              then jsonb_build_object('x-push-source', 'cron') else '{}'::jsonb end);
end $$;
revoke all on function push_flush_call() from public;

do $mig$
declare
  job bigint;
  cmd text := 'do $x$ begin perform set_config(''ehlaqly.push_source'', ''cron'', true); perform public.push_flush_call(); end $x$';
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function push_flush_call() from anon, authenticated; end if;
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then return; end if;
  select jobid into job from cron.job where jobname = 'ehlaqly-push';
  if job is null then
    perform cron.schedule('ehlaqly-push', '* * * * *', cmd);
  else
    perform cron.alter_job(job, command := cmd);
  end if;
end $mig$;
