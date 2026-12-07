-- Ehlaqly 2.0 decisions 88 and 89.
-- 88: the haircut reminder is opt-in. The customer turns it on and picks the period (14, 21, 28, 35 or 45 days);
--     rebook_tick sends it once per visit, only when nothing was booked since, and never when it is off.
--     (Before, every customer got it after 21 days.)
-- 89: a booking share link. The customer makes a link for their own live booking; anyone with it sees the shop,
--     its area and map place, the time and the state, and nothing else: no name, phone, services, price or
--     number, and no action. It ends after 24 hours (or 6 hours after the appointment) and the customer can
--     stop it. One live link per booking; making it again returns the same one.

alter table profiles add column if not exists haircut_remind_days int
  check (haircut_remind_days is null or haircut_remind_days in (14, 21, 28, 35, 45));

/** Customer: the reminder period in days, or null when off. */
create or replace function my_haircut_reminder() returns int
language sql stable security definer set search_path = public as $$
  select haircut_remind_days from profiles where id = require_user()
$$;

/** Customer: turn the reminder on with a period (14, 21, 28, 35, 45) or off (null). */
create or replace function my_haircut_reminder_set(p_days int) returns int
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user();
begin
  if p_days is not null and p_days not in (14, 21, 28, 35, 45) then
    raise exception 'اختار المدة من القايمة.' using errcode = 'P0001';
  end if;
  update profiles set haircut_remind_days = p_days where id = u;
  return p_days;
end $$;

-- live version: 20261126000000_shop_growth; only customers who turned the reminder on, after their own period
create or replace function rebook_tick() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in
    select distinct on (t.customer_id) t.id, t.customer_id, t.shop_id, s.name, s.slug, p.haircut_remind_days as days
    from tickets t join shops s on s.id = t.shop_id
    join profiles p on p.id = t.customer_id and p.deleted_at is null and p.haircut_remind_days is not null
    where t.status = 'paid' and t.customer_id is not null
      and t.finished_at <= now() - make_interval(days => p.haircut_remind_days)
      and t.finished_at > now() - make_interval(days => p.haircut_remind_days + 7)
      and t.rebook_nudged_at is null
      and not exists (select 1 from tickets t2 where t2.customer_id = t.customer_id and t2.created_at > t.finished_at)
    order by t.customer_id, t.finished_at desc
    limit 500
  loop
    update tickets set rebook_nudged_at = now() where id = r.id;
    perform notify_user(r.customer_id, r.shop_id, 'info', 'جه وقت الحلاقة؟',
      format('بقالك %s يوم من آخر حلاقة في %s. احجز دورك من غير انتظار.', r.days, r.name));
    n := n + 1;
  end loop;
  return n;
end $$;

create table if not exists booking_shares (
  token text primary key check (token ~ '^[A-Za-z0-9_-]{22,64}$'),
  group_id uuid not null,
  customer_id uuid not null references profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  revoked_at timestamptz
);
create index if not exists booking_shares_group on booking_shares (group_id) where revoked_at is null;
create index if not exists booking_shares_customer on booking_shares (customer_id);
alter table booking_shares enable row level security;
revoke all on table booking_shares from public;

/** Customer: a view-only link for their own live booking. Returns {token, expires_at}. */
create or replace function booking_share_create(p_group uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); at_ timestamptz; n int; sh booking_shares;
begin
  select count(*), max(scheduled_at) into n, at_ from tickets
    where group_id = p_group and customer_id = u and status in ('requested', 'booked', 'queued', 'called', 'serving');
  if n = 0 then raise exception 'الحجز ده مش متاح للمشاركة.' using errcode = 'P0001'; end if;
  select * into sh from booking_shares where group_id = p_group and customer_id = u and revoked_at is null and expires_at > now()
    order by created_at desc limit 1;
  if sh.token is null then
    insert into booking_shares (token, group_id, customer_id, expires_at)
    values (replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), p_group, u,
            greatest(now() + interval '24 hours', coalesce(at_ + interval '6 hours', now())))
    returning * into sh;
  end if;
  return jsonb_build_object('token', sh.token, 'expires_at', sh.expires_at);
end $$;

/** Customer: stop every link of their booking. */
create or replace function booking_share_revoke(p_group uuid) returns int
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); n int;
begin
  update booking_shares set revoked_at = now() where group_id = p_group and customer_id = u and revoked_at is null;
  get diagnostics n = row_count;
  return n;
end $$;

/** Anyone with the link: the shop, the time and the state. Null when the link is unknown, stopped or expired. */
create or replace function booking_share_view(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'shop', s.name, 'slug', s.slug, 'area', s.area, 'lat', s.lat, 'lng', s.lng,
    'scheduled_at', min(t.scheduled_at), 'people', count(*),
    'state', case when bool_or(t.status = 'serving') then 'serving' when bool_or(t.status = 'called') then 'called'
                  when bool_or(t.status in ('booked', 'queued')) then 'confirmed' when bool_or(t.status = 'requested') then 'waiting'
                  when bool_or(t.status in ('done', 'paid')) then 'done' else 'ended' end,
    'expires_at', b.expires_at)
  from booking_shares b
  join tickets t on t.group_id = b.group_id and t.customer_id = b.customer_id
  join shops s on s.id = t.shop_id and s.deleted_at is null
  where p_token ~ '^[A-Za-z0-9_-]{22,64}$' and b.token = p_token and b.revoked_at is null and b.expires_at > now()
  group by s.id, b.expires_at
$$;

do $$
begin
  revoke all on function my_haircut_reminder(), my_haircut_reminder_set(int), booking_share_create(uuid),
    booking_share_revoke(uuid), booking_share_view(text) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table booking_shares from anon;
    revoke all on function my_haircut_reminder(), my_haircut_reminder_set(int), booking_share_create(uuid), booking_share_revoke(uuid) from anon;
    grant execute on function booking_share_view(text) to anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on table booking_shares from authenticated;
    grant execute on function my_haircut_reminder(), my_haircut_reminder_set(int), booking_share_create(uuid),
      booking_share_revoke(uuid), booking_share_view(text) to authenticated;
  end if;
end $$;
