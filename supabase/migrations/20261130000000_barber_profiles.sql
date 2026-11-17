-- EHLAQLY 2.0 phase 1: barber profiles, choosing a barber, favorites.
-- No separate barber rating: the shop's rating stays the only one.

-- ============================================================ barber profiles
create table if not exists barber_profiles (
  chair_id uuid primary key references chairs (id) on delete cascade,
  bio text not null default '' check (length(bio) <= 300),
  photo_url text check (photo_url is null or (photo_url ~ '^https://' and length(photo_url) <= 500)),
  skills text[] not null default '{}',
  experience_years int check (experience_years is null or experience_years between 0 and 60),
  services text[] not null default '{}',          -- empty = every service the shop offers
  days_off int[] not null default '{}',           -- 0 = Sunday .. 6 = Saturday (Cairo time)
  active boolean not null default true,           -- shown to customers and bookable by name
  updated_at timestamptz not null default now()
);
alter table barber_profiles enable row level security;   -- read and written only through the functions below

/** The barber themself, or the shop owner (and the admin through is_shop_owner). */
create or replace function can_edit_barber(p_chair uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from chairs c where c.id = p_chair and (c.profile_id = auth.uid() or is_shop_owner(c.shop_id)))
$$;

create or replace function shop_visible(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from shops s where s.id = p_shop and s.is_verified and sub_state(s.id) in ('trial', 'active', 'grace'))
$$;

create or replace function cairo_dow(p_at timestamptz) returns int language sql immutable as $$
  select extract(dow from (p_at at time zone 'Africa/Cairo'))::int
$$;

create or replace function barber_json(c chairs, bp barber_profiles) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'chair_id', c.id, 'barber', c.barber_name, 'status', c.status, 'role', c.role,
    'bio', coalesce(bp.bio, ''), 'photo_url', bp.photo_url, 'skills', to_jsonb(coalesce(bp.skills, '{}')),
    'experience_years', bp.experience_years, 'days_off', to_jsonb(coalesce(bp.days_off, '{}')),
    'off_today', coalesce(cairo_dow(now()) = any (bp.days_off), false),
    'services', coalesce((select jsonb_agg(jsonb_build_object('key', k.key, 'name', k.name) order by k.sort)
                          from service_catalog k
                          where svc_offered(c.shop_id, k.key) and (coalesce(cardinality(bp.services), 0) = 0 or k.key = any (bp.services))), '[]'::jsonb))
$$;

/** Customers: the shop's barbers who are shown (no profile yet = shown with the name only). */
create or replace function shop_barbers(p_shop uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(barber_json(c, bp) order by c.position), '[]'::jsonb)
  from chairs c left join barber_profiles bp on bp.chair_id = c.id
  where c.shop_id = p_shop and shop_visible(p_shop) and coalesce(bp.active, true)
$$;

/** Customers: one barber's page, with the shop it belongs to. */
create or replace function barber_public(p_chair uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select barber_json(c, bp) || jsonb_build_object('shop', jsonb_build_object(
           'id', s.id, 'slug', s.slug, 'name', s.name, 'area', s.area, 'rating_avg', s.rating_avg,
           'rating_count', s.rating_count, 'is_open', s.is_open, 'badge', s.badge, 'bookable', shop_bookable(s.id)))
  from chairs c join shops s on s.id = c.shop_id left join barber_profiles bp on bp.chair_id = c.id
  where c.id = p_chair and shop_visible(s.id) and coalesce(bp.active, true)
$$;

/** The barber (or owner) opens the profile to edit it. */
create or replace function barber_profile_get(p_chair uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c chairs; bp barber_profiles;
begin
  if not can_edit_barber(p_chair) then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select * into c from chairs where id = p_chair;
  select * into bp from barber_profiles where chair_id = p_chair;
  return barber_json(c, bp) || jsonb_build_object('active', coalesce(bp.active, true), 'shop_id', c.shop_id,
    'service_keys', to_jsonb(coalesce(bp.services, '{}')),
    'shop_services', coalesce((select jsonb_agg(jsonb_build_object('key', k.key, 'name', k.name) order by k.sort)
                               from service_catalog k where svc_offered(c.shop_id, k.key)), '[]'::jsonb));
end $$;

/** The barber edits their own profile; the owner can edit any barber's in the shop. Prices stay the shop's. */
create or replace function barber_profile_update(p_chair uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c chairs; sk text[]; sv text[]; dof int[]; k text; yrs int; photo text;
begin
  if not can_edit_barber(p_chair) then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select * into c from chairs where id = p_chair;
  if length(coalesce(p->>'bio', '')) > 300 then raise exception 'النبذة طويلة. خليها أقل من 300 حرف.' using errcode = 'P0001'; end if;
  select coalesce(array_agg(distinct left(trim(x), 30)) filter (where trim(x) <> ''), '{}') into sk
    from jsonb_array_elements_text(coalesce(p->'skills', '[]'::jsonb)) x;
  if cardinality(sk) > 10 then raise exception 'أقصى عدد 10 مهارات.' using errcode = 'P0001'; end if;
  select coalesce(array_agg(distinct x), '{}') into sv from jsonb_array_elements_text(coalesce(p->'services', '[]'::jsonb)) x;
  foreach k in array sv loop
    if not svc_offered(c.shop_id, k) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
  end loop;
  select coalesce(array_agg(distinct x::int order by x::int), '{}') into dof from jsonb_array_elements_text(coalesce(p->'days_off', '[]'::jsonb)) x;
  if exists (select 1 from unnest(dof) d where d not between 0 and 6) then raise exception 'أيام الإجازة مش مظبوطة.' using errcode = 'P0001'; end if;
  if cardinality(dof) = 7 then raise exception 'مينفعش الأسبوع كله إجازة.' using errcode = 'P0001'; end if;
  yrs := nullif(p->>'experience_years', '')::int;
  if yrs is not null and yrs not between 0 and 60 then raise exception 'سنين الخبرة من 0 لـ 60.' using errcode = 'P0001'; end if;
  photo := nullif(trim(coalesce(p->>'photo_url', '')), '');
  if photo is not null and (photo !~ '^https://' or length(photo) > 500) then raise exception 'رابط الصورة مش مظبوط.' using errcode = 'P0001'; end if;
  insert into barber_profiles (chair_id, bio, photo_url, skills, experience_years, services, days_off, active, updated_at)
  values (p_chair, trim(coalesce(p->>'bio', '')), photo, sk, yrs, sv, dof, coalesce((p->>'active')::boolean, true), now())
  on conflict (chair_id) do update set bio = excluded.bio, photo_url = excluded.photo_url, skills = excluded.skills,
    experience_years = excluded.experience_years, services = excluded.services, days_off = excluded.days_off,
    active = excluded.active, updated_at = now();
  return barber_profile_get(p_chair);
end $$;

/** A barber's own chair in a shop (null for an owner with no chair). */
create or replace function staff_me(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := require_user();
begin
  perform require_staff(p_shop);
  return jsonb_build_object('in_since', (select in_at from attendance where shop_id = p_shop and profile_id = u and out_at is null),
                            'role', (select role from chairs where shop_id = p_shop and profile_id = u limit 1),
                            'chair_id', (select id from chairs where shop_id = p_shop and profile_id = u order by position limit 1));
end $$;

/** A booking by name must fit that barber: shown, working that day, and doing those services. */
create or replace function tickets_barber_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare bp barber_profiles; k text;
begin
  if new.preferred_chair_id is null or new.source <> 'app' then return new; end if;
  select * into bp from barber_profiles where chair_id = new.preferred_chair_id;
  if bp.chair_id is null then return new; end if;
  if not bp.active then raise exception 'الحلاق ده مش متاح للحجز دلوقتي.' using errcode = 'P0001'; end if;
  if cairo_dow(coalesce(new.scheduled_at, now())) = any (bp.days_off) then
    raise exception 'الحلاق ده إجازة اليوم ده. اختار يوم تاني أو حلاق تاني.' using errcode = 'P0001';
  end if;
  if cardinality(bp.services) > 0 then
    foreach k in array new.services loop
      if not (k = any (bp.services)) then raise exception 'الحلاق ده مش بيعمل الخدمة دي. اختار حلاق تاني.' using errcode = 'P0001'; end if;
    end loop;
  end if;
  return new;
end $$;
drop trigger if exists tickets_barber_guard on tickets;
create trigger tickets_barber_guard before insert on tickets for each row execute function tickets_barber_guard();

-- ============================================================ favorites
create table if not exists favorites (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references profiles (id) on delete cascade,
  shop_id uuid not null references shops (id) on delete cascade,
  chair_id uuid references chairs (id) on delete cascade,     -- null = the shop itself
  created_at timestamptz not null default now()
);
create unique index if not exists favorites_one on favorites (customer_id, shop_id, coalesce(chair_id, '00000000-0000-0000-0000-000000000000'::uuid));
alter table favorites enable row level security;   -- private: only through the functions below

/** Save or remove a shop (p_chair null) or one of its barbers. Returns whether it is saved now. */
create or replace function favorite_set(p_shop uuid, p_chair uuid default null, p_on boolean default true) returns boolean
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user();
begin
  if p_on then
    if not shop_visible(p_shop) then raise exception 'المحل ده مش موجود.' using errcode = 'P0001'; end if;
    if p_chair is not null and not exists (select 1 from chairs where id = p_chair and shop_id = p_shop) then
      raise exception 'الحلاق ده مش في المحل.' using errcode = 'P0001';
    end if;
    if (select count(*) from favorites where customer_id = u) >= 100 then raise exception 'المفضلة مليانة.' using errcode = 'P0001'; end if;
    insert into favorites (customer_id, shop_id, chair_id) values (u, p_shop, p_chair) on conflict do nothing;
  else
    delete from favorites where customer_id = u and shop_id = p_shop and chair_id is not distinct from p_chair;
  end if;
  return p_on;
end $$;

/** The signed-in customer's saved shops and barbers. */
create or replace function my_favorites() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
      'shop_id', s.id, 'slug', s.slug, 'shop', s.name, 'area', s.area, 'rating_avg', s.rating_avg, 'rating_count', s.rating_count,
      'is_open', s.is_open, 'photo', s.photos[1], 'chair_id', f.chair_id, 'barber', c.barber_name, 'barber_photo', bp.photo_url,
      'available', shop_visible(s.id) and (c.id is null or coalesce(bp.active, true)))
    order by f.created_at desc), '[]'::jsonb)
  from favorites f join shops s on s.id = f.shop_id
  left join chairs c on c.id = f.chair_id left join barber_profiles bp on bp.chair_id = c.id
  where f.customer_id = auth.uid()
$$;

/** Which of these are saved, for the heart buttons. */
create or replace function my_favorite_ids() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'shops', coalesce((select jsonb_agg(shop_id) from favorites where customer_id = auth.uid() and chair_id is null), '[]'::jsonb),
    'chairs', coalesce((select jsonb_agg(chair_id) from favorites where customer_id = auth.uid() and chair_id is not null), '[]'::jsonb))
$$;

do $$
declare f text;
begin
  foreach f in array array['tickets_barber_guard()', 'barber_json(chairs, barber_profiles)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;
