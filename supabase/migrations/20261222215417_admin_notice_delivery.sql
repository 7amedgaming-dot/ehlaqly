-- Admin 2.0 §19: how far a scheduled platform notice got. sent_at alone also covers people with no device
-- (push_finish), so the server records separately which announcements a device really took.
-- Older notices have no notice_id and rows are pruned after 90 days: both show no delivery numbers.
alter table notifications add column notice_id uuid references platform_notice_schedule(id) on delete set null;
alter table notifications add column reached_at timestamptz;
create index notifications_notice on notifications (notice_id) where notice_id is not null;

/** Server: announcements that at least one device of the person took. */
create function push_reached(p_ids bigint[]) returns void
language sql security definer set search_path = public as $$
  update notifications set reached_at = now()
  where id = any (coalesce(p_ids, '{}')) and kind = 'announcement' and reached_at is null;
$$;
revoke all on function push_reached(bigint[]) from public, anon, authenticated;
grant execute on function push_reached(bigint[]) to service_role;

create or replace function dispatch_platform_notices() returns int
language plpgsql security definer set search_path = public as $$
declare job platform_notice_schedule; progressed int; added int; cursor_id uuid;
begin
  select * into job from platform_notice_schedule
  where scheduled_at <= now() and dispatched_at is null and cancelled_at is null
  order by scheduled_at,id limit 1 for update skip locked;
  if not found then return 0; end if;

  with audience as materialized (
    select p.id, us.prefs from profiles p left join user_settings us on us.user_id=p.id
    where p.deleted_at is null and p.created_at <= job.scheduled_at
      and (us.prefs->'notify'->>'announcements') is distinct from 'false'
      and (us.prefs->'notify'->>'offers') is distinct from 'false'
      and (job.last_profile is null or p.id > job.last_profile)
      and (p.role = 'customer' and job.audience in ('customers','everyone')
           or p.role = 'barber' and job.audience in ('barbers','everyone'))
    order by p.id limit 100
  ), sent as (
    insert into notifications(user_id, kind, title, body, url, notice_id)
    select id, 'announcement',
      case when prefs->>'lang' = 'en' then job.title_en else job.title_ar end,
      case when prefs->>'lang' = 'en' then job.body_en else job.body_ar end,
      job.url, job.id
    from audience
    returning id
  )
  select (select count(*) from audience), (select count(*) from sent), (select id from audience order by id desc limit 1)
  into progressed, added, cursor_id;
  update platform_notice_schedule
  set queued=queued + added, last_profile=coalesce(cursor_id,last_profile), dispatched_at=case when progressed < 100 then now() end
  where id=job.id;
  return added;
end $$;

create or replace function admin_platform_notices() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('platform') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'templates', (select coalesce(jsonb_agg(to_jsonb(t) order by t.name), '[]'::jsonb) from platform_notice_templates t),
    'schedule', (select coalesce(jsonb_agg(to_jsonb(x) order by x.scheduled_at desc), '[]'::jsonb) from (
      select id, audience, scheduled_at, cancelled_at, dispatched_at, last_profile is not null as processing,
             queued, title_ar, title_en, url,
             (select jsonb_build_object(
                'reached', count(*) filter (where n.reached_at is not null),
                'no_device', count(*) filter (where n.sent_at is not null and n.reached_at is null),
                'failed', count(*) filter (where n.failed_at is not null),
                'waiting', count(*) filter (where n.sent_at is null and n.failed_at is null))
              from notifications n where n.notice_id = s.id having count(*) > 0) as delivery
      from platform_notice_schedule s order by scheduled_at desc limit 100
    ) x)
  );
end $$;
