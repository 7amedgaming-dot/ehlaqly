-- A3.5: the admin adds a shop in the barber's name; the barber links it to his account after proving the phone.
-- Owner decision 2026-12-15: «باسم الحلاق عادي لحد ما يسجل بنفسه».
-- A draft is not a shop: customers never see it and it takes no bookings. When a signed-in account whose
-- VERIFIED phone (profiles.phone_verified, set only by the server after the WhatsApp code) equals the draft's
-- phone claims it, the real shop is made through register_owner as that account, the admin's chosen plan is
-- applied (logged like admin_shop_set_plan) and the draft is closed. No price is written here: plans stay in `plans`.

create table shop_drafts (
  id uuid primary key default gen_random_uuid(),
  created_by uuid not null references profiles (id),
  owner_name text not null check (length(btrim(owner_name)) between 2 and 80),
  owner_phone text not null check (owner_phone ~ '^\+[1-9][0-9]{7,14}$'),
  shop_name text not null check (length(btrim(shop_name)) between 2 and 80),
  city_id int not null references eg_cities (id),
  area text not null check (length(btrim(area)) between 3 and 200),
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  plan text references plans (key),
  note text not null default '' check (length(note) <= 300),
  created_at timestamptz not null default now(),
  claimed_shop_id uuid references shops (id),
  claimed_by uuid references profiles (id),
  claimed_at timestamptz,
  cancelled_at timestamptz,
  cancelled_by uuid references profiles (id)
);
-- One open draft per phone, so the barber never has to choose between two copies.
create unique index shop_drafts_open_phone on shop_drafts (owner_phone) where claimed_at is null and cancelled_at is null;
create index shop_drafts_city on shop_drafts (city_id);
create index shop_drafts_claimed_shop on shop_drafts (claimed_shop_id) where claimed_shop_id is not null;
alter table shop_drafts enable row level security;
revoke all on table shop_drafts from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table shop_drafts from anon, authenticated;
  end if;
end $$;
create trigger platform_audit after insert or update or delete on shop_drafts
  for each row execute function platform_audit_row('always', 'id');

-- Internal: one form for every phone, local 01… or E.164, as E.164.
create or replace function phone_e164(p text) returns text
language sql immutable set search_path = public as $$
  select case when ph is null then null
              when ph ~ '^01[0125][0-9]{8}$' then '+20' || substr(ph, 2)
              else ph end
  from (select clean_phone(p) as ph) x
$$;
revoke all on function phone_e164(text) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function phone_e164(text) from anon, authenticated;
  end if;
end $$;

create or replace function admin_shop_draft_create(p_owner_name text, p_owner_phone text, p_shop_name text, p_city int, p_area text,
                                                   p_lat double precision, p_lng double precision, p_plan text, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare ph text; did uuid; issue text;
begin
  if not platform_can('shops.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  ph := phone_e164(p_owner_phone);
  if ph is null then raise exception 'اكتب رقم موبايل الحلاق.' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p_owner_name, ''))) not between 2 and 80 then
    raise exception 'اكتب اسم الحلاق من ٢ لـ ٨٠ حرف.' using errcode = 'P0001';
  end if;
  if length(btrim(coalesce(p_shop_name, ''))) not between 2 and 80 then
    raise exception 'اكتب اسم المحل من ٢ لـ ٨٠ حرف.' using errcode = 'P0001';
  end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'حدد مكان المحل على الخريطة.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from eg_cities where id = p_city) then raise exception 'اختار المحافظة والمدينة.' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p_area, ''))) < 3 then raise exception 'اكتب عنوان المحل بالتفصيل.' using errcode = 'P0001'; end if;
  -- Same place checks as a barber opening his own shop (register_shop); a pin far from the city is allowed
  -- here (the admin checked it) and lands in location review on claim, like a confirmed far pin.
  issue := place_issue(p_city, p_lat, p_lng);
  if issue = 'outside_egypt' then raise exception 'مكان المحل لازم يكون جوه مصر.' using errcode = 'P0001'; end if;
  if issue = 'default' then raise exception 'حط الـ pin على مكان المحل بالظبط.' using errcode = 'P0001', hint = 'location_default'; end if;
  if p_plan is not null and not exists (select 1 from plans where key = p_plan and active) then
    raise exception 'الباقة دي مش موجودة.' using errcode = 'P0001';
  end if;
  if p_plan is not null and p_plan <> 'start' and not platform_can('plans.edit', true) then
    raise exception 'مش مسموح تختار باقة.' using errcode = 'P0001', hint = 'not_allowed';
  end if;
  if exists (select 1 from shop_drafts where owner_phone = ph and claimed_at is null and cancelled_at is null) then
    raise exception 'فيه محل مستني صاحبه على الرقم ده بالفعل.' using errcode = 'P0001';
  end if;
  insert into shop_drafts (created_by, owner_name, owner_phone, shop_name, city_id, area, lat, lng, plan, note)
  values (auth.uid(), btrim(p_owner_name), ph, btrim(p_shop_name), p_city, left(btrim(p_area), 200),
          p_lat, p_lng, p_plan, left(btrim(coalesce(p_note, '')), 300))
  returning id into did;
  return did;
end $$;

create or replace function admin_shop_drafts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', d.id, 'owner_name', d.owner_name, 'owner_phone', d.owner_phone, 'shop_name', d.shop_name, 'area', d.area,
      'city', c.name, 'governorate', g.name, 'plan', d.plan, 'note', d.note, 'created_at', d.created_at, 'by', coalesce(p.full_name, ''),
      'claimed_at', d.claimed_at, 'claimed_shop_id', d.claimed_shop_id, 'cancelled_at', d.cancelled_at,
      'state', case when d.claimed_at is not null then 'claimed' when d.cancelled_at is not null then 'cancelled' else 'open' end)
    order by (d.claimed_at is null and d.cancelled_at is null) desc, d.created_at desc)
    from (select * from shop_drafts order by created_at desc limit 200) d
    left join profiles p on p.id = d.created_by
    left join eg_cities c on c.id = d.city_id
    left join eg_governorates g on g.code = c.governorate), '[]'::jsonb);
end $$;

create or replace function admin_shop_draft_cancel(p_draft uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('shops.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  update shop_drafts set cancelled_at = now(), cancelled_by = auth.uid()
   where id = p_draft and claimed_at is null and cancelled_at is null;
  if not found then raise exception 'المحل ده اتربط أو اتلغى بالفعل.' using errcode = 'P0001'; end if;
end $$;

-- Internal: the caller's phone, only when the server has verified it.
create or replace function my_verified_phone() returns text
language sql stable security definer set search_path = public as $$
  select phone_e164(p.phone) from profiles p
   where p.id = auth.uid() and p.phone_verified and p.deleted_at is null and p.suspended_at is null
$$;
revoke all on function my_verified_phone() from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function my_verified_phone() from anon, authenticated;
  end if;
end $$;

-- The barber's side: open drafts waiting on his verified phone (none when the phone is not verified).
create or replace function my_shop_drafts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare ph text;
begin
  perform require_user();
  ph := my_verified_phone();
  if ph is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'shop_name', d.shop_name, 'area', d.area,
                                                       'owner_name', d.owner_name, 'plan', d.plan, 'created_at', d.created_at)
                                    order by d.created_at)
                   from shop_drafts d where d.owner_phone = ph and d.claimed_at is null and d.cancelled_at is null), '[]'::jsonb);
end $$;

create or replace function claim_shop_draft(p_draft uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare d shop_drafts; ph text; sid uuid; old_plan text; me text;
begin
  perform require_user();
  ph := my_verified_phone();
  if ph is null then
    raise exception 'أكد رقم موبايلك الأول.' using errcode = 'P0001', hint = 'phone_unverified';
  end if;
  select * into d from shop_drafts where id = p_draft for update;
  -- Same answer for «not yours» and «not there», so a stranger learns nothing about other numbers.
  if not found or d.owner_phone <> ph or d.cancelled_at is not null then
    raise exception 'مفيش محل مستنيك بالرقم ده.' using errcode = 'P0001';
  end if;
  if d.claimed_at is not null then
    if d.claimed_by = auth.uid() then return d.claimed_shop_id; end if;   -- a second tap returns the same shop
    raise exception 'مفيش محل مستنيك بالرقم ده.' using errcode = 'P0001';
  end if;
  -- Keep the barber's own name on his account; the admin's spelling is only a fallback.
  select nullif(btrim(full_name), '') into me from profiles where id = auth.uid();
  if length(coalesce(me, '')) < 2 or me = 'زبون' then me := d.owner_name; end if;
  sid := register_owner(me, d.owner_phone, d.shop_name, d.area, d.lat, d.lng);
  perform shop_set_place(sid, d.city_id, d.area, d.lat, d.lng, 'map', null, true);
  if d.plan is not null then
    select plan into old_plan from subscriptions where shop_id = sid for update;
    if old_plan is distinct from d.plan then
      update subscriptions set plan = d.plan, updated_at = now() where shop_id = sid;
      insert into shop_plan_admin_changes (shop_id, actor, kind, from_plan, to_plan, reason)
      values (sid, d.created_by, 'plan', old_plan, d.plan, 'محل أضافه فريق احلقلي');
    end if;
  end if;
  update shop_drafts set claimed_at = now(), claimed_by = auth.uid(), claimed_shop_id = sid where id = d.id;
  return sid;
end $$;

revoke all on function admin_shop_draft_create(text, text, text, int, text, double precision, double precision, text, text),
  admin_shop_drafts(), admin_shop_draft_cancel(uuid), my_shop_drafts(), claim_shop_draft(uuid) from public;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function admin_shop_draft_create(text, text, text, int, text, double precision, double precision, text, text),
      admin_shop_drafts(), admin_shop_draft_cancel(uuid), my_shop_drafts(), claim_shop_draft(uuid) from anon;
    grant execute on function admin_shop_draft_create(text, text, text, int, text, double precision, double precision, text, text),
      admin_shop_drafts(), admin_shop_draft_cancel(uuid), my_shop_drafts(), claim_shop_draft(uuid) to authenticated;
  end if;
end $$;
