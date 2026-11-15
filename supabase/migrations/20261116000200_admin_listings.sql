-- The احلقلي team adds barbers by hand (after the barber agreed), and handles «ده محلي» / removal requests.

alter table listings add column if not exists added_by uuid references profiles (id);
alter table listings add column if not exists consent_at timestamptz;   -- when the barber agreed to be listed

/** Admin: add a barber the team called and who agreed to be listed. Returns the new listing id. */
create or replace function admin_add_listing(p_name text, p_lat double precision, p_lng double precision, p_phone text,
                                             p_whatsapp text default null, p_address text default '', p_hours text default '',
                                             p_consent boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare id_ uuid;
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if not coalesce(p_consent, false) then raise exception 'لازم الحلاق يوافق إن محله يظهر على احلقلي.' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'اكتب اسم المحل.' using errcode = 'P0001'; end if;
  if p_lat not between 21 and 32 or p_lng not between 24 and 37 then raise exception 'المكان لازم يكون جوه مصر.' using errcode = 'P0001'; end if;
  if coalesce(p_phone, '') !~ '^(01[0125][0-9]{8}|0[2-9][0-9]{7,8})$' then raise exception 'رقم التليفون مش مظبوط.' using errcode = 'P0001'; end if;
  if p_whatsapp is not null and p_whatsapp <> '' and p_whatsapp !~ '^01[0125][0-9]{8}$' then raise exception 'رقم الواتساب لازم يكون موبايل.' using errcode = 'P0001'; end if;
  insert into listings (source, source_id, name, lat, lng, phone, whatsapp, address, hours, added_by, consent_at)
  values ('manual', 'manual/' || gen_random_uuid(), trim(p_name), p_lat, p_lng, p_phone, nullif(p_whatsapp, ''),
          left(coalesce(p_address, ''), 160), left(coalesce(p_hours, ''), 120), auth.uid(), now())
  returning id into id_;
  return id_;
end $$;

/** Admin: open «ده محلي» / removal requests, newest first, with the shop's name. */
create or replace function admin_listing_requests() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', r.id, 'listing_id', r.listing_id, 'listing', l.name, 'kind', r.kind, 'name', r.name,
                                        'phone', r.phone, 'note', r.note, 'created_at', r.created_at) order by r.created_at desc)
    from listing_requests r join listings l on l.id = r.listing_id
    where r.handled_at is null), '[]'::jsonb);
end $$;

/** Admin: totals for the panel. */
create or replace function admin_listing_stats() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'total', (select count(*) from listings where not hidden),
    'with_phone', (select count(*) from listings where not hidden and phone is not null),
    'manual', (select count(*) from listings where not hidden and source = 'manual'),
    'open_requests', (select count(*) from listing_requests where handled_at is null));
end $$;

/** Who is signed in, and are they an admin (read from the database, never from the browser). */
create or replace function whoami() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', auth.uid(), 'role', (select role from profiles where id = auth.uid()), 'is_admin', is_admin())
$$;
