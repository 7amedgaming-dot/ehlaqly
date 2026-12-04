-- R25.5: audited, read-only support sessions scoped to the selected shop and platform account.
create table shop_support_sessions (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops(id) on delete cascade,
  actor uuid not null references profiles(id) on delete cascade,
  reason text not null check (length(reason) between 3 and 180),
  started_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '15 minutes',
  ended_at timestamptz,
  check (expires_at = started_at + interval '15 minutes')
);
create unique index shop_support_one_open on shop_support_sessions(actor) where ended_at is null;
alter table shop_support_sessions enable row level security;
revoke all on shop_support_sessions from public, anon, authenticated;
create trigger platform_audit after insert or update on shop_support_sessions for each row
execute function platform_audit_row('always', 'id');

create function admin_shop_support_start(p_shop uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare who uuid := auth.uid(); why text := btrim(coalesce(p_reason, '')); session_id uuid;
begin
  if not platform_can('support.tickets', true) or not platform_can('shops.read') then
    raise exception 'مش مسموح.' using errcode = 'P0001';
  end if;
  if length(why) not between 3 and 180 then raise exception 'اكتب سبب فتح جلسة الدعم.' using errcode = 'P0001'; end if;
  if not exists (select 1 from shops where id = p_shop and deleted_at is null) then raise exception 'المحل مش موجود.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('shop-support:' || who::text, 0));
  update shop_support_sessions set ended_at = now() where actor = who and ended_at is null;
  insert into shop_support_sessions(shop_id, actor, reason) values (p_shop, who, why) returning id into session_id;
  return session_id;
end $$;

create function admin_shop_support_view(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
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
  return jsonb_build_object(
    'id', active_session.id, 'expires_at', active_session.expires_at, 'reason', active_session.reason,
    'open', s.is_open, 'visible', s.is_verified, 'state', sub_state(p_shop),
    'chairs', (select count(*) from chairs where shop_id = p_shop),
    'requests', (select count(*) from tickets where shop_id = p_shop and status = 'requested'),
    'queued', (select count(*) from tickets where shop_id = p_shop and status in ('queued','called','serving')),
    'appointments', (select count(*) from tickets where shop_id = p_shop and status = 'booked'
        and scheduled_at >= (date_trunc('day', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo')
        and scheduled_at < ((date_trunc('day', now() at time zone 'Africa/Cairo') + interval '1 day') at time zone 'Africa/Cairo'))
  );
end $$;

create function admin_shop_support_end(p_session uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('support.tickets') or not platform_can('shops.read') then
    raise exception 'مش مسموح.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from shop_support_sessions where id = p_session and actor = auth.uid()) then
    raise exception 'جلسة الدعم مش موجودة.' using errcode = 'P0001';
  end if;
  update shop_support_sessions set ended_at = now() where id = p_session and actor = auth.uid() and ended_at is null;
end $$;

revoke all on function admin_shop_support_start(uuid,text), admin_shop_support_view(uuid), admin_shop_support_end(uuid) from public, anon;
grant execute on function admin_shop_support_start(uuid,text), admin_shop_support_view(uuid), admin_shop_support_end(uuid) to authenticated;
