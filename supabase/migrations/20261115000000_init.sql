-- احلقلي / Ehlaqly — production database (Supabase / Postgres 15+)
--
-- Design for scale (100k shops, 1M users):
--   * Every queue change is one SECURITY DEFINER function that locks the shop row first
--     (select ... for update). One shop = one serialisation point, so two customers can never
--     get the same number or the same chair, while different shops never block each other.
--   * Customers read queue *state* through shop_state() (no names/phones of other customers).
--   * Home search uses a bounding-box index on (lat, lng), no PostGIS needed.
--   * Push notifications go into an outbox table (notifications) that an Edge Function sends.
--   * Timers (grace period ending, "leave now") run in tick(), called every minute by pg_cron,
--     and also lazily inside every shop action.
--
-- Mirrors the rules in src/lib/queue.ts and src/lib/actions.ts (the demo engine).

-- ============================================================ catalog
create table if not exists service_catalog (
  key text primary key,
  name text not null,
  duration_min int not null check (duration_min > 0),
  base_price int not null check (base_price >= 0),
  sort int not null default 0
);
insert into service_catalog (key, name, duration_min, base_price, sort) values
  ('hair', 'قص شعر', 30, 80, 1), ('beard', 'دقن', 15, 40, 2), ('both', 'شعر ودقن', 45, 110, 3),
  ('kids', 'حلاقة أطفال', 20, 60, 4), ('wash', 'غسيل شعر', 10, 25, 5), ('style', 'سشوار', 15, 40, 6),
  ('skin', 'تنظيف بشرة', 25, 120, 7), ('mask', 'ماسك للوش', 20, 70, 8), ('color', 'صبغة', 40, 150, 9),
  ('thread', 'فتلة', 10, 30, 10)
on conflict (key) do nothing;

-- ============================================================ people and shops
create table if not exists profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  role text not null default 'customer' check (role in ('customer', 'barber', 'admin')),
  full_name text not null default '',
  phone text unique,
  phone_verified boolean not null default false,
  points int not null default 0,
  visits int not null default 0,
  no_shows int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists shops (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references profiles (id),
  name text not null check (length(trim(name)) between 2 and 80),
  slug text not null unique,
  area text not null default '',
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  hours text not null default '',
  offer text,
  photos text[] not null default '{}',
  price_multiplier numeric(4, 2) not null default 1,
  invite_code text not null unique,
  is_verified boolean not null default false,
  is_open boolean not null default true,
  auto_advance boolean not null default true,
  grace_minutes int not null default 5 check (grace_minutes between 2 and 20),
  next_ticket_no int not null default 1,
  queue_len int not null default 0,        -- denormalised for the home list
  free_chairs int not null default 0,      -- denormalised for the home list
  rating_avg numeric(3, 2) not null default 0,
  rating_count int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists shops_geo on shops (lat, lng) where is_verified;
create index if not exists shops_owner on shops (owner_id);

create table if not exists shop_services (
  shop_id uuid not null references shops (id) on delete cascade,
  key text not null references service_catalog (key),
  price int not null check (price >= 0),
  primary key (shop_id, key)
);

-- One chair = one barber (as in the app).
create table if not exists chairs (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  position int not null,
  barber_name text not null,
  profile_id uuid references profiles (id),           -- the worker's account, if they joined with the code
  commission_pct int not null default 40 check (commission_pct between 0 and 100),
  status text not null default 'free' check (status in ('free', 'busy', 'waiting', 'off')),
  ticket_id uuid,
  ends_at timestamptz,
  grace_until timestamptz,
  unique (shop_id, position)
);
create index if not exists chairs_waiting on chairs (grace_until) where status = 'waiting';
create index if not exists chairs_profile on chairs (profile_id) where profile_id is not null;

create table if not exists tickets (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  customer_id uuid references profiles (id),
  group_id uuid,
  group_index int,
  group_size int,
  no int not null,
  name text not null default '',
  phone text,
  source text not null check (source in ('app', 'walk_in', 'qr')),
  services text[] not null check (cardinality(services) between 1 and 10),
  duration_min int not null check (duration_min > 0),
  price int not null check (price >= 0),
  preferred_chair_id uuid references chairs (id) on delete set null,
  status text not null default 'queued' check (status in ('queued', 'called', 'serving', 'done', 'paid', 'cancelled', 'no_show')),
  queue_pos bigint not null,
  travel_mode text not null default 'walk' check (travel_mode in ('walk', 'car')),
  travel_min int not null default 0 check (travel_min between 0 and 240),
  checked_in boolean not null default true,
  grace_used boolean not null default false,
  bumps int not null default 0,
  chair_id uuid references chairs (id) on delete set null,
  initial_wait_min int not null default 0,
  notified_leave_at timestamptz,
  called_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  pay_method text check (pay_method in ('app_wallet', 'vodafone_cash', 'instapay', 'card', 'cash')),
  tip int not null default 0 check (tip between 0 and 1000),
  paid_total int,
  created_at timestamptz not null default now()
);
alter table chairs drop constraint if exists chairs_ticket_fk;
alter table chairs add constraint chairs_ticket_fk foreign key (ticket_id) references tickets (id) on delete set null;
create index if not exists tickets_queue on tickets (shop_id, queue_pos) where status = 'queued';
create index if not exists tickets_customer_active on tickets (customer_id) where status in ('queued', 'called', 'serving', 'done');
create index if not exists tickets_shop_day on tickets (shop_id, finished_at desc) where finished_at is not null;
create index if not exists tickets_leave on tickets (shop_id) where status = 'queued' and not checked_in and notified_leave_at is null;

create table if not exists reviews (
  ticket_id uuid primary key references tickets (id) on delete cascade,
  shop_id uuid not null references shops (id) on delete cascade,
  chair_id uuid references chairs (id) on delete set null,
  customer_id uuid not null references profiles (id),
  stars int not null check (stars between 1 and 5),
  tags text[] not null default '{}',
  comment text not null default '' check (length(comment) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists reviews_shop on reviews (shop_id, created_at desc);

-- Outbox: an Edge Function reads unsent rows and sends them with Firebase Cloud Messaging.
create table if not exists notifications (
  id bigint generated always as identity primary key,
  user_id uuid not null references profiles (id) on delete cascade,
  shop_id uuid references shops (id) on delete cascade,
  kind text not null check (kind in ('info', 'ok', 'warn', 'bell')),
  title text not null,
  body text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists notifications_unsent on notifications (created_at) where sent_at is null;
create index if not exists notifications_user on notifications (user_id, created_at desc);

create table if not exists push_tokens (
  token text primary key,
  user_id uuid not null references profiles (id) on delete cascade,
  platform text not null default 'android',
  updated_at timestamptz not null default now()
);

-- ============================================================ helpers
create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function is_shop_staff(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from shops s where s.id = p_shop and s.owner_id = auth.uid())
      or exists (select 1 from chairs c where c.shop_id = p_shop and c.profile_id = auth.uid());
$$;

create or replace function require_user() returns uuid language plpgsql stable as $$
declare u uuid := auth.uid();
begin
  if u is null then raise exception 'لازم تسجل دخول الأول.' using errcode = 'P0001'; end if;
  return u;
end $$;

create or replace function require_staff(p_shop uuid) returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not (is_shop_staff(p_shop) or is_admin()) then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
end $$;

create or replace function notify_user(p_user uuid, p_shop uuid, p_kind text, p_title text, p_body text) returns void
language sql security definer set search_path = public as $$
  insert into notifications (user_id, shop_id, kind, title, body)
  select p_user, p_shop, p_kind, p_title, p_body where p_user is not null;
$$;

create or replace function svc_price(p_shop shops, p_key text) returns int language sql stable as $$
  select coalesce(
    (select ss.price from shop_services ss where ss.shop_id = p_shop.id and ss.key = p_key),
    (select (round(sc.base_price * p_shop.price_multiplier / 5) * 5)::int from service_catalog sc where sc.key = p_key)
  );
$$;

-- A shop offers every service unless it set its own price list (then only the priced ones).
create or replace function svc_offered(p_shop uuid, p_key text) returns boolean language sql stable as $$
  select exists (select 1 from service_catalog where key = p_key)
     and (not exists (select 1 from shop_services where shop_id = p_shop)
          or exists (select 1 from shop_services where shop_id = p_shop and key = p_key));
$$;

-- ============================================================ queue engine (internal; call with the shop row locked)
-- Minutes until each chair is free, and the expected start of every queued ticket.
create or replace function shop_estimate(p_shop uuid, p_now timestamptz default now())
returns table (ticket_id uuid, start_min numeric, chair_id uuid)
language plpgsql stable security definer set search_path = public as $$
declare
  ids uuid[]; av numeric[]; c record; t record; i int; best int; is_open boolean;
begin
  select s.is_open into is_open from shops s where s.id = p_shop;
  if not coalesce(is_open, false) then return; end if;
  for c in select ch.*, tk.duration_min as tdur from chairs ch left join tickets tk on tk.id = ch.ticket_id
           where ch.shop_id = p_shop order by ch.position loop
    ids := ids || c.id;
    av := av || case c.status
      when 'off' then null
      when 'busy' then greatest(0, extract(epoch from (coalesce(c.ends_at, p_now) - p_now)) / 60)
      when 'waiting' then greatest(0, extract(epoch from (coalesce(c.grace_until, p_now) - p_now)) / 60) + coalesce(c.tdur, 0)
      else 0 end;
  end loop;
  if ids is null then return; end if;
  for t in select tk.id, tk.duration_min, tk.preferred_chair_id from tickets tk
           where tk.shop_id = p_shop and tk.status = 'queued' order by tk.queue_pos loop
    best := null;
    if t.preferred_chair_id is not null then
      best := array_position(ids, t.preferred_chair_id);
      if best is not null and av[best] is null then best := null; end if;
    end if;
    if best is null then
      for i in 1 .. array_length(ids, 1) loop
        if av[i] is not null and (best is null or av[i] < av[best]) then best := i; end if;
      end loop;
    end if;
    if best is null then return; end if;   -- every chair is off
    ticket_id := t.id; start_min := av[best]; chair_id := ids[best];
    return next;
    av[best] := av[best] + t.duration_min;
  end loop;
end $$;

create or replace function refresh_shop_counts(p_shop uuid) returns void language sql security definer set search_path = public as $$
  update shops s set
    queue_len = (select count(*) from tickets t where t.shop_id = s.id and t.status = 'queued'),
    free_chairs = (select count(*) from chairs c where c.shop_id = s.id and c.status = 'free')
  where s.id = p_shop;
$$;

create or replace function start_service(p_chair uuid, p_ticket uuid, p_now timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets; c chairs;
begin
  select * into t from tickets where id = p_ticket;
  update chairs set status = 'busy', ticket_id = t.id, ends_at = p_now + make_interval(mins => t.duration_min), grace_until = null
    where id = p_chair returning * into c;
  update tickets set status = 'serving', started_at = p_now, chair_id = p_chair, checked_in = true where id = t.id;
  perform notify_user(t.customer_id, t.shop_id, 'info', 'بدأت الحلاقة', 'مع ' || c.barber_name);
end $$;

-- Seat the next eligible ticket on a free chair. App customers who haven't arrived get a grace period instead.
create or replace function pull_next(p_chair uuid, p_now timestamptz) returns boolean
language plpgsql security definer set search_path = public as $$
declare c chairs; s shops; t tickets; grace numeric; since numeric;
begin
  select * into c from chairs where id = p_chair;
  if c.status <> 'free' then return false; end if;
  select * into s from shops where id = c.shop_id;
  select tk.* into t from tickets tk
    left join chairs pc on pc.id = tk.preferred_chair_id
    where tk.shop_id = c.shop_id and tk.status = 'queued'
      and (tk.preferred_chair_id is null or tk.preferred_chair_id = c.id or pc.status = 'off')
    order by tk.queue_pos limit 1;
  if t.id is null then return false; end if;
  if t.checked_in then
    perform start_service(c.id, t.id, p_now);
  else
    since := coalesce(extract(epoch from (p_now - t.notified_leave_at)) / 60, 0);
    grace := greatest(s.grace_minutes, t.travel_min + 5 - since);
    update chairs set status = 'waiting', ticket_id = t.id, grace_until = p_now + make_interval(secs => grace * 60), ends_at = null where id = c.id;
    update tickets set status = 'called', called_at = p_now, chair_id = c.id where id = t.id;
    perform notify_user(t.customer_id, t.shop_id, 'bell', 'دورك جه!',
      'الكرسي مستنيك عند ' || c.barber_name || '. عندك ' || ceil(grace) || ' دقيقة توصل.');
  end if;
  return true;
end $$;

create or replace function fill_shop(p_shop uuid, p_now timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare s shops; c record;
begin
  select * into s from shops where id = p_shop;
  if s.auto_advance and s.is_open then
    for c in select id from chairs where shop_id = p_shop and status = 'free' order by position loop
      perform pull_next(c.id, p_now);
    end loop;
  end if;
  perform refresh_shop_counts(p_shop);
end $$;

-- Grace period ran out: first time → back of the queue; second time → no-show.
create or replace function expire_grace(p_chair uuid, p_now timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare c chairs; t tickets;
begin
  select * into c from chairs where id = p_chair;
  select * into t from tickets where id = c.ticket_id;
  update chairs set status = 'free', ticket_id = null, grace_until = null where id = c.id;
  if t.id is null then return; end if;
  if not t.grace_used then
    update tickets set status = 'queued', grace_used = true, chair_id = null, called_at = null,
      queue_pos = (select coalesce(max(queue_pos), 0) + 1 from tickets where shop_id = t.shop_id)
      where id = t.id;
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'فاتك الدور', 'عدّت المهلة ومجتش، فرجعناك آخر الدور. أول ما توصل دوس «وصلت المحل».');
  else
    update tickets set status = 'no_show', chair_id = null where id = t.id;
    update profiles set no_shows = no_shows + 1 where id = t.customer_id;
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'اتلغى دورك', 'مجتش مرتين في المهلة، فاتلغى الحجز.');
  end if;
end $$;

-- Process everything that is due in one shop (call with the shop locked).
create or replace function settle_shop(p_shop uuid, p_now timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare c record; e record; t tickets;
begin
  for c in select id from chairs where shop_id = p_shop and status = 'waiting' and grace_until <= p_now order by grace_until loop
    perform expire_grace(c.id, p_now);
  end loop;
  perform fill_shop(p_shop, p_now);
  -- "leave now": expected start ≤ travel time + 5 minutes
  for e in select * from shop_estimate(p_shop, p_now) loop
    select * into t from tickets where id = e.ticket_id;
    if not t.checked_in and t.notified_leave_at is null and e.start_min <= t.travel_min + 5 then
      update tickets set notified_leave_at = p_now where id = t.id;
      perform notify_user(t.customer_id, t.shop_id, 'bell', 'اتحرك دلوقتي',
        'دورك بعد حوالي ' || greatest(0, ceil(e.start_min)) || ' دقيقة، والمشوار ' || t.travel_min || ' دقيقة.');
    end if;
  end loop;
end $$;

create or replace function lock_shop(p_shop uuid) returns shops
language plpgsql security definer set search_path = public as $$
declare s shops;
begin
  select * into s from shops where id = p_shop for update;
  if s.id is null then raise exception 'المحل مش موجود.' using errcode = 'P0001'; end if;
  perform settle_shop(p_shop, now());
  return s;
end $$;

-- Scheduled every minute (pg_cron). skip locked = never waits on a busy shop; it'll be handled next minute.
create or replace function tick() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in
    select distinct s.id from shops s
    where exists (select 1 from chairs c where c.shop_id = s.id and c.status = 'waiting' and c.grace_until <= now())
       or exists (select 1 from tickets t where t.shop_id = s.id and t.status = 'queued' and not t.checked_in and t.notified_leave_at is null)
  loop
    perform 1 from shops where id = r.id for update skip locked;
    if found then perform settle_shop(r.id, now()); n := n + 1; end if;
  end loop;
  return n;
end $$;

-- ============================================================ public reads
-- Live queue of one shop, safe to show anyone: no names or phones except your own tickets.
create or replace function shop_state(p_shop uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare staff boolean := is_shop_staff(p_shop) or is_admin(); res jsonb;
begin
  if not exists (select 1 from shops where id = p_shop and (is_verified or staff)) then return null; end if;
  select jsonb_build_object(
    'chairs', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'position', c.position, 'barber', c.barber_name, 'status', c.status,
        'ends_at', c.ends_at, 'grace_until', c.grace_until) order by c.position) from chairs c where c.shop_id = p_shop), '[]'),
    'queue', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'no', t.no, 'start_min', e.start_min, 'chair_id', e.chair_id, 'duration_min', t.duration_min,
        'mine', t.customer_id is not distinct from auth.uid() and auth.uid() is not null,
        'name', case when staff or t.customer_id = auth.uid() then t.name end,
        'services', case when staff or t.customer_id = auth.uid() then to_jsonb(t.services) end,
        'source', case when staff then t.source end,
        'checked_in', case when staff then t.checked_in end) order by t.queue_pos)
      from tickets t join shop_estimate(p_shop) e on e.ticket_id = t.id), '[]'),
    'next_no', (select next_ticket_no from shops where id = p_shop)
  ) into res;
  return res;
end $$;

-- Verified shops inside a radius, with live counts. Bounding box first (indexed), exact distance second.
create or replace function nearby_shops(p_lat double precision, p_lng double precision, p_radius_km double precision default 5)
returns table (id uuid, slug text, name text, area text, lat double precision, lng double precision, distance_km double precision,
               rating_avg numeric, rating_count int, is_open boolean, queue_len int, free_chairs int, photo text, offer text)
language sql stable security definer set search_path = public as $$
  with box as (
    select p_radius_km / 111.0 as dlat, p_radius_km / (111.0 * greatest(cos(radians(p_lat)), 0.01)) as dlng
  )
  select s.id, s.slug, s.name, s.area, s.lat, s.lng,
    round((6371 * 2 * asin(sqrt(power(sin(radians(s.lat - p_lat) / 2), 2)
      + cos(radians(p_lat)) * cos(radians(s.lat)) * power(sin(radians(s.lng - p_lng) / 2), 2))))::numeric, 2)::double precision as distance_km,
    s.rating_avg, s.rating_count, s.is_open, s.queue_len, s.free_chairs, s.photos[1], s.offer
  from shops s, box
  where s.is_verified
    and s.lat between p_lat - box.dlat and p_lat + box.dlat
    and s.lng between p_lng - box.dlng and p_lng + box.dlng
  order by distance_km
  limit 100;
$$;

-- ============================================================ customer actions
create or replace function book(p_shop uuid, p_members jsonb, p_pref_chair uuid default null,
                                p_mode text default 'walk', p_travel_min int default 10)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  u uuid := require_user(); p profiles; s shops; grp uuid := gen_random_uuid();
  m jsonb; k text; keys text[]; dur int; price int; n int; i int := 0; t tickets; out_ids uuid[] := '{}'; first_no int;
begin
  select * into p from profiles where id = u for update;     -- one booking at a time per customer
  if p.id is null then raise exception 'لازم تسجل دخول الأول.' using errcode = 'P0001'; end if;
  if exists (select 1 from tickets where customer_id = u and status in ('queued', 'called', 'serving', 'done')) then
    raise exception 'عندك حجز شغال بالفعل.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_members) <> 'array' or jsonb_array_length(p_members) not between 1 and 5 then
    raise exception 'عدد الأفراد من 1 لـ 5.' using errcode = 'P0001';
  end if;
  if p_mode not in ('walk', 'car') then raise exception 'طريقة المجي مش مظبوطة.' using errcode = 'P0001'; end if;
  s := lock_shop(p_shop);
  if not s.is_verified then raise exception 'المحل مش موجود.' using errcode = 'P0001'; end if;
  if not s.is_open then raise exception 'المحل مقفول دلوقتي.' using errcode = 'P0001'; end if;
  if p_pref_chair is not null and not exists (select 1 from chairs where id = p_pref_chair and shop_id = p_shop) then
    raise exception 'الحلاق ده مش في المحل.' using errcode = 'P0001';
  end if;
  n := jsonb_array_length(p_members);
  for m in select value from jsonb_array_elements(p_members) loop
    i := i + 1;
    if jsonb_typeof(m) <> 'array' or jsonb_array_length(m) = 0 then raise exception 'اختار خدمة لكل فرد.' using errcode = 'P0001'; end if;
    select array_agg(distinct x) into keys from jsonb_array_elements_text(m) x;
    dur := 0; price := 0;
    foreach k in array keys loop
      if not svc_offered(p_shop, k) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
      dur := dur + (select duration_min from service_catalog where key = k);
      price := price + svc_price(s, k);
    end loop;
    update shops set next_ticket_no = next_ticket_no + 1 where id = p_shop returning next_ticket_no - 1 into first_no;
    insert into tickets (shop_id, customer_id, group_id, group_index, group_size, no, name, phone, source, services,
                         duration_min, price, preferred_chair_id, queue_pos, travel_mode, travel_min, checked_in)
    values (p_shop, u, case when n > 1 then grp end, case when n > 1 then i end, case when n > 1 then n end, first_no,
            case when n > 1 then p.full_name || ' · فرد ' || i else p.full_name end, p.phone, 'app', keys,
            dur, price, p_pref_chair,
            (select coalesce(max(queue_pos), 0) + 1 from tickets where shop_id = p_shop),
            p_mode, greatest(0, least(240, p_travel_min)), false)
    returning * into t;
    out_ids := out_ids || t.id;
  end loop;
  update tickets tk set initial_wait_min = greatest(1, ceil(e.start_min))::int
    from shop_estimate(p_shop) e where e.ticket_id = tk.id and tk.id = any (out_ids);
  perform notify_user(u, p_shop, 'ok', case when n > 1 then 'اتحجزت أدوار المجموعة' else 'اتحجز دورك' end,
    'في ' || s.name || '. هنقولك تتحرك امتى.');
  perform settle_shop(p_shop, now());
  return jsonb_build_object('ticket_ids', to_jsonb(out_ids));
end $$;

create or replace function my_ticket_locked(p_ticket uuid) returns tickets
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); t tickets;
begin
  select * into t from tickets where id = p_ticket and customer_id = u;
  if t.id is null then raise exception 'الحجز مش موجود.' using errcode = 'P0001'; end if;
  perform lock_shop(t.shop_id);
  select * into t from tickets where id = p_ticket;   -- re-read after settling
  return t;
end $$;

create or replace function check_in(p_ticket uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets := my_ticket_locked(p_ticket);
begin
  if t.checked_in then return; end if;
  update tickets set checked_in = true where id = t.id;
  if t.status = 'called' and t.chair_id is not null then perform start_service(t.chair_id, t.id, now()); end if;
  perform settle_shop(t.shop_id, now());
end $$;

create or replace function late(p_ticket uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets := my_ticket_locked(p_ticket); nxt tickets;
begin
  if t.status <> 'queued' then return; end if;
  if t.bumps >= 2 then raise exception 'استخدمت التأخير مرتين. لو هتتأخر أكتر الغي الحجز.' using errcode = 'P0001'; end if;
  select * into nxt from tickets where shop_id = t.shop_id and status = 'queued' and queue_pos > t.queue_pos order by queue_pos limit 1;
  if nxt.id is null then raise exception 'إنت آخر واحد في الدور، مفيش حد وراك تتأخر عنه.' using errcode = 'P0001'; end if;
  update tickets set queue_pos = case when id = t.id then nxt.queue_pos else t.queue_pos end where id in (t.id, nxt.id);
  update tickets set bumps = bumps + 1, notified_leave_at = null where id = t.id;
  perform settle_shop(t.shop_id, now());
end $$;

create or replace function cancel(p_ticket uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets := my_ticket_locked(p_ticket);
begin
  if t.status not in ('queued', 'called') then return; end if;
  update chairs set status = 'free', ticket_id = null, grace_until = null where ticket_id = t.id;
  update tickets set status = 'cancelled', chair_id = null where id = t.id;
  perform settle_shop(t.shop_id, now());
end $$;

create or replace function pay(p_ticket uuid, p_method text, p_tip int default 0, p_stars int default 0,
                               p_tags text[] default '{}', p_comment text default '')
returns void language plpgsql security definer set search_path = public as $$
declare t tickets := my_ticket_locked(p_ticket); total int;
begin
  if t.status <> 'done' then raise exception 'الحلاقة لسه ما خلصتش.' using errcode = 'P0001'; end if;
  if p_method not in ('app_wallet', 'vodafone_cash', 'instapay', 'card', 'cash') then raise exception 'طريقة دفع مش مظبوطة.' using errcode = 'P0001'; end if;
  if p_tip not between 0 and 1000 then raise exception 'البقشيش مش مظبوط.' using errcode = 'P0001'; end if;
  if p_stars not between 0 and 5 then raise exception 'التقييم من 1 لـ 5.' using errcode = 'P0001'; end if;
  total := t.price + p_tip;
  update tickets set status = 'paid', pay_method = p_method, tip = p_tip, paid_total = total where id = t.id;
  update profiles set points = points + round(total / 10.0)::int, visits = visits + 1 where id = t.customer_id;
  if p_stars > 0 then
    insert into reviews (ticket_id, shop_id, chair_id, customer_id, stars, tags, comment)
    values (t.id, t.shop_id, t.chair_id, t.customer_id, p_stars, coalesce(p_tags, '{}'), left(coalesce(p_comment, ''), 500));
    update shops set rating_avg = round(((rating_avg * rating_count) + p_stars) / (rating_count + 1), 2), rating_count = rating_count + 1
      where id = t.shop_id;
  end if;
end $$;

-- ============================================================ barber actions
create or replace function staff_chair(p_chair uuid) returns chairs
language plpgsql security definer set search_path = public as $$
declare c chairs;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الكرسي مش موجود.' using errcode = 'P0001'; end if;
  perform require_staff(c.shop_id);
  -- a worker can only operate their own chair; the owner can operate all
  if exists (select 1 from chairs w where w.shop_id = c.shop_id and w.profile_id = auth.uid())
     and c.profile_id is distinct from auth.uid()
     and not exists (select 1 from shops where id = c.shop_id and owner_id = auth.uid())
     and not is_admin() then
    raise exception 'ده كرسي زميلك.' using errcode = 'P0001';
  end if;
  perform lock_shop(c.shop_id);
  select * into c from chairs where id = p_chair;
  return c;
end $$;

create or replace function shop_finish(p_chair uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c chairs := staff_chair(p_chair); t tickets;
begin
  if c.status <> 'busy' then return; end if;
  select * into t from tickets where id = c.ticket_id;
  update chairs set status = 'free', ticket_id = null, ends_at = null where id = c.id;
  if t.customer_id is null then
    update tickets set status = 'paid', finished_at = now(), pay_method = 'cash', paid_total = t.price where id = t.id;
  else
    update tickets set status = 'done', finished_at = now() where id = t.id;
    perform notify_user(t.customer_id, t.shop_id, 'ok', 'نعيمًا!', 'خلصت الحلاقة. ادفع وقيّم الحلاق من الأبليكيشن.');
  end if;
  perform settle_shop(c.shop_id, now());
end $$;

create or replace function shop_start_next(p_chair uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c chairs := staff_chair(p_chair);
begin
  if not pull_next(c.id, now()) then raise exception 'مفيش زبون في الدور للكرسي ده.' using errcode = 'P0001'; end if;
  perform refresh_shop_counts(c.shop_id);
end $$;

create or replace function shop_toggle_break(p_chair uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c chairs := staff_chair(p_chair);
begin
  if c.status = 'free' then update chairs set status = 'off' where id = c.id;
  elsif c.status = 'off' then update chairs set status = 'free' where id = c.id; end if;
  perform settle_shop(c.shop_id, now());
end $$;

create or replace function shop_arrived(p_chair uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c chairs := staff_chair(p_chair);
begin
  if c.status <> 'waiting' or c.ticket_id is null then return; end if;
  perform start_service(c.id, c.ticket_id, now());
  perform refresh_shop_counts(c.shop_id);
end $$;

create or replace function shop_no_show(p_chair uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c chairs := staff_chair(p_chair); t tickets;
begin
  if c.status <> 'waiting' or c.ticket_id is null then return; end if;
  select * into t from tickets where id = c.ticket_id;
  update chairs set status = 'free', ticket_id = null, grace_until = null where id = c.id;
  update tickets set status = 'no_show', chair_id = null where id = t.id;
  update profiles set no_shows = no_shows + 1 where id = t.customer_id;
  perform notify_user(t.customer_id, t.shop_id, 'warn', 'الحلاق سجلك غياب', 'مجتش في المهلة، فالحجز اتلغى.');
  perform settle_shop(c.shop_id, now());
end $$;

create or replace function shop_remove(p_ticket uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets;
begin
  select * into t from tickets where id = p_ticket;
  if t.id is null then return; end if;
  perform require_staff(t.shop_id);
  perform lock_shop(t.shop_id);
  update tickets set status = 'cancelled' where id = t.id and status = 'queued';
  if found then perform notify_user(t.customer_id, t.shop_id, 'warn', 'المحل شالك من الدور', 'كلم المحل لو فيه حاجة غلط، أو احجز تاني.'); end if;
  perform settle_shop(t.shop_id, now());
end $$;

create or replace function shop_add_walk_in(p_shop uuid, p_services text[], p_pref_chair uuid default null, p_name text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare s shops; k text; dur int := 0; price int := 0; t tickets; no_ int;
begin
  perform require_staff(p_shop);
  s := lock_shop(p_shop);
  if p_services is null or cardinality(p_services) = 0 then raise exception 'اختار خدمة.' using errcode = 'P0001'; end if;
  foreach k in array p_services loop
    if not svc_offered(p_shop, k) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
    dur := dur + (select duration_min from service_catalog where key = k);
    price := price + svc_price(s, k);
  end loop;
  update shops set next_ticket_no = next_ticket_no + 1 where id = p_shop returning next_ticket_no - 1 into no_;
  insert into tickets (shop_id, no, name, source, services, duration_min, price, preferred_chair_id, queue_pos, checked_in)
  values (p_shop, no_, coalesce(nullif(trim(p_name), ''), 'زبون'), 'walk_in', p_services, dur, price, p_pref_chair,
          (select coalesce(max(queue_pos), 0) + 1 from tickets where shop_id = p_shop), true)
  returning * into t;
  perform settle_shop(p_shop, now());
  return t.id;
end $$;

create or replace function shop_update(p_shop uuid, p_is_open boolean default null, p_auto_advance boolean default null,
                                       p_grace int default null, p_photos text[] default null, p_offer text default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  if not (exists (select 1 from shops where id = p_shop and owner_id = auth.uid()) or is_admin()) then
    raise exception 'صاحب المحل بس اللي يغيّر الإعدادات.' using errcode = 'P0001';
  end if;
  perform lock_shop(p_shop);
  update shops set
    is_open = coalesce(p_is_open, is_open),
    auto_advance = coalesce(p_auto_advance, auto_advance),
    grace_minutes = coalesce(p_grace, grace_minutes),
    photos = coalesce(p_photos[1:6], photos),
    offer = coalesce(p_offer, offer)
  where id = p_shop;
  perform settle_shop(p_shop, now());
end $$;

-- ============================================================ sign-up
create or replace function ensure_profile(p_name text, p_phone text) returns profiles
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); p profiles;
begin
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'اكتب اسمك.' using errcode = 'P0001'; end if;
  insert into profiles (id, full_name, phone) values (u, trim(p_name), nullif(p_phone, ''))
  on conflict (id) do update set full_name = excluded.full_name, phone = coalesce(excluded.phone, profiles.phone)
  returning * into p;
  return p;
end $$;

create or replace function register_owner(p_name text, p_phone text, p_shop_name text, p_area text, p_lat double precision,
                                          p_lng double precision, p_hours text, p_barbers text[], p_prices jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare p profiles := ensure_profile(p_name, p_phone); sid uuid; b text; pos int := 0; k text; v int; code text;
begin
  if length(trim(coalesce(p_shop_name, ''))) < 2 then raise exception 'اكتب اسم المحل.' using errcode = 'P0001'; end if;
  if p_barbers is null or cardinality(array_remove(p_barbers, '')) = 0 then raise exception 'لازم يبقى فيه كرسي واحد على الأقل.' using errcode = 'P0001'; end if;
  if cardinality(p_barbers) > 30 then raise exception 'أقصى عدد 30 كرسي.' using errcode = 'P0001'; end if;
  update profiles set role = 'barber' where id = p.id and role = 'customer';
  loop
    code := upper(substr(translate(md5(random()::text || clock_timestamp()::text), '01', 'XY'), 1, 6));
    exit when not exists (select 1 from shops where invite_code = code);
  end loop;
  insert into shops (owner_id, name, slug, area, lat, lng, hours, invite_code)
  values (p.id, trim(p_shop_name), 's-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10), coalesce(p_area, ''),
          p_lat, p_lng, coalesce(p_hours, ''), code)
  returning id into sid;
  foreach b in array p_barbers loop
    if trim(b) <> '' then
      insert into chairs (shop_id, position, barber_name) values (sid, pos, trim(b));
      pos := pos + 1;
    end if;
  end loop;
  for k, v in select key, value::int from jsonb_each_text(coalesce(p_prices, '{}')) loop
    if exists (select 1 from service_catalog where key = k) and v > 0 then
      insert into shop_services (shop_id, key, price) values (sid, k, v);
    end if;
  end loop;
  perform refresh_shop_counts(sid);
  return sid;
end $$;

create or replace function join_as_worker(p_name text, p_phone text, p_code text) returns uuid
language plpgsql security definer set search_path = public as $$
declare p profiles := ensure_profile(p_name, p_phone); s shops; cid uuid;
begin
  select * into s from shops where invite_code = upper(trim(p_code)) for update;
  if s.id is null then raise exception 'الكود ده مش مظبوط. اطلبه تاني من صاحب المحل.' using errcode = 'P0001'; end if;
  update profiles set role = 'barber' where id = p.id and role = 'customer';
  select id into cid from chairs where shop_id = s.id and (profile_id = p.id or (profile_id is null and barber_name = trim(p_name))) limit 1;
  if cid is null then
    insert into chairs (shop_id, position, barber_name, profile_id, status)
    values (s.id, (select coalesce(max(position), -1) + 1 from chairs where shop_id = s.id), trim(p_name), p.id, 'off')
    returning id into cid;
  else
    update chairs set profile_id = p.id where id = cid;
  end if;
  return cid;
end $$;

create or replace function admin_set_verified(p_shop uuid, p_verified boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  update shops set is_verified = p_verified where id = p_shop;
end $$;

-- ============================================================ row level security
alter table service_catalog enable row level security;
alter table profiles enable row level security;
alter table shops enable row level security;
alter table shop_services enable row level security;
alter table chairs enable row level security;
alter table tickets enable row level security;
alter table reviews enable row level security;
alter table notifications enable row level security;
alter table push_tokens enable row level security;

drop policy if exists catalog_read on service_catalog;
create policy catalog_read on service_catalog for select using (true);
drop policy if exists profile_own on profiles;
create policy profile_own on profiles for select using (id = auth.uid() or is_admin());
drop policy if exists shops_read on shops;
create policy shops_read on shops for select using (is_verified or owner_id = auth.uid() or is_shop_staff(id) or is_admin());
drop policy if exists services_read on shop_services;
create policy services_read on shop_services for select using (true);
drop policy if exists chairs_read on chairs;
create policy chairs_read on chairs for select using (true);
drop policy if exists tickets_read on tickets;
create policy tickets_read on tickets for select using (customer_id = auth.uid() or is_shop_staff(shop_id) or is_admin());
drop policy if exists reviews_read on reviews;
create policy reviews_read on reviews for select using (true);
drop policy if exists notifications_own on notifications;
create policy notifications_own on notifications for select using (user_id = auth.uid());
drop policy if exists push_own on push_tokens;
create policy push_own on push_tokens for all using (user_id = auth.uid()) with check (user_id = auth.uid());
-- No insert/update/delete policies on the rest: every write goes through the functions above.

-- Internal engine functions are not callable by app users.
do $$
declare f text;
begin
  foreach f in array array['shop_estimate(uuid,timestamptz)', 'refresh_shop_counts(uuid)', 'start_service(uuid,uuid,timestamptz)',
    'pull_next(uuid,timestamptz)', 'fill_shop(uuid,timestamptz)', 'expire_grace(uuid,timestamptz)', 'settle_shop(uuid,timestamptz)',
    'lock_shop(uuid)', 'tick()', 'notify_user(uuid,uuid,text,text,text)', 'my_ticket_locked(uuid)', 'staff_chair(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;

-- Supabase-only setup (skipped automatically when these features are missing, e.g. in local tests).
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table shops, chairs, tickets, notifications;
  end if;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    perform cron.schedule('ehlaqly-tick', '* * * * *', 'select public.tick()');
  end if;
end $$;
