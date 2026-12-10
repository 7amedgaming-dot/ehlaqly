-- Ehlaqly Location System 2.0 (owner's brief, 2026-12-10). Builds on #308 (shop_set_place, eg_governorates /
-- eg_cities) and #310 (owner notice, admin map, circle search). Nothing here moves a shop or guesses a point.
--
-- 1. More location statuses (the old values keep their meaning, so a running app never sees a value it doesn't know):
--      ok        = owner confirmed (shop_set_place inside the governorate)
--      verified  = confirmed by the احلقلي team
--      review    = pending review (the owner confirmed a pin outside the chosen governorate)
--      legacy    = unverified (saved before #304)
--      invalid   = the point can't be the shop (default point, outside Egypt, swapped, a branch on the main shop's pin…)
--      mismatch  = the address names another governorate than the pin
--      missing   = no point at all
--    invalid / mismatch / missing / review are hidden from nearby results and refuse new online bookings; the desk,
--    POS, accounts and the shop's own work go on.
-- 2. shop_location_log: every change of a shop's point or status, with who, why and when.
-- 3. location_issue(): one check for every shop (the dry run and the admin use it); admin_location_audit() applies it
--    only when the admin presses «طبّق» after seeing the dry run.
-- 4. register_shop(): the shop and its checked place in one step (no shop is made with an unchecked point).
-- 5. shops_search(): the customer search (radius 1/3/5/10/20 km, name/governorate/city/district/service, pages);
--    without a location it lists shops with no distance.
-- 6. OSM listings: sync columns, and suspicious duplicates of registered shops go to the admin (never merged alone).

-- 1. statuses --------------------------------------------------------------------------------------------------------
alter table shops drop constraint if exists shops_location_status_check;
alter table shops add constraint shops_location_status_check
  check (location_status in ('ok', 'verified', 'review', 'legacy', 'invalid', 'mismatch', 'missing'));
alter table shops drop constraint if exists shops_location_source_check;
alter table shops add constraint shops_location_source_check check (location_source in ('gps', 'map', 'admin'));
alter table shops add column if not exists location_note text check (length(location_note) <= 300);   -- why (issue code or the admin's reason)
alter table shops add column if not exists location_checked_at timestamptz;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    grant select (location_note) on public.shops to authenticated;   -- the owner sees why the place was refused
  end if;
end $$;

/** Shown to customers (nearby, areas) and open to new online bookings. */
create or replace function location_listed(p_status text) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(p_status, 'legacy') not in ('invalid', 'mismatch', 'missing', 'review')
$$;

-- 2. history -----------------------------------------------------------------------------------------------------------
create table if not exists shop_location_log (
  id bigint generated always as identity primary key,
  shop_id uuid not null references shops (id) on delete cascade,
  at timestamptz not null default now(),
  actor uuid,                                   -- auth.uid(); null = the system (migration, script)
  action text not null,                         -- create / owner / admin / audit / update
  from_status text, to_status text,
  from_lat double precision, from_lng double precision,
  to_lat double precision, to_lng double precision,
  note text
);
create index if not exists shop_location_log_shop on shop_location_log (shop_id, at desc);
alter table shop_location_log enable row level security;
revoke all on shop_location_log from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on shop_location_log from anon, authenticated; end if;
end $$;

create or replace function shops_location_log_trg() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.lat is not distinct from old.lat and new.lng is not distinct from old.lng
     and new.location_status is not distinct from old.location_status then
    return new;
  end if;
  insert into shop_location_log (shop_id, actor, action, from_status, to_status, from_lat, from_lng, to_lat, to_lng, note)
  values (new.id, auth.uid(), case when tg_op = 'INSERT' then 'create' else coalesce(nullif(current_setting('ehlaqly.loc_action', true), ''), 'update') end,
          case when tg_op = 'UPDATE' then old.location_status end, new.location_status,
          case when tg_op = 'UPDATE' then old.lat end, case when tg_op = 'UPDATE' then old.lng end, new.lat, new.lng, new.location_note);
  return new;
end $$;
drop trigger if exists shops_location_log on shops;
create trigger shops_location_log after insert or update of lat, lng, location_status on shops
  for each row execute function shops_location_log_trg();

-- a new branch opens on the main shop's pin (branch_create): it is hidden until the owner puts the branch's own place
create or replace function shops_branch_place_trg() returns trigger
language plpgsql security definer set search_path = public as $$
declare m shops;
begin
  if new.main_shop_id is not null and old.main_shop_id is null then
    select * into m from shops where id = new.main_shop_id;
    if m.lat is not null and new.lat is not null and abs(new.lat - m.lat) < 0.0002 and abs(new.lng - m.lng) < 0.0002 then
      new.location_status := 'missing';
      new.location_note := 'branch_copy';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists shops_branch_place on shops;
create trigger shops_branch_place before update of main_shop_id on shops for each row execute function shops_branch_place_trg();

-- 3. the check -----------------------------------------------------------------------------------------------------------
-- >>> location-check (scripts/location-dry-run.cjs runs this block as temporary functions before the migration is live)
/** Arabic text for matching: one spelling of alef / yeh / teh marbuta, no diacritics, words between single spaces. */
create or replace function ar_norm(p text) returns text
language sql immutable set search_path = public as $$
  select ' ' || trim(regexp_replace(regexp_replace(translate(lower(coalesce(p, '')), 'أإآٱىةـ', 'اااايه'),
    '[ً-ْ]', '', 'g'), '[\s[:punct:]،؛؟«»]+', ' ', 'g')) || ' '
$$;

/**
 * What is wrong with a shop's point, or null. Never guesses a better point.
 * missing · invalid_coords · outside_egypt · swapped · default (a map start point or a governorate / city centre)
 * · branch_copy (a branch on the main shop's pin) · gov_mismatch (outside the chosen governorate)
 * · text_mismatch (the address names a governorate or city the pin is not in).
 */
create or replace function location_issue(p_shop uuid) returns text
language plpgsql stable security definer set search_path = public as $$
declare s shops; m shops; cands text[]; said text[]; t text; slack double precision := 0.1;
begin
  select * into s from shops where id = p_shop;
  if s.id is null or s.everywhere then return null; end if;
  if s.lat is null or s.lng is null then return 'missing'; end if;
  if s.lat = 'NaN'::float8 or s.lng = 'NaN'::float8 or (abs(s.lat) < 0.01 and abs(s.lng) < 0.01) then return 'invalid_coords'; end if;
  if s.lat not between 21 and 32 or s.lng not between 24 and 37 then
    if s.lng between 21 and 32 and s.lat between 24 and 37 then return 'swapped'; end if;
    return 'outside_egypt';
  end if;
  if (abs(s.lat - 30.0444) < 0.002 and abs(s.lng - 31.2357) < 0.002)          -- downtown Cairo, the old map start
     or (abs(s.lat - 29.9602) < 0.0003 and abs(s.lng - 31.2569) < 0.0003)     -- the old app default (Maadi)
     or exists (select 1 from eg_governorates g where abs(s.lat - g.lat) < 0.0003 and abs(s.lng - g.lng) < 0.0003)
     or exists (select 1 from eg_cities c where abs(s.lat - c.lat) < 0.0002 and abs(s.lng - c.lng) < 0.0002) then
    return 'default';
  end if;
  if s.main_shop_id is not null then
    select * into m from shops where id = s.main_shop_id;
    if m.lat is not null and abs(s.lat - m.lat) < 0.0002 and abs(s.lng - m.lng) < 0.0002 then return 'branch_copy'; end if;
  end if;
  -- the governorates whose (generous) bounds hold the pin
  select coalesce(array_agg(g.code), '{}') into cands from eg_governorates g
  where s.lat between g.min_lat - slack and g.max_lat + slack and s.lng between g.min_lng - slack and g.max_lng + slack;
  if s.governorate is not null and not s.governorate = any(cands) then
    if exists (select 1 from eg_governorates g where g.code = s.governorate
               and s.lng between g.min_lat - slack and g.max_lat + slack and s.lat between g.min_lng - slack and g.max_lng + slack) then
      return 'swapped';
    end if;
    return 'gov_mismatch';
  end if;
  -- governorates the written address names (a governorate's name, or a city's name of 4 letters or more)
  t := ar_norm(s.area);
  select array_agg(distinct x.gov) into said from (
    select g.code as gov from eg_governorates g where position(ar_norm(g.name) in t) > 0
    union
    select c.governorate from eg_cities c where length(c.name) >= 4 and position(ar_norm(c.name) in t) > 0
  ) x;
  if said is not null and not (said && cands) then
    if exists (select 1 from eg_governorates g where g.code = any(said)
               and s.lng between g.min_lat - slack and g.max_lat + slack and s.lat between g.min_lng - slack and g.max_lng + slack) then
      return 'swapped';
    end if;
    return 'text_mismatch';
  end if;
  return null;
end $$;

/** The status an issue leads to (null = no issue). */
create or replace function location_status_for(p_issue text) returns text
language sql immutable set search_path = public as $$
  select case
    when p_issue is null then null
    when p_issue = 'missing' then 'missing'
    when p_issue in ('gov_mismatch', 'text_mismatch') then 'mismatch'
    else 'invalid' end
$$;
-- <<< location-check

/** Internal: tell the owner to update the place (at most once a day per shop). Returns true when sent. */
create or replace function location_ask_owner(p_shop uuid, p_text text default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare s shops;
begin
  select * into s from shops where id = p_shop and deleted_at is null;
  if s.id is null or s.owner_id is null then return false; end if;
  if s.location_asked_at > now() - interval '1 day' then return false; end if;
  perform notify_user(s.owner_id, s.id, 'warn', 'محتاجين نأكد موقع محلك 📍',
    coalesce(p_text, 'عشان الزباين اللي جنبك يلاقوك صح، حدّث عنوان محلك وحط الـ pin على باب المحل. افتح لوحة المحل ← «تحديث عنوان وموقع المحل».'));
  update shops set location_asked_at = now() where id = p_shop;
  return true;
end $$;

/**
 * Admin: run the check on every shop (or one). p_apply = false is the dry run: nothing changes, the list says what
 * would. p_apply = true sets the statuses (never the point), logs each change and tells each owner once.
 * An unverified (legacy) shop takes any issue; a confirmed one only a hard one (no point / impossible point);
 * a shop the team verified is never touched.
 */
create or replace function admin_location_audit(p_apply boolean default false, p_shop uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r record; issue text; st text; changes jsonb := '[]'; issues jsonb := '{}'; n int := 0; changed int := 0; told int := 0;
begin
  if not platform_can(case when p_apply then 'shops.edit' else 'shops.read' end) then
    raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed';
  end if;
  perform set_config('ehlaqly.loc_action', 'audit', true);
  for r in select s.id, s.name, s.location_status, s.main_shop_id is not null as branch from shops s
           where s.deleted_at is null and (p_shop is null or s.id = p_shop) order by s.created_at, s.id loop
    n := n + 1;
    issue := location_issue(r.id);
    if issue is not null then issues := jsonb_set(issues, array[issue], to_jsonb(coalesce((issues->>issue)::int, 0) + 1)); end if;
    st := location_status_for(issue);
    if st is not null and st <> r.location_status and r.location_status <> 'verified'
       and (r.location_status = 'legacy' or st in ('invalid', 'missing')) then
      changes := changes || jsonb_build_object('id', r.id, 'name', r.name, 'from', r.location_status, 'to', st, 'issue', issue, 'branch', r.branch);
      if p_apply then
        update shops set location_status = st, location_note = issue, location_checked_at = now() where id = r.id;
        changed := changed + 1;
        if location_ask_owner(r.id) then told := told + 1; end if;
      end if;
    elsif p_apply then
      update shops set location_checked_at = now() where id = r.id;
    end if;
  end loop;
  return jsonb_build_object('applied', p_apply, 'checked', n, 'issues', issues, 'changes', changes, 'changed', changed, 'owners_told', told);
end $$;

/** Admin: counts for «إدارة المواقع الجغرافية». */
create or replace function admin_location_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return jsonb_build_object(
    'shops', (select count(*) from shops where deleted_at is null),
    'branches', (select count(*) from shops where deleted_at is null and main_shop_id is not null),
    'by_status', coalesce((select jsonb_object_agg(location_status, n) from
       (select location_status, count(*) as n from shops where deleted_at is null group by 1) x), '{}'),
    'hidden', (select count(*) from shops where deleted_at is null and not location_listed(location_status)),
    'asked_today', (select count(*) from shops where deleted_at is null and location_asked_at > now() - interval '1 day'),
    'listings', (select count(*) from listings where removed_at is null and not hidden and claimed_shop_id is null),
    'listings_removed', (select count(*) from listings where removed_at is not null),
    'listings_synced_at', (select max(synced_at) from listings),
    'duplicates', (select count(*) from listing_matches where status = 'pending'));
end $$;

-- live version: 20261212000355_shop_place_review.sql. Adds the issue, the note, the check time and the hidden flag.
create or replace function admin_shop_locations() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', s.id, 'name', s.name, 'area', s.area, 'lat', s.lat, 'lng', s.lng, 'status', s.location_status,
      'source', s.location_source, 'accuracy', s.location_accuracy_m, 'updated_at', s.location_updated_at,
      'asked_at', s.location_asked_at, 'governorate', g.name, 'governorate_code', s.governorate, 'city', c.name,
      'branch', s.main_shop_id is not null, 'note', s.location_note, 'checked_at', s.location_checked_at,
      'issue', location_issue(s.id), 'hidden', not location_listed(s.location_status))
    order by case s.location_status when 'review' then 0 when 'mismatch' then 1 when 'invalid' then 2 when 'missing' then 3
                                    when 'legacy' then 4 else 5 end, s.name)
    from shops s left join eg_governorates g on g.code = s.governorate left join eg_cities c on c.id = s.city_id
    where s.deleted_at is null), '[]'::jsonb);
end $$;

/**
 * Admin: decide on one shop's place.
 *   confirm  → verified (the point must exist and be possible)
 *   reject   → invalid with the reason; the owner is told (once a day)
 *   edit     → the team puts the city and the pin (checked like the owner's) → verified
 *   unverify → back to unverified (legacy)
 */
create or replace function admin_location_set(p_shop uuid, p_action text, p_reason text default null, p_city int default null,
                                              p_lat double precision default null, p_lng double precision default null) returns text
language plpgsql security definer set search_path = public as $$
declare s shops; c eg_cities; issue text; why text := nullif(left(trim(coalesce(p_reason, '')), 300), '');
begin
  if not platform_can('shops.edit') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select * into s from shops where id = p_shop and deleted_at is null for update;
  if s.id is null then raise exception 'المحل مش موجود.' using errcode = 'P0001', hint = 'shop_not_found'; end if;
  perform set_config('ehlaqly.loc_action', 'admin', true);
  if p_action = 'confirm' then
    issue := location_issue(p_shop);
    if issue in ('missing', 'invalid_coords', 'outside_egypt', 'swapped', 'default', 'branch_copy') then
      raise exception 'مينفعش نأكد المكان ده (%). عدّل الـ pin الأول.', issue using errcode = 'P0001', hint = 'location_bad';
    end if;
    update shops set location_status = 'verified', location_note = coalesce(why, 'تأكيد فريق احلقلي'), location_checked_at = now() where id = p_shop;
    return 'verified';
  elsif p_action = 'reject' then
    if why is null or length(why) < 3 then raise exception 'اكتب سبب الرفض.' using errcode = 'P0001'; end if;
    update shops set location_status = 'invalid', location_note = why, location_checked_at = now() where id = p_shop;
    perform location_ask_owner(p_shop, 'مكان محلك محتاج يتظبط: ' || why || '. افتح لوحة المحل ← «تحديث عنوان وموقع المحل».');
    return 'invalid';
  elsif p_action = 'edit' then
    select * into c from eg_cities where id = p_city;
    if c.id is null then raise exception 'اختار المدينة.' using errcode = 'P0001'; end if;
    issue := place_issue(p_city, p_lat, p_lng);
    if issue in ('outside_egypt', 'default') then raise exception 'الـ pin ده مينفعش (%).', issue using errcode = 'P0001', hint = 'location_bad'; end if;
    update shops set governorate = c.governorate, city_id = c.id, lat = p_lat, lng = p_lng, location_source = 'admin',
      location_accuracy_m = null, location_updated_at = now(), location_status = 'verified',
      location_note = coalesce(why, 'تعديل فريق احلقلي'), location_checked_at = now()
    where id = p_shop;
    return 'verified';
  elsif p_action = 'unverify' then
    update shops set location_status = 'legacy', location_note = why, location_checked_at = now() where id = p_shop;
    return 'legacy';
  end if;
  raise exception 'إجراء مش معروف.' using errcode = 'P0001';
end $$;

/** Admin: ask many owners at once; a shop asked in the last day or already fine is skipped. Returns how many were told. */
create or replace function admin_location_notify(p_shops uuid[]) returns int
language plpgsql security definer set search_path = public as $$
declare id_ uuid; n int := 0;
begin
  if not platform_can('shops.edit') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if coalesce(array_length(p_shops, 1), 0) > 500 then raise exception 'أقصى 500 محل مرة واحدة.' using errcode = 'P0001'; end if;
  for id_ in select distinct x from unnest(p_shops) x loop
    if exists (select 1 from shops where id = id_ and location_status not in ('ok', 'verified')) and location_ask_owner(id_) then
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;

-- live version: 20261212000355_shop_place_review.sql; now the same notice text and the shared once-a-day rule.
create or replace function admin_ask_location_update(p_shop uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('shops.edit') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if not exists (select 1 from shops where id = p_shop and deleted_at is null) then
    raise exception 'المحل مش موجود.' using errcode = 'P0001', hint = 'shop_not_found';
  end if;
  if not location_ask_owner(p_shop) then raise exception 'اتبعتله طلب النهارده. استنى لبكرة.' using errcode = 'P0001'; end if;
end $$;

/** Admin: the place history (one shop, or the latest of all). Never a customer's place: customers' places aren't stored. */
create or replace function admin_location_log(p_shop uuid default null, p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'shop', l.shop_id, 'name', s.name, 'at', l.at, 'action', l.action,
      'actor', p.full_name, 'from', l.from_status, 'to', l.to_status, 'from_lat', l.from_lat, 'from_lng', l.from_lng,
      'to_lat', l.to_lat, 'to_lng', l.to_lng, 'note', l.note) order by l.at desc, l.id desc)
    from (select * from shop_location_log where p_shop is null or shop_id = p_shop order by at desc, id desc
          limit least(greatest(coalesce(p_limit, 100), 1), 500)) l
    join shops s on s.id = l.shop_id left join profiles p on p.id = l.actor), '[]'::jsonb);
end $$;

-- live version: 20261212000354_shop_place_city.sql. Same checks; the trigger now logs the change as the owner's.
create or replace function shop_set_place(p_shop uuid, p_city int, p_address text, p_lat double precision, p_lng double precision,
                                          p_source text, p_accuracy int default null, p_confirm_far boolean default false) returns text
language plpgsql security definer set search_path = public as $$
declare c eg_cities; g eg_governorates; issue text; st text := 'ok';
begin
  perform require_owner(p_shop);
  select * into c from eg_cities where id = p_city;
  if c.id is null then raise exception 'اختار المدينة.' using errcode = 'P0001'; end if;
  select * into g from eg_governorates where code = c.governorate;
  if length(trim(coalesce(p_address, ''))) < 3 then raise exception 'اكتب عنوان المحل بالتفصيل.' using errcode = 'P0001'; end if;
  if p_source not in ('gps', 'map') then raise exception 'حدد مكان المحل على الخريطة.' using errcode = 'P0001'; end if;
  issue := place_issue(p_city, p_lat, p_lng);
  if issue = 'outside_egypt' then raise exception 'مكان المحل لازم يكون جوه مصر.' using errcode = 'P0001'; end if;
  if issue = 'default' then
    raise exception 'حط الـ pin على مكان محلك بالظبط.' using errcode = 'P0001', hint = 'location_default';
  end if;
  if issue = 'far' then
    if not coalesce(p_confirm_far, false) then
      raise exception 'الموقع ده مش في محافظة %. اتأكد إن الـ pin على محلك.', g.name using errcode = 'P0001', hint = 'location_far';
    end if;
    st := 'review';
  end if;
  perform set_config('ehlaqly.loc_action', 'owner', true);
  update shops set governorate = g.code, city_id = c.id, area = left(trim(p_address), 200), lat = p_lat, lng = p_lng,
    location_status = st, location_source = p_source, location_accuracy_m = p_accuracy, location_updated_at = now(),
    location_note = case when st = 'review' then 'gov_mismatch' end, location_checked_at = now()
  where id = p_shop;
  return st;
end $$;

-- 4. one-step sign-up with the place -----------------------------------------------------------------------------------
/**
 * The barber opens the shop and its checked place in one transaction: the place is checked first (no start point,
 * inside Egypt, a pin outside the governorate only with the barber's OK → pending review), then the shop is made.
 * Returns { shop, status }.
 */
create or replace function register_shop(p_name text, p_phone text, p_shop_name text, p_city int, p_address text,
                                         p_lat double precision, p_lng double precision, p_source text,
                                         p_accuracy int default null, p_confirm_far boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare issue text; sid uuid; st text;
begin
  perform require_user();
  if not exists (select 1 from eg_cities where id = p_city) then raise exception 'اختار المحافظة والمدينة.' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_address, ''))) < 3 then raise exception 'اكتب عنوان المحل بالتفصيل.' using errcode = 'P0001'; end if;
  if coalesce(p_source, '') not in ('gps', 'map') then raise exception 'حط الـ pin على مكان محلك بالظبط.' using errcode = 'P0001'; end if;
  issue := place_issue(p_city, p_lat, p_lng);
  if issue = 'outside_egypt' then raise exception 'مكان المحل لازم يكون جوه مصر.' using errcode = 'P0001'; end if;
  if issue = 'default' then raise exception 'حط الـ pin على مكان محلك بالظبط.' using errcode = 'P0001', hint = 'location_default'; end if;
  if issue = 'far' and not coalesce(p_confirm_far, false) then
    raise exception 'الـ pin مش في المحافظة اللي اخترتها. اتأكد إنه على محلك.' using errcode = 'P0001', hint = 'location_far';
  end if;
  sid := register_owner(p_name, p_phone, p_shop_name, p_address, p_lat, p_lng);
  st := shop_set_place(sid, p_city, p_address, p_lat, p_lng, p_source, p_accuracy, p_confirm_far);
  return jsonb_build_object('shop', sid, 'status', st);
end $$;

-- hidden places refuse new online bookings. live version: 20261212000352_guest_code_and_merge.sql; only the first
-- check is new. This runs only inside book() (the customer's online booking), never for the desk or the POS.
create or replace function enforce_guest_booking_limits(p_shop uuid, p_phone text, p_at timestamptz) returns void
language plpgsql security definer set search_path = public as $$
declare ph text := booking_phone_key(p_phone); pending_limit int;
begin
  if not location_listed((select location_status from shops where id = p_shop)) then
    raise exception 'المحل ده بيأكد مكانه دلوقتي، فالحجز من احلقلي متوقف شوية. تقدر تكلم المحل أو تحجز من محل تاني.'
      using errcode = 'P0001', hint = 'location_unverified';
  end if;
  if not is_anonymous() then return; end if;
  if not flag_on('guest_booking_code_off')
     and not exists (select 1 from profiles where id = auth.uid() and phone_verified) then
    raise exception 'أكّد رقمك بكود على واتساب الأول.' using errcode = 'P0001', hint = 'phone_unverified';
  end if;
  perform pg_advisory_xact_lock(hashtext('ehlaqly:booking-phone'), hashtext(ph));
  if (select count(*) from tickets where source = 'app' and group_index = 1 and booking_phone_key(phone) = ph
      and requested_at >= now() - interval '1 day') >= 8
     or (select count(*) from tickets where shop_id = p_shop and source = 'app' and group_index = 1
      and booking_phone_key(phone) = ph and requested_at >= now() - interval '1 hour') >= 3 then
    raise exception 'عملت حجوزات كتير بالرقم ده. استنى شوية وجرّب تاني.' using errcode = 'P0001', hint = 'booking_rate';
  end if;
  if p_at is null then return; end if;
  select greatest(12, count(*)::int * 4) into pending_limit from chairs where shop_id = p_shop;
  if (select count(*) from tickets t join auth.users u on u.id = t.customer_id
      where t.shop_id = p_shop and t.source = 'app' and t.group_index = 1 and t.status in ('requested', 'booked')
        and t.scheduled_at is not null and t.requested_at >= now() - interval '1 hour'
        and coalesce((to_jsonb(u)->>'is_anonymous')::boolean, false)) >= pending_limit then
    raise exception 'المحل جاله مواعيد كتير دلوقتي. جرّب بعد شوية.' using errcode = 'P0001', hint = 'booking_rate';
  end if;
end $$;

-- 5. customer search -----------------------------------------------------------------------------------------------------
-- live version: 20261212000355_shop_place_review.sql. A hidden place (location_listed) is not a nearby shop.
create or replace function nearby_shops(p_lat double precision, p_lng double precision, p_radius_km double precision default 5)
returns table (id uuid, slug text, name text, area text, lat double precision, lng double precision, distance_km double precision,
               rating_avg numeric, rating_count int, is_open boolean, queue_len int, free_chairs int, chairs int,
               photo text, offer text, hours text, min_price int, google_place_id text, everywhere boolean, badge boolean,
               services text[], service_names text[], featured boolean, opens_at timestamptz)
language sql stable security definer set search_path = public as $$
  with box as (
    select least(greatest(p_radius_km, 0.5), 30) as r,
           least(greatest(p_radius_km, 0.5), 30) / 111.0 as dlat,
           least(greatest(p_radius_km, 0.5), 30) / (111.0 * greatest(cos(radians(p_lat)), 0.01)) as dlng
  ), near as (
    select s.*, 6371 * 2 * asin(sqrt(power(sin(radians(s.lat - p_lat) / 2), 2)
      + cos(radians(p_lat)) * cos(radians(s.lat)) * power(sin(radians(s.lng - p_lng) / 2), 2))) as km, box.r
    from shops s, box
    where s.is_verified and s.deleted_at is null and not s.admin_hidden and not s.admin_suspended
      and shop_listed(s.id) and sub_state(s.id) in ('trial', 'active', 'grace') and location_listed(s.location_status)
      and (s.everywhere or (s.lat between p_lat - box.dlat and p_lat + box.dlat
                            and s.lng between p_lng - box.dlng and p_lng + box.dlng))
  )
  select s.id, s.slug, s.name, s.area, s.lat, s.lng, round(s.km::numeric, 2)::double precision as distance_km,
    s.rating_avg, s.rating_count, s.is_open, s.queue_len, s.free_chairs,
    (select count(*)::int from chairs c where c.shop_id = s.id and c.status <> 'off'),
    s.photos[1], s.offer, s.hours,
    (select min(svc_price(sh, ss.key)) from shop_services ss, shops sh where sh.id = s.id and ss.shop_id = s.id),
    s.google_place_id, s.everywhere, s.badge,
    coalesce((select array_agg(c.key order by c.sort) from service_catalog c where svc_offered(s.id, c.key)), '{}'),
    coalesce((select array_agg(coalesce(ss.display_name, c.name) order by c.sort)
              from service_catalog c left join shop_services ss on ss.shop_id = s.id and ss.key = c.key
              where svc_offered(s.id, c.key)), '{}'),
    coalesce(s.featured_until > now() and (s.featured_from is null or s.featured_from <= now()), false),
    case when s.is_open then null else shop_next_open(s.id) end
  from near s
  where s.everywhere or s.km <= s.r
  order by s.everywhere desc, distance_km
  limit 100;
$$;

-- live version: 20261212000355_shop_place_review.sql. Hidden places don't make an area.
create or replace function areas_live() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('name', c.name, 'city', c.id, 'governorate', g.code, 'gov_name', g.name,
                                               'lat', x.lat, 'lng', x.lng, 'shops', x.shops)
                            order by g.sort, x.shops desc, c.sort), '[]'::jsonb)
  from (
    select a.city, avg(a.lat) as lat, avg(a.lng) as lng, count(*)::int as shops
    from (
      select coalesce(s.city_id, nearest_city(s.lat, s.lng)) as city, s.lat, s.lng
      from shops s
      where s.is_verified and s.deleted_at is null and not s.admin_hidden and not s.admin_suspended
        and shop_listed(s.id) and sub_state(s.id) in ('trial', 'active', 'grace') and location_listed(s.location_status)
        and not s.everywhere and s.lat is not null and s.lng is not null
    ) a
    where a.city is not null
    group by a.city
  ) x
  join eg_cities c on c.id = x.city
  join eg_governorates g on g.code = c.governorate
$$;

/**
 * The customer search. With a point: only shops inside the circle (radius snapped to 1, 3, 5, 10 or 20 km), nearest
 * first, each with its distance. Without a point: no distance at all, the governorate / city filter instead.
 * p_q matches the name, the address (district), the governorate, the city and the services. Pages of p_limit.
 * Returns { located, radius, total, shops: [...] }.
 */
create or replace function shops_search(p_lat double precision default null, p_lng double precision default null,
                                        p_radius_km double precision default 5, p_q text default null,
                                        p_governorate text default null, p_city int default null, p_service text default null,
                                        p_limit int default 20, p_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare located boolean := p_lat is not null and p_lng is not null; r double precision; dlat double precision; dlng double precision;
        q text := nullif(trim(ar_norm(p_q)), ''); lim int := least(greatest(coalesce(p_limit, 20), 1), 50);
        off int := least(greatest(coalesce(p_offset, 0), 0), 2000); total int; rows_ jsonb;
begin
  if located and (p_lat not between -90 and 90 or p_lng not between -180 and 180) then
    raise exception 'المكان مش مظبوط.' using errcode = 'P0001';
  end if;
  if located then
    select x into r from unnest(array[1, 3, 5, 10, 20]::float8[]) x order by abs(x - coalesce(p_radius_km, 5)), x limit 1;
    dlat := r / 111.0; dlng := r / (111.0 * greatest(cos(radians(p_lat)), 0.01));
  end if;
  with base as (
    select s.id, s.everywhere, s.rating_avg, s.rating_count, s.name, s.featured_until, s.featured_from, s.featured_order,
      case when located and not s.everywhere then 6371 * 2 * asin(sqrt(power(sin(radians(s.lat - p_lat) / 2), 2)
        + cos(radians(p_lat)) * cos(radians(s.lat)) * power(sin(radians(s.lng - p_lng) / 2), 2))) end as km,
      coalesce(s.city_id, nearest_city(s.lat, s.lng)) as city
    from shops s
    where s.is_verified and s.deleted_at is null and not s.admin_hidden and not s.admin_suspended
      and shop_listed(s.id) and sub_state(s.id) in ('trial', 'active', 'grace') and location_listed(s.location_status)
      and (not located or s.everywhere or (s.lat between p_lat - dlat and p_lat + dlat and s.lng between p_lng - dlng and p_lng + dlng))
      and (p_service is null or svc_offered(s.id, p_service))
  ), hit as (
    select b.*, c.governorate as gov, c.name as city_name, g.name as gov_name
    from base b left join eg_cities c on c.id = b.city left join eg_governorates g on g.code = c.governorate
    where (not located or b.everywhere or b.km <= r)
      and (p_governorate is null or c.governorate = p_governorate)
      and (p_city is null or b.city = p_city)
      and (q is null or position(q in ar_norm(concat_ws(' ', b.name, (select area from shops where id = b.id), g.name, c.name,
            (select string_agg(coalesce(ss.display_name, sc.name), ' ') from service_catalog sc
               left join shop_services ss on ss.shop_id = b.id and ss.key = sc.key where svc_offered(b.id, sc.key))))) > 0)
  )
  select count(*)::int, coalesce(jsonb_agg(card order by rn) filter (where rn > off and rn <= off + lim), '[]')
  into total, rows_
  from (
    select h.id, row_number() over (order by h.everywhere desc, case when located then h.km end,
                                    (h.featured_until > now() and (h.featured_from is null or h.featured_from <= now())) desc nulls last,
                                    h.rating_avg desc nulls last, h.name, h.id) as rn,
      (select to_jsonb(n) - 'distance_km' from nearby_shops_card(h.id) n)
        || jsonb_build_object('distance_km', case when located and not h.everywhere then round(h.km::numeric, 2) end,
                              'governorate', h.gov, 'gov_name', h.gov_name, 'city', h.city, 'city_name', h.city_name,
                              'featured_order', case when h.featured_until > now() then h.featured_order end) as card
    from hit h
  ) x;
  return jsonb_build_object('located', located, 'radius', r, 'total', total, 'offset', off, 'shops', rows_);
end $$;

/** Internal: one shop's card, the same fields as nearby_shops (distance left out). */
create or replace function nearby_shops_card(p_shop uuid)
returns table (id uuid, slug text, name text, area text, lat double precision, lng double precision,
               rating_avg numeric, rating_count int, is_open boolean, queue_len int, free_chairs int, chairs int,
               photo text, offer text, hours text, min_price int, google_place_id text, everywhere boolean, badge boolean,
               services text[], service_names text[], featured boolean, opens_at timestamptz)
language sql stable security definer set search_path = public as $$
  select s.id, s.slug, s.name, s.area, s.lat, s.lng, s.rating_avg, s.rating_count, s.is_open, s.queue_len, s.free_chairs,
    (select count(*)::int from chairs c where c.shop_id = s.id and c.status <> 'off'),
    s.photos[1], s.offer, s.hours,
    (select min(svc_price(sh, ss.key)) from shop_services ss, shops sh where sh.id = s.id and ss.shop_id = s.id),
    s.google_place_id, s.everywhere, s.badge,
    coalesce((select array_agg(c.key order by c.sort) from service_catalog c where svc_offered(s.id, c.key)), '{}'),
    coalesce((select array_agg(coalesce(ss.display_name, c.name) order by c.sort)
              from service_catalog c left join shop_services ss on ss.shop_id = s.id and ss.key = c.key
              where svc_offered(s.id, c.key)), '{}'),
    coalesce(s.featured_until > now() and (s.featured_from is null or s.featured_from <= now()), false),
    case when s.is_open then null else shop_next_open(s.id) end
  from shops s where s.id = p_shop
$$;

-- 6. OpenStreetMap places ------------------------------------------------------------------------------------------------
alter table listings add column if not exists kind text;                    -- the OSM tag: hairdresser / barber
alter table listings add column if not exists governorate text references eg_governorates (code);
alter table listings add column if not exists city_id int references eg_cities (id);
alter table listings add column if not exists synced_at timestamptz;        -- the extract date it was last seen in
alter table listings add column if not exists removed_at timestamptz;       -- gone from OSM since; kept, not shown

/** A map place that may be a registered shop: the admin decides, nothing is merged alone. */
create table if not exists listing_matches (
  id bigint generated always as identity primary key,
  listing_id uuid not null references listings (id) on delete cascade,
  shop_id uuid not null references shops (id) on delete cascade,
  distance_m int not null,
  same_name boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'same', 'different')),
  created_at timestamptz not null default now(),
  decided_at timestamptz, decided_by uuid,
  unique (listing_id, shop_id)
);
create index if not exists listing_matches_shop on listing_matches (shop_id);
alter table listing_matches enable row level security;
revoke all on listing_matches from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on listing_matches from anon, authenticated; end if;
end $$;

/**
 * Internal (the import calls it): a map place within 150 m of a registered shop, or with the same name within 1 km,
 * becomes a suspicious match for the admin. A place's name alone, far away, is never a match. Returns new matches.
 */
create or replace function listings_find_matches() returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  with cand as (
    select l.id as listing_id, s.id as shop_id,
      round(6371000 * 2 * asin(sqrt(power(sin(radians(l.lat - s.lat) / 2), 2)
        + cos(radians(l.lat)) * cos(radians(s.lat)) * power(sin(radians(l.lng - s.lng) / 2), 2))))::int as m,
      trim(ar_norm(l.name)) = trim(ar_norm(s.name)) as same_name
    from listings l join shops s on s.deleted_at is null and s.lat is not null
      and s.lat between l.lat - 0.01 and l.lat + 0.01 and s.lng between l.lng - 0.012 and l.lng + 0.012
    where l.removed_at is null and not l.hidden and l.claimed_shop_id is null
  )
  insert into listing_matches (listing_id, shop_id, distance_m, same_name)
  select listing_id, shop_id, m, same_name from cand where m <= 150 or (same_name and m <= 1000)
  on conflict (listing_id, shop_id) do nothing;
  get diagnostics n = row_count;
  return n;
end $$;

-- live version: 20261116000100_listings.sql. Leaves out places gone from OSM and places that may be a registered shop.
create or replace function nearby_listings(p_lat double precision, p_lng double precision, p_radius_km double precision default 5, p_limit int default 60)
returns table (id uuid, name text, lat double precision, lng double precision, phone text, whatsapp text, address text, hours text, distance_km double precision)
language sql stable security definer set search_path = public as $$
  with box as (
    select least(greatest(p_radius_km, 0.5), 30) as r,
           least(greatest(p_radius_km, 0.5), 30) / 111.0 as dlat,
           least(greatest(p_radius_km, 0.5), 30) / (111.0 * greatest(cos(radians(p_lat)), 0.1)) as dlng
  ), near as (
    select l.*, 6371 * 2 * asin(sqrt(power(sin(radians(l.lat - p_lat) / 2), 2)
             + cos(radians(p_lat)) * cos(radians(l.lat)) * power(sin(radians(l.lng - p_lng) / 2), 2))) as km, box.r
    from listings l, box
    where not l.hidden and l.claimed_shop_id is null and l.removed_at is null
      and not exists (select 1 from listing_matches m where m.listing_id = l.id and m.status in ('pending', 'same'))
      and l.lat between p_lat - box.dlat and p_lat + box.dlat
      and l.lng between p_lng - box.dlng and p_lng + box.dlng
  )
  select n.id, n.name, n.lat, n.lng, n.phone, n.whatsapp, n.address, n.hours, round(n.km::numeric, 2)::double precision
  from near n where n.km <= n.r
  order by n.km
  limit least(greatest(p_limit, 1), 200)
$$;

/** Admin: the suspicious duplicates waiting for a decision. */
create or replace function admin_listing_matches() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'distance_m', m.distance_m, 'same_name', m.same_name,
      'listing', jsonb_build_object('id', l.id, 'name', l.name, 'address', l.address, 'lat', l.lat, 'lng', l.lng, 'source_id', l.source_id),
      'shop', jsonb_build_object('id', s.id, 'name', s.name, 'area', s.area, 'lat', s.lat, 'lng', s.lng))
    order by m.same_name desc, m.distance_m)
    from listing_matches m join listings l on l.id = m.listing_id join shops s on s.id = m.shop_id
    where m.status = 'pending'), '[]'::jsonb);
end $$;

/** Admin: the same shop (the map place is hidden behind the registered shop) or two different shops. */
create or replace function admin_listing_match_decide(p_match bigint, p_same boolean) returns void
language plpgsql security definer set search_path = public as $$
declare m listing_matches;
begin
  if not platform_can('shops.edit') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select * into m from listing_matches where id = p_match for update;
  if m.id is null then raise exception 'مش موجود.' using errcode = 'P0001'; end if;
  update listing_matches set status = case when p_same then 'same' else 'different' end, decided_at = now(), decided_by = auth.uid()
  where id = p_match;
  if p_same then update listings set claimed_shop_id = m.shop_id, updated_at = now() where id = m.listing_id; end if;
end $$;

do $$ begin
  revoke all on function location_listed(text), shops_location_log_trg(), shops_branch_place_trg(), ar_norm(text),
    location_issue(uuid), location_status_for(text), location_ask_owner(uuid, text), nearby_shops_card(uuid),
    listings_find_matches() from public;
  revoke all on function admin_location_audit(boolean, uuid), admin_location_overview(), admin_location_set(uuid, text, text, int, double precision, double precision),
    admin_location_notify(uuid[]), admin_location_log(uuid, int), admin_listing_matches(), admin_listing_match_decide(bigint, boolean),
    register_shop(text, text, text, int, text, double precision, double precision, text, int, boolean),
    shops_search(double precision, double precision, double precision, text, text, int, text, int, int) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function location_listed(text), shops_location_log_trg(), shops_branch_place_trg(), ar_norm(text),
      location_issue(uuid), location_status_for(text), location_ask_owner(uuid, text), nearby_shops_card(uuid),
      listings_find_matches() from anon, authenticated;
    revoke all on function admin_location_audit(boolean, uuid), admin_location_overview(), admin_location_set(uuid, text, text, int, double precision, double precision),
      admin_location_notify(uuid[]), admin_location_log(uuid, int), admin_listing_matches(), admin_listing_match_decide(bigint, boolean),
      register_shop(text, text, text, int, text, double precision, double precision, text, int, boolean) from anon;
    grant execute on function admin_location_audit(boolean, uuid), admin_location_overview(), admin_location_set(uuid, text, text, int, double precision, double precision),
      admin_location_notify(uuid[]), admin_location_log(uuid, int), admin_listing_matches(), admin_listing_match_decide(bigint, boolean),
      register_shop(text, text, text, int, text, double precision, double precision, text, int, boolean) to authenticated;
    grant execute on function shops_search(double precision, double precision, double precision, text, text, int, text, int, int) to anon, authenticated;
  end if;
end $$;
