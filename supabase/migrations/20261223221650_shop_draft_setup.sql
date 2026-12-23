-- Booking Rules V4 6.1: the team can finish a waiting shop for its owner: e-mail, services with prices, hours, barbers, logo
-- and photos. It stays on the draft until the owner proves the phone and claims the shop; then it is saved through the same
-- owner functions the shop screen uses, so every rule and plan limit still applies.

alter table shop_drafts
  add column setup jsonb not null default '{}'::jsonb check (jsonb_typeof(setup) = 'object'),
  -- parts that could not be saved at the claim (a plan limit, for example); the owner still got the shop
  add column setup_skipped text[] not null default '{}';

-- a shop deleted for good must not be held back by the draft it came from
alter table shop_drafts drop constraint shop_drafts_claimed_shop_id_fkey,
  add constraint shop_drafts_claimed_shop_id_fkey foreign key (claimed_shop_id) references shops (id) on delete set null;

-- /api/shop-photo asks this, as the signed-in person, before it stores a photo for a draft.
create function admin_shop_draft_editable(p_draft uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select platform_can('shops.assist') and exists (select 1 from shop_drafts where id = p_draft and claimed_at is null and cancelled_at is null)
$$;

-- Saves the whole set at once; a missing part is an empty part.
create function admin_shop_draft_setup(p_draft uuid, p_setup jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare d shop_drafts; s jsonb := coalesce(p_setup, '{}'); part text; mail text; lim int; ours text;
begin
  if not platform_can('shops.assist', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select * into d from shop_drafts where id = p_draft and claimed_at is null and cancelled_at is null for update;
  if not found then raise exception 'المحل ده اتربط أو اتلغى بالفعل.' using errcode = 'P0001'; end if;
  if jsonb_typeof(s) <> 'object' or exists (select 1 from jsonb_object_keys(s) k where k not in ('email', 'services', 'hours', 'workers', 'logo', 'photos')) then
    raise exception 'البيانات مش مظبوطة.' using errcode = 'P0001';
  end if;
  foreach part in array array['services', 'hours', 'workers', 'photos'] loop
    if jsonb_typeof(coalesce(s -> part, '[]')) <> 'array' then raise exception 'البيانات مش مظبوطة.' using errcode = 'P0001'; end if;
  end loop;

  mail := lower(btrim(coalesce(s ->> 'email', '')));
  if mail <> '' then
    if length(mail) > 254 or mail !~ '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then raise exception 'اكتب إيميل صحيح.' using errcode = 'P0001'; end if;
    if exists (select 1 from recovery_emails r join profiles p on p.id = r.user_id
               where lower(r.email) = mail and phone_e164(p.phone) is distinct from d.owner_phone) then
      raise exception 'الإيميل ده مربوط بحساب تاني.' using errcode = 'P0001';
    end if;
  end if;

  if exists (select 1 from jsonb_array_elements(coalesce(s -> 'services', '[]')) x
             where not exists (select 1 from service_catalog c where c.key = x ->> 'key' and c.shop_id is null)
                or coalesce(x ->> 'price', '') !~ '^[0-9]{1,5}$' or (x ->> 'price')::int not between 1 and 10000)
     or (select count(*) <> count(distinct x ->> 'key') from jsonb_array_elements(coalesce(s -> 'services', '[]')) x) then
    raise exception 'السعر من 1 لـ 10000 جنيه.' using errcode = 'P0001';
  end if;

  if jsonb_array_length(coalesce(s -> 'hours', '[]')) not in (0, 7)
     or exists (select 1 from jsonb_array_elements(coalesce(s -> 'hours', '[]')) h
                where coalesce(h ->> 'dow', '') !~ '^[0-6]$' or jsonb_typeof(h -> 'closed') is distinct from 'boolean'
                   or coalesce(h ->> 'opens', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or coalesce(h ->> 'closes', '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
                   or (h ->> 'opens' = h ->> 'closes' and h -> 'closed' = 'false'))
     or (select count(*) <> count(distinct h ->> 'dow') from jsonb_array_elements(coalesce(s -> 'hours', '[]')) h) then
    raise exception 'مواعيد الأسبوع مش مظبوطة.' using errcode = 'P0001';
  end if;

  if exists (select 1 from jsonb_array_elements(coalesce(s -> 'workers', '[]')) w
             where jsonb_typeof(w) <> 'string' or length(btrim(w #>> '{}')) not between 2 and 60) then
    raise exception 'اسم كل عامل من 2 لـ 60 حرف.' using errcode = 'P0001';
  end if;
  -- the owner takes the first chair
  lim := least(coalesce((select max_chairs from plans where key = coalesce(d.plan, 'start')), 30), 30) - 1;
  if jsonb_array_length(coalesce(s -> 'workers', '[]')) > lim then
    raise exception 'الباقة دي آخرها % كرسي مع صاحب المحل.', lim + 1 using errcode = 'P0001', hint = 'plan_limit';
  end if;

  -- only photos uploaded for this very draft
  ours := '^https://[a-z0-9.-]+/storage/v1/object/public/shop-photos/' || d.id || '/[a-z0-9]+\.(jpg|png|webp)$';
  if jsonb_array_length(coalesce(s -> 'photos', '[]')) > 6 or (nullif(s ->> 'logo', '') is not null and s ->> 'logo' !~ ours)
     or exists (select 1 from jsonb_array_elements_text(coalesce(s -> 'photos', '[]')) u where u is null or u !~ ours) then
    raise exception 'الصورة مش مظبوطة.' using errcode = 'P0001';
  end if;

  update shop_drafts set setup = jsonb_strip_nulls(jsonb_build_object('email', nullif(mail, ''), 'logo', nullif(s ->> 'logo', ''),
      'services', coalesce((select jsonb_agg(jsonb_build_object('key', x ->> 'key', 'price', (x ->> 'price')::int)) from jsonb_array_elements(s -> 'services') x), '[]'),
      'hours', coalesce((select jsonb_agg(jsonb_build_object('dow', (h ->> 'dow')::int, 'opens', h ->> 'opens', 'closes', h ->> 'closes', 'closed', h -> 'closed')) from jsonb_array_elements(s -> 'hours') h), '[]'),
      'workers', coalesce((select jsonb_agg(btrim(w)) from jsonb_array_elements_text(s -> 'workers') w), '[]'),
      'photos', coalesce(s -> 'photos', '[]')))
    where id = d.id;
end $$;

-- Runs as the owner inside the claim. One part that fails is named and skipped: it must never keep the owner from the shop.
create function shop_draft_apply(p_shop uuid, p_setup jsonb) returns text[]
language plpgsql security definer set search_path = public as $$
declare skipped text[] := '{}'; x jsonb; w text;
begin
  begin
    for x in select value from jsonb_array_elements(coalesce(p_setup -> 'services', '[]')) loop
      perform shop_service_save(p_shop, x ->> 'key', (x ->> 'price')::int);
    end loop;
  exception when others then skipped := skipped || 'services'::text; end;
  begin
    if jsonb_array_length(coalesce(p_setup -> 'hours', '[]')) = 7 then perform shop_hours_set(p_shop, p_setup -> 'hours'); end if;
  exception when others then skipped := skipped || 'hours'::text; end;
  begin
    for w in select value from jsonb_array_elements_text(coalesce(p_setup -> 'workers', '[]')) loop perform shop_team_add(p_shop, w); end loop;
  exception when others then skipped := skipped || 'workers'::text; end;
  begin
    if p_setup ->> 'logo' is not null then perform shop_set_logo(p_shop, p_setup ->> 'logo'); end if;
    if jsonb_array_length(coalesce(p_setup -> 'photos', '[]')) > 0 then
      perform shop_set_photos(p_shop, array(select jsonb_array_elements_text(p_setup -> 'photos')));
    end if;
  exception when others then skipped := skipped || 'photos'::text; end;
  return skipped;
end $$;

-- live version from 20261215001651_admin_shop_drafts.sql, plus the prepared set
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
  update shop_drafts set claimed_at = now(), claimed_by = auth.uid(), claimed_shop_id = sid,
    setup_skipped = shop_draft_apply(sid, d.setup) where id = d.id;
  return sid;
end $$;

-- live version from 20261222141023_assisted_signup_handover.sql, plus the prepared set
create or replace function admin_shop_drafts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', d.id, 'owner_name', d.owner_name, 'owner_phone', d.owner_phone, 'shop_name', d.shop_name, 'area', d.area,
      'city', c.name, 'governorate', g.name, 'plan', d.plan, 'note', d.note, 'created_at', d.created_at, 'by', coalesce(p.full_name, ''),
      'consent_via', d.consent_via, 'invited_at', d.invited_at, 'invite_expires_at', d.invite_expires_at,
      'invite_opened_at', d.invite_opened_at, 'invite_count', d.invite_count, 'setup', d.setup, 'setup_skipped', to_jsonb(d.setup_skipped),
      'claimed_at', d.claimed_at, 'claimed_shop_id', d.claimed_shop_id, 'cancelled_at', d.cancelled_at,
      'state', case when d.claimed_at is not null then 'claimed' when d.declined_at is not null then 'declined'
                    when d.cancelled_at is not null then 'cancelled' else 'open' end)
    order by (d.claimed_at is null and d.cancelled_at is null) desc, d.created_at desc)
    from (select * from shop_drafts order by created_at desc limit 200) d
    left join profiles p on p.id = d.created_by
    left join eg_cities c on c.id = d.city_id
    left join eg_governorates g on g.code = c.governorate), '[]'::jsonb);
end $$;

-- live version from 20261215001651_admin_shop_drafts.sql, plus the e-mail to suggest to its owner
create or replace function my_shop_drafts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare ph text;
begin
  perform require_user();
  ph := my_verified_phone();
  if ph is null then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'shop_name', d.shop_name, 'area', d.area,
                                                       'owner_name', d.owner_name, 'plan', d.plan, 'created_at', d.created_at, 'email', d.setup ->> 'email')
                                    order by d.created_at)
                   from shop_drafts d where d.owner_phone = ph and d.claimed_at is null and d.cancelled_at is null), '[]'::jsonb);
end $$;

revoke all on function admin_shop_draft_editable(uuid), admin_shop_draft_setup(uuid, jsonb), shop_draft_apply(uuid, jsonb) from public, anon, authenticated;
grant execute on function admin_shop_draft_editable(uuid), admin_shop_draft_setup(uuid, jsonb) to authenticated;

-- the server looks up the draft of a deleted shop to remove the photos uploaded before the claim
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select (id, claimed_shop_id) on shop_drafts to service_role;
  end if;
end $$;
