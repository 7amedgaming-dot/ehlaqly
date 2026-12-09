-- Admin 2.0 §22 (owner, 2026-12-09): the shop support session (migration 264) gets:
--   * a chosen length: 5 to 60 minutes (was always 15), still ending on its own;
--   * the shop told: the owner gets a notification when it starts, and the shop's staff see a banner while it runs
--     (shop_support_active) — the owner can end it at once (shop_support_end_mine);
--   * every look at the shop during the session written to the audit log (action 'support_view');
--   * the shop's session history for the admin (admin_shop_support_history).
-- Unchanged: read only, no money figures, no password, fresh 2FA to start, start / end audited.

do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid = 'shop_support_sessions'::regclass and contype = 'c'
             and pg_get_constraintdef(oid) like '%expires_at%' loop
    execute format('alter table shop_support_sessions drop constraint %I', c);
  end loop;
end $$;
alter table shop_support_sessions add column if not exists minutes int not null default 15 check (minutes between 5 and 60);
alter table shop_support_sessions add column if not exists ended_by text check (ended_by in ('staff', 'owner'));
alter table shop_support_sessions alter column expires_at drop default;
alter table shop_support_sessions add constraint shop_support_sessions_length check (expires_at = started_at + make_interval(mins => minutes));

drop function if exists admin_shop_support_start(uuid, text);
create function admin_shop_support_start(p_shop uuid, p_reason text, p_minutes int default 15) returns uuid
language plpgsql security definer set search_path = public as $$
declare who uuid := auth.uid(); why text := btrim(coalesce(p_reason, '')); session_id uuid; owner_ uuid; mins int := coalesce(p_minutes, 15);
begin
  if not platform_can('support.tickets', true) or not platform_can('shops.read') then
    raise exception 'مش مسموح.' using errcode = 'P0001';
  end if;
  if length(why) not between 3 and 180 then raise exception 'اكتب سبب فتح جلسة الدعم.' using errcode = 'P0001'; end if;
  if mins not between 5 and 60 then raise exception 'مدة الجلسة من 5 لـ 60 دقيقة.' using errcode = 'P0001'; end if;
  select owner_id into owner_ from shops where id = p_shop and deleted_at is null;
  if not found then raise exception 'المحل مش موجود.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('shop-support:' || who::text, 0));
  update shop_support_sessions set ended_at = now(), ended_by = 'staff' where actor = who and ended_at is null;
  insert into shop_support_sessions(shop_id, actor, reason, minutes, started_at, expires_at)
  values (p_shop, who, why, mins, now(), now() + make_interval(mins => mins)) returning id into session_id;
  perform notify_user(owner_, p_shop, 'info', 'فريق احلقلي فتح جلسة دعم لمحلك',
    format('السبب: %s · لمدة %s دقيقة. الجلسة للاطلاع بس ومن غير كلمة السر، وتقدر تنهيها من شاشة المحل.', why, mins));
  return session_id;
end $$;

create or replace function admin_shop_support_view(p_shop uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare active_session shop_support_sessions; s shops;
begin
  if not platform_can('support.tickets') or not platform_can('shops.read') then
    raise exception 'مش مسموح.' using errcode = 'P0001';
  end if;
  select * into active_session from shop_support_sessions
  where shop_id = p_shop and actor = auth.uid() and ended_at is null and expires_at > now();
  if active_session.id is null then return null; end if;
  select * into s from shops where id = p_shop and deleted_at is null;
  if s.id is null then return null; end if;
  insert into platform_audit_log (actor, actor_role, aal, action, target_table, target_id, before, after)
  values (auth.uid(), platform_role(auth.uid()), jwt_claims() ->> 'aal', 'support_view', 'shops', p_shop::text, null,
          jsonb_build_object('session', active_session.id));
  return jsonb_build_object(
    'id', active_session.id, 'expires_at', active_session.expires_at, 'reason', active_session.reason, 'minutes', active_session.minutes,
    'open', s.is_open, 'visible', shop_bookable(s.id), 'state', sub_state(p_shop),
    'chairs', (select count(*) from chairs where shop_id = p_shop),
    'requests', (select count(*) from tickets where shop_id = p_shop and status = 'requested'),
    'queued', (select count(*) from tickets where shop_id = p_shop and status in ('queued','called','serving')),
    'appointments', (select count(*) from tickets where shop_id = p_shop and status = 'booked'
        and scheduled_at >= (date_trunc('day', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo')
        and scheduled_at < ((date_trunc('day', now() at time zone 'Africa/Cairo') + interval '1 day') at time zone 'Africa/Cairo'))
  );
end $$;

create or replace function admin_shop_support_end(p_session uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('support.tickets') or not platform_can('shops.read') then
    raise exception 'مش مسموح.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from shop_support_sessions where id = p_session and actor = auth.uid()) then
    raise exception 'جلسة الدعم مش موجودة.' using errcode = 'P0001';
  end if;
  update shop_support_sessions set ended_at = now(), ended_by = 'staff' where id = p_session and actor = auth.uid() and ended_at is null;
end $$;

/** The shop's team: is احلقلي's support looking at this shop right now? */
create or replace function shop_support_active(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return (select jsonb_build_object('reason', reason, 'expires_at', expires_at, 'minutes', minutes)
          from shop_support_sessions where shop_id = p_shop and ended_at is null and expires_at > now()
          order by started_at desc limit 1);
end $$;

/** The owner ends every open support session on their shop at once. */
create or replace function shop_support_end_mine(p_shop uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform require_owner(p_shop);
  update shop_support_sessions set ended_at = now(), ended_by = 'owner'
  where shop_id = p_shop and ended_at is null and expires_at > now();
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function admin_shop_support_history(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('support.tickets') or not platform_can('shops.read') then
    raise exception 'مش مسموح.' using errcode = 'P0001';
  end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', x.id, 'by', coalesce(p.full_name, ''), 'reason', x.reason, 'minutes', x.minutes,
      'started_at', x.started_at, 'ended_at', coalesce(x.ended_at, case when x.expires_at <= now() then x.expires_at end),
      'ended_by', case when x.ended_at is null and x.expires_at <= now() then 'timeout' else x.ended_by end,
      'views', (select count(*) from platform_audit_log a where a.action = 'support_view' and a.after ->> 'session' = x.id::text))
    order by x.started_at desc)
    from (select * from shop_support_sessions where shop_id = p_shop order by started_at desc limit 20) x
    left join profiles p on p.id = x.actor), '[]'::jsonb);
end $$;

do $$ begin
  revoke all on function admin_shop_support_start(uuid, text, int), admin_shop_support_view(uuid), admin_shop_support_end(uuid),
    shop_support_active(uuid), shop_support_end_mine(uuid), admin_shop_support_history(uuid) from public, anon;
  grant execute on function admin_shop_support_start(uuid, text, int), admin_shop_support_view(uuid), admin_shop_support_end(uuid),
    shop_support_active(uuid), shop_support_end_mine(uuid), admin_shop_support_history(uuid) to authenticated;
end $$;
