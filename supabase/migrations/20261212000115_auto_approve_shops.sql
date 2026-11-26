alter table shops add column approval_blocked boolean not null default false;
alter table shops add column approval_trial_started boolean not null default false;

create function shop_approval_issue(s shops) returns text
language sql stable security definer set search_path = public as $$
  select case
    when s.approval_blocked then 'held'
    when length(trim(s.name)) not between 2 and 80
      or s.name ~ '^[[:space:]0-9٠-٩۰-۹]+$' or s.name !~ '[[:alpha:]ء-ي]' then 'name'
    when s.lat is null or s.lng is null or s.lat not between 21 and 32 or s.lng not between 24 and 37 then 'location'
    when coalesce(s.contact_phone,
      (select p.phone from profiles p where p.id = s.owner_id and p.deleted_at is null), '')
      !~ '^(01[0125][0-9]{8}|\+[1-9][0-9]{7,14})$' then 'phone'
    else null end
$$;

create function check_shop_identity() returns trigger
language plpgsql security definer set search_path = public as $$
declare normalized text := lower(trim(regexp_replace(new.name, '\s+', ' ', 'g')));
begin
  if new.deleted_at is not null then return new; end if;
  if tg_op = 'UPDATE' then
    if old.is_verified then new.approval_trial_started := true; end if;
    if (new.name, new.lat, new.lng, new.contact_phone) is not distinct from
       (old.name, old.lat, old.lng, old.contact_phone) then return new; end if;
  end if;
  if tg_op = 'INSERT' or (new.name, new.lat, new.lng) is distinct from (old.name, old.lat, old.lng) then
    -- Serialize writes for the same owner so concurrent registrations cannot both pass.
    perform pg_advisory_xact_lock(hashtext('ehlaqly:shop-identity'), hashtext(new.owner_id::text));
    if exists (select 1 from shops s where s.owner_id = new.owner_id and s.id <> new.id and s.deleted_at is null
        and lower(trim(regexp_replace(s.name, '\s+', ' ', 'g'))) = normalized
        and abs(s.lat - new.lat) < 0.002 and abs(s.lng - new.lng) < 0.002
        and 12742000 * asin(sqrt(least(1, power(sin(radians(s.lat - new.lat) / 2), 2) +
          cos(radians(s.lat)) * cos(radians(new.lat)) * power(sin(radians(s.lng - new.lng) / 2), 2)))) <= 100) then
      raise exception 'عندك محل بنفس الاسم في المكان ده. عدّل المحل الأول من بيانات المحل.'
        using errcode = 'P0001', hint = 'duplicate_shop';
    end if;
  end if;
  new.is_verified := shop_approval_issue(new) is null;
  return new;
end $$;

create trigger shops_identity_check before insert or update of name, lat, lng, contact_phone on shops
  for each row execute function check_shop_identity();

create function begin_shop_approval_trial() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.is_verified and not new.approval_trial_started then
    update subscriptions set trial_ends_at = greatest(coalesce(trial_ends_at, now()), now() + interval '1 month'),
      updated_at = now() where shop_id = new.id and status = 'trial';
    update shops set approval_trial_started = true where id = new.id;
  end if;
  return null;
end $$;

-- The subscription is created by the existing shops_after_insert trigger first.
create trigger shops_approval_trial after insert or update of is_verified, name, lat, lng, contact_phone on shops
  for each row execute function begin_shop_approval_trial();

create function shop_approval_info(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s shops;
begin
  perform require_owner(p_shop);
  select * into s from shops where id = p_shop;
  return jsonb_build_object('issue', shop_approval_issue(s), 'lat', s.lat, 'lng', s.lng,
    'phone', coalesce(s.contact_phone, (select p.phone from profiles p where p.id = s.owner_id)));
end $$;

create function shop_set_contact_location(p_shop uuid, p_phone text, p_lat double precision, p_lng double precision) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  if coalesce(p_phone, '') !~ '^(01[0125][0-9]{8}|\+[1-9][0-9]{7,14})$' then
    raise exception 'اكتب رقم تواصل صحيح.' using errcode = 'P0001';
  end if;
  if p_lat is null or p_lng is null or p_lat not between 21 and 32 or p_lng not between 24 and 37 then
    raise exception 'مكان المحل لازم يكون جوه مصر.' using errcode = 'P0001';
  end if;
  update shops set contact_phone = p_phone, lat = p_lat, lng = p_lng where id = p_shop;
end $$;

revoke all on function shop_approval_issue(shops), check_shop_identity(), begin_shop_approval_trial(),
  shop_approval_info(uuid), shop_set_contact_location(uuid, text, double precision, double precision) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on function shop_approval_issue(shops), check_shop_identity(), begin_shop_approval_trial()
      from anon, authenticated;
    revoke all on function shop_approval_info(uuid), shop_set_contact_location(uuid, text, double precision, double precision)
      from anon;
    grant execute on function shop_approval_info(uuid), shop_set_contact_location(uuid, text, double precision, double precision) to authenticated;
  end if;
end $$;

create or replace function admin_set_verified(p_shop uuid, p_verified boolean) returns void
language plpgsql security definer set search_path = public as $$
declare was boolean;
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select is_verified into was from shops where id = p_shop for update;
  update shops set is_verified = p_verified, approval_blocked = not p_verified,
    approval_trial_started = approval_trial_started or p_verified or coalesce(was, false) where id = p_shop;
  if p_verified and not coalesce(was, false) then
    update subscriptions set trial_ends_at = greatest(coalesce(trial_ends_at, now()), now() + interval '1 month'), updated_at = now()
    where shop_id = p_shop and status = 'trial';
  end if;
end $$;
