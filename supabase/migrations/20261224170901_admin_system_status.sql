-- Admin 4.0 (4.4أ): the database part of the «التكاملات» page: size, connections and the scheduled jobs.
-- Counts and names only. `jobs` is null where pg_cron is not installed (staging has none), so it is not read as «no jobs».
create or replace function admin_system_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  v_jobs jsonb;
begin
  if not platform_can('platform') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if to_regclass('cron.job') is not null and to_regclass('cron.job_run_details') is not null then
    -- how long a job may go without a good run: by its schedule (every minute, every hour, every day)
    execute $q$
      select coalesce(jsonb_agg(jsonb_build_object('name', j.jobname, 'active', j.active, 'last_ok', r.last_ok, 'failed_24h', coalesce(r.failed, 0),
               'late', coalesce(r.last_ok < now() - case when j.schedule like '* %' then interval '10 minutes'
                                                         when split_part(j.schedule, ' ', 2) = '*' then interval '2 hours'
                                                         else interval '26 hours' end, false)) order by j.jobname), '[]'::jsonb)
      from cron.job j
      left join (select jobid, max(end_time) filter (where status = 'succeeded') as last_ok,
                        count(*) filter (where status = 'failed' and start_time > now() - interval '24 hours') as failed
                 from cron.job_run_details group by jobid) r on r.jobid = j.jobid
    $q$ into v_jobs;
  end if;
  return jsonb_build_object(
    'db_bytes', pg_database_size(current_database()),
    'connections', (select count(*) from pg_stat_activity where datname = current_database()),
    'max_connections', current_setting('max_connections')::int,
    'jobs', v_jobs, 'checked_at', now());
end $$;
revoke all on function admin_system_status() from public, anon;
grant execute on function admin_system_status() to authenticated;
