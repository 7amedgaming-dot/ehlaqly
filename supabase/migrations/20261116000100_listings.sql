-- Barber shops listed from open map data (OpenStreetMap, ODbL) that are not on احلقلي yet.
-- Customers can call or WhatsApp them; there is no queue or wait time for them.
-- The owner can claim the shop («ده محلي») or ask for it to be removed.

create table if not exists listings (
  id uuid primary key default gen_random_uuid(),
  source text not null default 'osm' check (source in ('osm', 'manual')),
  source_id text not null,                         -- e.g. 'node/123456'
  name text not null check (length(trim(name)) between 2 and 120),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  phone text,                                       -- normalised: 01xxxxxxxxx or 02xxxxxxxx
  whatsapp text,                                    -- mobile numbers only
  address text not null default '',
  hours text not null default '',
  claimed_shop_id uuid references shops (id) on delete set null,
  hidden boolean not null default false,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (source, source_id)
);
create index if not exists listings_geo on listings (lat, lng) where not hidden and claimed_shop_id is null;

create table if not exists listing_requests (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references listings (id) on delete cascade,
  kind text not null check (kind in ('claim', 'remove')),
  name text not null check (length(trim(name)) between 2 and 60),
  phone text not null check (phone ~ '^01[0125][0-9]{8}$'),
  note text not null default '' check (length(note) <= 300),
  requested_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  handled_at timestamptz
);
create index if not exists listing_requests_open on listing_requests (created_at) where handled_at is null;

/** Map-listed shops near a point, nearest first (bounding box, then exact distance). */
create or replace function nearby_listings(p_lat double precision, p_lng double precision, p_radius_km double precision default 5, p_limit int default 60)
returns table (id uuid, name text, lat double precision, lng double precision, phone text, whatsapp text, address text, hours text, distance_km double precision)
language sql stable security definer set search_path = public as $$
  with box as (
    select least(greatest(p_radius_km, 0.5), 30) as r,
           least(greatest(p_radius_km, 0.5), 30) / 111.0 as dlat,
           least(greatest(p_radius_km, 0.5), 30) / (111.0 * greatest(cos(radians(p_lat)), 0.1)) as dlng
  )
  select l.id, l.name, l.lat, l.lng, l.phone, l.whatsapp, l.address, l.hours,
         round((6371 * 2 * asin(sqrt(power(sin(radians(l.lat - p_lat) / 2), 2)
           + cos(radians(p_lat)) * cos(radians(l.lat)) * power(sin(radians(l.lng - p_lng) / 2), 2))))::numeric, 2)::double precision as distance_km
  from listings l, box
  where not l.hidden and l.claimed_shop_id is null
    and l.lat between p_lat - box.dlat and p_lat + box.dlat
    and l.lng between p_lng - box.dlng and p_lng + box.dlng
  order by distance_km
  limit least(greatest(p_limit, 1), 200)
$$;

/** «ده محلي» or «امسحوا محلي»: anyone can send it; the احلقلي team checks it by phone. Max 3 open requests per number. */
create or replace function listing_request(p_listing uuid, p_kind text, p_name text, p_phone text, p_note text default '')
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_kind not in ('claim', 'remove') then raise exception 'نوع الطلب مش مظبوط.' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'اكتب اسمك.' using errcode = 'P0001'; end if;
  if coalesce(p_phone, '') !~ '^01[0125][0-9]{8}$' then raise exception 'رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.' using errcode = 'P0001'; end if;
  if not exists (select 1 from listings where id = p_listing) then raise exception 'المحل ده مش موجود.' using errcode = 'P0001'; end if;
  if (select count(*) from listing_requests where phone = p_phone and handled_at is null) >= 3 then
    raise exception 'عندك طلبات لسه بنراجعها. هنكلمك قريب.' using errcode = 'P0001';
  end if;
  insert into listing_requests (listing_id, kind, name, phone, note, requested_by)
  values (p_listing, p_kind, trim(p_name), p_phone, left(coalesce(p_note, ''), 300), auth.uid());
end $$;

/** Admin: hide or show a listing, or mark it as claimed by a registered shop. */
create or replace function admin_listing(p_listing uuid, p_hidden boolean, p_claimed_shop uuid default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  update listings set hidden = coalesce(p_hidden, hidden), claimed_shop_id = coalesce(p_claimed_shop, claimed_shop_id), updated_at = now()
    where id = p_listing;
  update listing_requests set handled_at = now() where listing_id = p_listing and handled_at is null;
end $$;

alter table listings enable row level security;
alter table listing_requests enable row level security;
drop policy if exists listings_read on listings;
create policy listings_read on listings for select using (not hidden or is_admin());
drop policy if exists listing_requests_admin on listing_requests;
create policy listing_requests_admin on listing_requests for select using (is_admin());
