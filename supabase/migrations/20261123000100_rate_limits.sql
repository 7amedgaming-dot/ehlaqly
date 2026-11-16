-- Rate limits shared by every server instance (in-memory counters reset on each serverless cold start).
-- Server only: called with the service role from /api routes.

create table if not exists rate_hits (
  key text not null check (length(key) <= 200),
  at timestamptz not null default now()
);
create index if not exists rate_hits_key_at on rate_hits (key, at desc);
alter table rate_hits enable row level security;

/**
 * Records one hit for `p_key` and says whether it is still within `p_max` hits per `p_window_sec`.
 * true = allowed. Old hits for the key are cleaned up as it goes.
 */
create or replace function rate_take(p_key text, p_window_sec int, p_max int) returns boolean
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform pg_advisory_xact_lock(hashtext(p_key));
  delete from rate_hits where key = p_key and at < now() - make_interval(secs => p_window_sec);
  select count(*) into n from rate_hits where key = p_key;
  if n >= p_max then return false; end if;
  insert into rate_hits (key) values (p_key);
  return true;
end $$;

/** Hourly cleanup of anything older than a day. */
create or replace function rate_cleanup() returns void language sql security definer set search_path = public as $$
  delete from rate_hits where at < now() - interval '1 day';
$$;

do $$
declare f text;
begin
  foreach f in array array['rate_take(text,integer,integer)', 'rate_cleanup()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$
      select cron.schedule('ehlaqly-rate-cleanup', '23 * * * *', 'select public.rate_cleanup()')
      where not exists (select 1 from cron.job where jobname = 'ehlaqly-rate-cleanup')
    $q$;
  end if;
end $$;
