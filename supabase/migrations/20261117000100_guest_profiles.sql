-- Guests book with their name and phone before SMS codes exist. An unverified number must not
-- block its real owner, so only verified numbers are unique.
alter table profiles drop constraint if exists profiles_phone_key;
create unique index if not exists profiles_phone_verified on profiles (phone) where phone_verified;
create index if not exists profiles_phone on profiles (phone);

create or replace function ensure_profile(p_name text, p_phone text) returns profiles
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); p profiles;
begin
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'اكتب اسمك.' using errcode = 'P0001'; end if;
  if coalesce(p_phone, '') <> '' and p_phone !~ '^01[0125][0-9]{8}$' then
    raise exception 'رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.' using errcode = 'P0001';
  end if;
  insert into profiles (id, full_name, phone) values (u, left(trim(p_name), 60), nullif(p_phone, ''))
  on conflict (id) do update set full_name = excluded.full_name, phone = coalesce(excluded.phone, profiles.phone)
  returning * into p;
  return p;
end $$;

/** Admin: shops waiting for verification, oldest first. */
create or replace function admin_pending_shops() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'area', s.area, 'lat', s.lat, 'lng', s.lng,
      'owner', p.full_name, 'phone', p.phone, 'chairs', (select count(*) from chairs c where c.shop_id = s.id),
      'created_at', s.created_at, 'google_place_id', s.google_place_id) order by s.created_at)
    from shops s join profiles p on p.id = s.owner_id
    where not s.is_verified), '[]'::jsonb);
end $$;

/** The signed-in owner's / worker's shops (for the barber screen). */
create or replace function my_shops() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name, 'is_verified', s.is_verified,
                                               'is_open', s.is_open, 'owner', s.owner_id = auth.uid(), 'state', sub_state(s.id))
                            order by s.created_at), '[]'::jsonb)
  from shops s
  where s.owner_id = auth.uid() or exists (select 1 from chairs c where c.shop_id = s.id and c.profile_id = auth.uid())
$$;
