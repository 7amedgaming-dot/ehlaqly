-- 1. The migrations log is internal: no access through the public API.
alter table public._migrations enable row level security;
revoke all on public._migrations from anon, authenticated;

-- 2. Timers ("leave now", grace period ending) run every minute.
create extension if not exists pg_cron;
do $$
begin
  if not exists (select 1 from cron.job where jobname = 'ehlaqly-tick') then
    perform cron.schedule('ehlaqly-tick', '* * * * *', 'select public.tick()');
  end if;
end $$;
