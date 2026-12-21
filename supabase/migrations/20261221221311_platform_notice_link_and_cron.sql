-- L07-03 part 3: a link on platform notices (opened when the push is tapped), and the minute cron that sends
-- due notices. Links are internal paths, like every notification (notifications_url_check); /play redirects to
-- the Google Play listing. dispatch_platform_notices() existed since R25.7 but nothing called it, so scheduled notices never left.
alter table platform_notice_templates add column url text
  check (url is null or url ~ '^/[A-Za-z0-9/_?=&.%-]{0,200}$');
alter table platform_notice_schedule add column url text;

drop function admin_notice_template_save(uuid,text,text,text,text,text);
create function admin_notice_template_save(
  p_id uuid, p_name text, p_title_ar text, p_title_en text, p_body_ar text, p_body_en text, p_url text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare saved uuid;
begin
  if not platform_can('platform', true) then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_id is null then
    insert into platform_notice_templates(name,title_ar,title_en,body_ar,body_en,url)
    values (btrim(p_name),btrim(p_title_ar),btrim(p_title_en),btrim(p_body_ar),btrim(p_body_en),nullif(btrim(p_url),''))
    returning id into saved;
  else
    update platform_notice_templates
    set name=btrim(p_name), title_ar=btrim(p_title_ar), title_en=btrim(p_title_en),
        body_ar=btrim(p_body_ar), body_en=btrim(p_body_en), url=nullif(btrim(p_url),'')
    where id=p_id returning id into saved;
    if not found then raise exception 'القالب مش موجود.' using errcode = 'P0001'; end if;
  end if;
  return saved;
end $$;

create or replace function admin_platform_notices() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('platform') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'templates', (select coalesce(jsonb_agg(to_jsonb(t) order by t.name), '[]'::jsonb) from platform_notice_templates t),
    'schedule', (select coalesce(jsonb_agg(to_jsonb(x) order by x.scheduled_at desc), '[]'::jsonb) from (
      select id, audience, scheduled_at, cancelled_at, dispatched_at, last_profile is not null as processing,
             queued, title_ar, title_en, url
      from platform_notice_schedule order by scheduled_at desc limit 100
    ) x)
  );
end $$;

create or replace function admin_notice_schedule(p_id uuid, p_template uuid, p_audience text, p_at timestamptz) returns uuid
language plpgsql security definer set search_path = public as $$
declare t platform_notice_templates;
begin
  if not platform_can('platform', true) then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if exists (select 1 from platform_notice_schedule where id=p_id and created_by=auth.uid()) then return p_id; end if;
  if p_id is null or p_at is null or not isfinite(p_at) or p_at <= now()
     or p_audience is null or p_audience not in ('customers','barbers','everyone') then
    raise exception 'اختار مجموعة وميعاد في المستقبل.' using errcode = 'P0001';
  end if;
  select * into t from platform_notice_templates where id=p_template;
  if not found then raise exception 'القالب مش موجود.' using errcode = 'P0001'; end if;
  insert into platform_notice_schedule (id,template_id,title_ar,title_en,body_ar,body_en,url,audience,scheduled_at,created_by)
  values (p_id,t.id,t.title_ar,t.title_en,t.body_ar,t.body_en,t.url,p_audience,p_at,auth.uid())
  on conflict (id) do nothing;
  if not exists (select 1 from platform_notice_schedule where id=p_id and created_by=auth.uid()) then
    raise exception 'مش مسموح.' using errcode = 'P0001';
  end if;
  return p_id;
end $$;

-- Claim a due schedule, and advance its recipient cursor in the same transaction as the outbox inserts.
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
    insert into notifications(user_id, kind, title, body, url)
    select id, 'announcement',
      case when prefs->>'lang' = 'en' then job.title_en else job.title_ar end,
      case when prefs->>'lang' = 'en' then job.body_en else job.body_ar end,
      job.url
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

-- Up to 10 batches of 100 a minute: a notice to every user leaves within a few minutes.
create or replace function platform_notices_tick() returns void
language plpgsql security definer set search_path = public as $$
begin
  for i in 1..10 loop
    exit when dispatch_platform_notices() = 0;
  end loop;
end $$;

revoke all on function admin_notice_template_save(uuid,text,text,text,text,text,text) from public, anon;
grant execute on function admin_notice_template_save(uuid,text,text,text,text,text,text) to authenticated;
revoke all on function dispatch_platform_notices(), platform_notices_tick() from public, anon, authenticated;
grant execute on function dispatch_platform_notices() to service_role;

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$
      select cron.schedule('ehlaqly-notices', '* * * * *', 'select public.platform_notices_tick()')
      where not exists (select 1 from cron.job where jobname = 'ehlaqly-notices')
    $q$;
  end if;
end $$;
