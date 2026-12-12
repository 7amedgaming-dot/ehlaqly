-- fix: push delivery and background jobs (refactor plan PR 4, audit 2026-12-11)
-- 1. /api/push/flush marked a notification sent before sending, so a push every device refused was lost. Now:
--    push_claim takes the waiting rows (one claim per ~50 seconds, attempts counted, rows older than 30 minutes
--    marked failed instead of waiting forever), push_finish marks the delivered ones sent and gives up on a row
--    after 5 failed tries (failed_at). Both for the server key only.
-- 2. /api/push/flush now needs the header x-cron-secret = Railway's CRON_SECRET. The database sends it from the
--    Vault secret «cron_secret»: the every-minute job, and a new trigger right after notifications are written
--    (that replaces the browser's «send now» call, which can't hold a secret).
-- 3. A failure to set up the push job raises instead of only a notice.

alter table notifications add column if not exists attempts int not null default 0;
alter table notifications add column if not exists claimed_at timestamptz;
alter table notifications add column if not exists failed_at timestamptz;

drop index if exists notifications_unsent;
create index if not exists notifications_pending on notifications (id) where sent_at is null and failed_at is null;

/** Server: the notifications to push now, claimed so two runs don't send the same one. */
create or replace function push_claim(p_limit int default 200) returns setof notifications
language plpgsql security definer set search_path = public as $$
begin
  -- too old to be useful as a push: stop trying
  update notifications set failed_at = now()
  where sent_at is null and failed_at is null and created_at < now() - interval '30 minutes';
  return query
    update notifications n set claimed_at = now(), attempts = n.attempts + 1
    where n.id in (select x.id from notifications x
                   where x.sent_at is null and x.failed_at is null
                     and (x.claimed_at is null or x.claimed_at < now() - interval '50 seconds')
                   order by x.id limit least(greatest(coalesce(p_limit, 200), 1), 500)
                   for update skip locked)
    returning n.*;
end $$;

/** Server: after sending. Delivered (or nothing to deliver to) → sent; every device failed → retry, 5 tries at most. */
create or replace function push_finish(p_sent bigint[], p_failed bigint[]) returns void
language plpgsql security definer set search_path = public as $$
begin
  update notifications set sent_at = now() where id = any (coalesce(p_sent, '{}')) and sent_at is null;
  update notifications set failed_at = now()
  where id = any (coalesce(p_failed, '{}')) and sent_at is null and failed_at is null and attempts >= 5;
end $$;

revoke all on function push_claim(int), push_finish(bigint[], bigint[]) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function push_claim(int), push_finish(bigint[], bigint[]) from anon, authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function push_claim(int), push_finish(bigint[], bigint[]) to service_role;
  end if;
end $$;

/** Internal: asks the site to push now, with the cron secret from Vault. */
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
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', cron_secret));
end $$;
revoke all on function push_flush_call() from public;

do $$
declare job bigint;
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function push_flush_call() from anon, authenticated; end if;
  if not exists (select 1 from pg_extension where extname = 'pg_cron') then return; end if;
  select jobid into job from cron.job where jobname = 'ehlaqly-push';
  if job is null then
    perform cron.schedule('ehlaqly-push', '* * * * *', 'select public.push_flush_call()');
  else
    perform cron.alter_job(job, command := 'select public.push_flush_call()');
  end if;
end $$;

-- right after new notifications (once per statement), so they don't wait for the next minute
create or replace function notifications_push_now() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform push_flush_call();
  return null;
exception when others then
  raise warning 'push now: %', sqlerrm;   -- never fail the booking or message that wrote the notification
  return null;
end $$;
revoke all on function notifications_push_now() from public;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function notifications_push_now() from anon, authenticated; end if;
  if exists (select 1 from pg_extension where extname = 'pg_net') then
    drop trigger if exists notifications_push_now on notifications;
    create trigger notifications_push_now after insert on notifications
      for each statement execute function notifications_push_now();
  end if;
end $$;
