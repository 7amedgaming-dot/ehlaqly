-- R25.7: bilingual push templates and a scheduled outbox with explicit audiences.
alter table notifications drop constraint notifications_kind_check;
alter table notifications add constraint notifications_kind_check
  check (kind in ('info','ok','warn','bell','announcement'));

create table platform_notice_templates (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (length(name) between 2 and 80),
  title_ar text not null check (length(title_ar) between 2 and 90),
  title_en text not null check (length(title_en) between 2 and 90),
  body_ar text not null check (length(body_ar) between 2 and 320),
  body_en text not null check (length(body_en) between 2 and 320)
);

create table platform_notice_schedule (
  id uuid primary key,
  template_id uuid not null references platform_notice_templates(id),
  title_ar text not null,
  title_en text not null,
  body_ar text not null,
  body_en text not null,
  audience text not null check (audience in ('customers','barbers','everyone')),
  scheduled_at timestamptz not null,
  created_by uuid references profiles(id) on delete set null,
  cancelled_at timestamptz,
  dispatched_at timestamptz,
  last_profile uuid,
  queued int not null default 0
);
create index platform_notice_due on platform_notice_schedule(scheduled_at, id)
  where cancelled_at is null and dispatched_at is null;
alter table platform_notice_templates enable row level security;
alter table platform_notice_schedule enable row level security;
revoke all on platform_notice_templates, platform_notice_schedule from public, anon, authenticated;
create trigger platform_audit after insert or update on platform_notice_templates
for each row execute function platform_audit_row('always', 'id');
create trigger platform_audit after insert or update of cancelled_at on platform_notice_schedule
for each row execute function platform_audit_row('always', 'id');

create function admin_platform_notices() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('platform') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'templates', (select coalesce(jsonb_agg(to_jsonb(t) order by t.name), '[]'::jsonb) from platform_notice_templates t),
    'schedule', (select coalesce(jsonb_agg(to_jsonb(x) order by x.scheduled_at desc), '[]'::jsonb) from (
      select id, audience, scheduled_at, cancelled_at, dispatched_at, last_profile is not null as processing,
             queued, title_ar, title_en
      from platform_notice_schedule order by scheduled_at desc limit 100
    ) x)
  );
end $$;

create function admin_notice_template_save(
  p_id uuid, p_name text, p_title_ar text, p_title_en text, p_body_ar text, p_body_en text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare saved uuid;
begin
  if not platform_can('platform', true) then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_id is null then
    insert into platform_notice_templates(name,title_ar,title_en,body_ar,body_en)
    values (btrim(p_name),btrim(p_title_ar),btrim(p_title_en),btrim(p_body_ar),btrim(p_body_en))
    returning id into saved;
  else
    update platform_notice_templates
    set name=btrim(p_name), title_ar=btrim(p_title_ar), title_en=btrim(p_title_en),
        body_ar=btrim(p_body_ar), body_en=btrim(p_body_en)
    where id=p_id returning id into saved;
    if not found then raise exception 'القالب مش موجود.' using errcode = 'P0001'; end if;
  end if;
  return saved;
end $$;

create function admin_notice_schedule(p_id uuid, p_template uuid, p_audience text, p_at timestamptz) returns uuid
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
  insert into platform_notice_schedule (id,template_id,title_ar,title_en,body_ar,body_en,audience,scheduled_at,created_by)
  values (p_id,t.id,t.title_ar,t.title_en,t.body_ar,t.body_en,p_audience,p_at,auth.uid())
  on conflict (id) do nothing;
  if not exists (select 1 from platform_notice_schedule where id=p_id and created_by=auth.uid()) then
    raise exception 'مش مسموح.' using errcode = 'P0001';
  end if;
  return p_id;
end $$;

create function admin_notice_cancel(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('platform', true) then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  update platform_notice_schedule set cancelled_at=now()
  where id=p_id and cancelled_at is null and dispatched_at is null and last_profile is null and scheduled_at > now();
  if not found then raise exception 'ميعاد الإرسال بدأ أو الإشعار اتلغى.' using errcode = 'P0001'; end if;
end $$;

-- Claim a due schedule, and advance its recipient cursor in the same transaction as the outbox inserts.
create function dispatch_platform_notices() returns int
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
    insert into notifications(user_id, kind, title, body)
    select id, 'announcement',
      case when prefs->>'lang' = 'en' then job.title_en else job.title_ar end,
      case when prefs->>'lang' = 'en' then job.body_en else job.body_ar end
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

revoke all on function admin_platform_notices(), admin_notice_template_save(uuid,text,text,text,text,text),
  admin_notice_schedule(uuid,uuid,text,timestamptz), admin_notice_cancel(uuid) from public, anon;
grant execute on function admin_platform_notices(), admin_notice_template_save(uuid,text,text,text,text,text),
  admin_notice_schedule(uuid,uuid,text,timestamptz), admin_notice_cancel(uuid) to authenticated;
revoke all on function dispatch_platform_notices() from public, anon, authenticated;
grant execute on function dispatch_platform_notices() to service_role;
