-- احلقلي: «حلاق للبيت». The customer writes what they need (who, how many, services, day and time,
-- where). Shops that go to homes and are close enough send price offers. The customer picks one; a
-- chat opens between them inside the app. The full address and phone are shared only with the
-- chosen shop. Every table is read and written only through these functions (RLS on, no policies).

alter table shops add column if not exists home_service boolean not null default false;
alter table shops add column if not exists home_radius_km int not null default 10 check (home_radius_km between 1 and 50);

create table if not exists home_requests (
  id uuid primary key default gen_random_uuid(),
  customer_id uuid not null references profiles (id) on delete cascade,
  area text not null,
  address text not null default '',
  lat double precision not null,
  lng double precision not null,
  for_whom text not null check (for_whom in ('adult', 'child', 'both')),
  people int not null check (people between 1 and 10),
  services text[] not null,
  at timestamptz not null,
  notes text not null default '',
  status text not null default 'open' check (status in ('open', 'booked', 'done', 'cancelled')),
  chosen_offer uuid,
  created_at timestamptz not null default now()
);
create index if not exists home_requests_open on home_requests (status, at);

create table if not exists home_offers (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references home_requests (id) on delete cascade,
  shop_id uuid not null references shops (id) on delete cascade,
  price int not null check (price between 1 and 100000),
  note text not null default '',
  status text not null default 'sent' check (status in ('sent', 'accepted', 'declined', 'withdrawn')),
  created_at timestamptz not null default now(),
  unique (request_id, shop_id)
);

create table if not exists home_messages (
  id bigint generated always as identity primary key,
  request_id uuid not null references home_requests (id) on delete cascade,
  sender uuid not null references profiles (id) on delete cascade,
  body text not null check (length(body) between 1 and 1000),
  created_at timestamptz not null default now()
);
create index if not exists home_messages_req on home_messages (request_id, id);

alter table home_requests enable row level security;
alter table home_offers enable row level security;
alter table home_messages enable row level security;

create or replace function km_between(a_lat double precision, a_lng double precision, b_lat double precision, b_lng double precision)
returns double precision language sql immutable as $$
  select 6371 * 2 * asin(sqrt(power(sin(radians(b_lat - a_lat) / 2), 2)
    + cos(radians(a_lat)) * cos(radians(b_lat)) * power(sin(radians(b_lng - a_lng) / 2), 2)))
$$;

/** Shops that go to homes and can take this request (close enough, or shown everywhere). */
create or replace function home_shops_for(p_req uuid) returns setof shops
language sql stable security definer set search_path = public as $$
  select s.* from shops s, home_requests r
  where r.id = p_req and s.home_service and s.is_verified and shop_bookable(s.id)
    and (s.everywhere or km_between(r.lat, r.lng, s.lat, s.lng) <= s.home_radius_km)
$$;

-- internal: returns whole shop rows (invite codes etc.), so app users can't call it
revoke all on function home_shops_for(uuid) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then execute 'revoke all on function home_shops_for(uuid) from anon, authenticated'; end if;
end $$;

/** Owner: «بروح البيوت» on/off and how far. */
create or replace function shop_set_home(p_shop uuid, p_on boolean, p_radius int default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  update shops set home_service = coalesce(p_on, false), home_radius_km = coalesce(least(greatest(p_radius, 1), 50), home_radius_km)
  where id = p_shop;
end $$;

/** Customer: ask for a barber at home. Shops in range get a notification. */
create or replace function home_request_create(p_area text, p_address text, p_lat double precision, p_lng double precision,
  p_for text, p_people int, p_services text[], p_at timestamptz, p_notes text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); p profiles; rid uuid; s shops; k text;
begin
  select * into p from profiles where id = u;
  if p.id is null or coalesce(p.phone, '') = '' then raise exception 'اكتب اسمك ورقم موبايلك الأول.' using errcode = 'P0001'; end if;
  if (select count(*) from home_requests where customer_id = u and status = 'open') >= 3 then
    raise exception 'عندك 3 طلبات مفتوحة. اختار عرض أو الغي طلب الأول.' using errcode = 'P0001';
  end if;
  if p_for not in ('adult', 'child', 'both') then raise exception 'اختار الحلاقة لمين.' using errcode = 'P0001'; end if;
  if p_people is null or p_people not between 1 and 10 then raise exception 'عدد الأفراد من 1 لـ 10.' using errcode = 'P0001'; end if;
  if p_services is null or cardinality(p_services) = 0 then raise exception 'اختار خدمة واحدة على الأقل.' using errcode = 'P0001'; end if;
  foreach k in array p_services loop
    if not exists (select 1 from service_catalog where key = k) then raise exception 'الخدمة دي مش موجودة.' using errcode = 'P0001'; end if;
  end loop;
  if p_at is null or p_at < now() + interval '30 minutes' or p_at > now() + interval '30 days' then
    raise exception 'اختار ميعاد بعد نص ساعة على الأقل، وفي خلال شهر.' using errcode = 'P0001';
  end if;
  if p_lat not between 22 and 32 or p_lng not between 24.5 and 37 then raise exception 'المكان لازم يكون جوه مصر.' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_area, ''))) < 2 then raise exception 'اكتب المنطقة.' using errcode = 'P0001'; end if;
  insert into home_requests (customer_id, area, address, lat, lng, for_whom, people, services, at, notes)
  values (u, left(trim(p_area), 80), left(trim(coalesce(p_address, '')), 200), p_lat, p_lng, p_for, p_people,
          (select array_agg(distinct x) from unnest(p_services) x), p_at, left(trim(coalesce(p_notes, '')), 500))
  returning id into rid;
  for s in select * from home_shops_for(rid) loop
    perform notify_user(s.owner_id, s.id, 'bell', 'طلب حلاقة في البيت',
      format('في %s، %s. ابعت عرض سعرك من «طلبات البيت».', p_area, to_char(p_at at time zone 'Africa/Cairo', 'DD/MM HH12:MI')));
  end loop;
  return rid;
end $$;

/** Customer: their requests, newest first, each with the offers (shop, rating, price, note). */
create or replace function home_my_requests() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', r.id, 'area', r.area, 'address', r.address, 'for_whom', r.for_whom, 'people', r.people, 'services', to_jsonb(r.services),
    'at', r.at, 'notes', r.notes, 'status', r.status, 'chosen_offer', r.chosen_offer, 'created_at', r.created_at,
    'offers', coalesce((select jsonb_agg(jsonb_build_object('id', o.id, 'shop', s.name, 'slug', s.slug, 'price', o.price, 'note', o.note,
                        'status', o.status, 'rating_avg', s.rating_avg, 'rating_count', s.rating_count,
                        'km', round(km_between(r.lat, r.lng, s.lat, s.lng)::numeric, 1),
                        'phone', case when o.status = 'accepted' then (select phone from profiles where id = s.owner_id) end)
                        order by o.price)
                       from home_offers o join shops s on s.id = o.shop_id where o.request_id = r.id and o.status <> 'withdrawn'), '[]'::jsonb)
  ) order by r.created_at desc), '[]'::jsonb)
  from home_requests r where r.customer_id = auth.uid()
$$;

/** Barber: open requests their shop can take (area and distance only), plus their own offers and booked visits. */
create or replace function home_shop_requests(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((
    select jsonb_agg(x order by x->>'at') from (
      select jsonb_build_object('id', r.id, 'area', r.area, 'for_whom', r.for_whom, 'people', r.people, 'services', to_jsonb(r.services),
        'at', r.at, 'notes', r.notes, 'status', r.status,
        'km', round(km_between(r.lat, r.lng, s.lat, s.lng)::numeric, 1),
        'my_offer', (select jsonb_build_object('id', o.id, 'price', o.price, 'note', o.note, 'status', o.status)
                     from home_offers o where o.request_id = r.id and o.shop_id = p_shop),
        'offers_count', (select count(*) from home_offers o where o.request_id = r.id and o.status = 'sent'),
        -- shared only with the chosen shop
        'customer', case when o2.id is not null then (select full_name from profiles where id = r.customer_id) end,
        'phone', case when o2.id is not null then (select phone from profiles where id = r.customer_id) end,
        'address', case when o2.id is not null then r.address end,
        'lat', case when o2.id is not null then r.lat end, 'lng', case when o2.id is not null then r.lng end) as x
      from home_requests r
      join shops s on s.id = p_shop
      left join home_offers o2 on o2.request_id = r.id and o2.shop_id = p_shop and o2.status = 'accepted'
      where (r.status = 'open' and r.at > now() and exists (select 1 from home_shops_for(r.id) hs where hs.id = p_shop))
         or o2.id is not null
    ) q), '[]'::jsonb);
end $$;

/** Barber: send or change a price offer while the request is open. */
create or replace function home_offer(p_request uuid, p_shop uuid, p_price int, p_note text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare r home_requests; oid uuid;
begin
  perform require_staff(p_shop);
  select * into r from home_requests where id = p_request for update;
  if r.id is null or r.status <> 'open' or r.at <= now() then raise exception 'الطلب ده مبقاش متاح.' using errcode = 'P0001'; end if;
  if not exists (select 1 from home_shops_for(p_request) where id = p_shop) then
    raise exception 'محلك مش بيروح البيوت في المكان ده. فعّل «بروح البيوت» أو كبّر المسافة.' using errcode = 'P0001';
  end if;
  if p_price is null or p_price not between 1 and 100000 then raise exception 'اكتب سعر مظبوط.' using errcode = 'P0001'; end if;
  insert into home_offers (request_id, shop_id, price, note) values (p_request, p_shop, p_price, left(trim(coalesce(p_note, '')), 300))
  on conflict (request_id, shop_id) do update set price = excluded.price, note = excluded.note, status = 'sent', created_at = now()
  returning id into oid;
  perform notify_user(r.customer_id, p_shop, 'bell', 'عرض سعر جديد',
    format('%s بعتلك عرض: %s جنيه. شوف العروض واختار.', (select name from shops where id = p_shop), p_price));
  return oid;
end $$;

create or replace function home_withdraw(p_offer uuid) returns void
language plpgsql security definer set search_path = public as $$
declare o home_offers;
begin
  select * into o from home_offers where id = p_offer;
  if o.id is null then raise exception 'العرض ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_staff(o.shop_id);
  update home_offers set status = 'withdrawn' where id = p_offer and status = 'sent';
end $$;

/** Customer picks an offer: the visit is booked, the other offers are declined, the chat opens. */
create or replace function home_choose(p_offer uuid) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); o home_offers; r home_requests; s shops; full_msg text;
begin
  select * into o from home_offers where id = p_offer;
  if o.id is null or o.status <> 'sent' then raise exception 'العرض ده مبقاش متاح.' using errcode = 'P0001'; end if;
  select * into r from home_requests where id = o.request_id for update;
  if r.customer_id <> u then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if r.status <> 'open' then raise exception 'الطلب ده اتحجز أو اتلغى.' using errcode = 'P0001'; end if;
  s := lock_shop(o.shop_id);
  full_msg := take_tickets(o.shop_id, r.people);
  if full_msg is not null then raise exception 'الحلاق ده مش بياخد حجوزات جديدة دلوقتي. اختار عرض تاني.' using errcode = 'P0001'; end if;
  update home_offers set status = 'accepted' where id = o.id;
  update home_offers set status = 'declined' where request_id = r.id and id <> o.id and status = 'sent';
  update home_requests set status = 'booked', chosen_offer = o.id where id = r.id;
  perform notify_user(s.owner_id, s.id, 'ok', 'الزبون اختار عرضك',
    format('حلاقة في البيت %s بـ %s جنيه. العنوان ورقمه ظهروا، واتكلم معاه من الشات.', to_char(r.at at time zone 'Africa/Cairo', 'DD/MM HH12:MI'), o.price));
  perform notify_user(u, s.id, 'ok', 'اتحجز', format('%s جاي لك %s. اتكلم معاه من الشات.', s.name, to_char(r.at at time zone 'Africa/Cairo', 'DD/MM HH12:MI')));
end $$;

/** Customer cancels their request (open or booked); the chosen shop is told. */
create or replace function home_cancel(p_request uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r home_requests; sid uuid;
begin
  select * into r from home_requests where id = p_request and customer_id = require_user() for update;
  if r.id is null then raise exception 'الطلب ده مش موجود.' using errcode = 'P0001'; end if;
  if r.status not in ('open', 'booked') then return; end if;
  update home_requests set status = 'cancelled' where id = r.id;
  select shop_id into sid from home_offers where id = r.chosen_offer;
  if sid is not null then
    perform notify_user((select owner_id from shops where id = sid), sid, 'warn', 'الزبون لغى الحلاقة في البيت', 'الميعاد اتلغى.');
  end if;
end $$;

/** Chosen shop marks the home visit done. */
create or replace function home_done(p_request uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r home_requests; sid uuid;
begin
  select * into r from home_requests where id = p_request for update;
  select shop_id into sid from home_offers where id = r.chosen_offer;
  if sid is null then raise exception 'الطلب ده مش محجوز.' using errcode = 'P0001'; end if;
  perform require_staff(sid);
  update home_requests set status = 'done' where id = r.id and status = 'booked';
end $$;

/** Who may chat on a request: its customer, and the chosen shop's staff. */
create or replace function home_chat_allowed(p_request uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from home_requests r left join home_offers o on o.id = r.chosen_offer
    where r.id = p_request and r.status in ('booked', 'done')
      and (r.customer_id = auth.uid() or (o.shop_id is not null and is_shop_staff(o.shop_id))))
$$;

create or replace function home_messages_list(p_request uuid, p_after bigint default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not home_chat_allowed(p_request) then raise exception 'الشات بيتفتح بعد ما الزبون يختار العرض.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'mine', m.sender = auth.uid(), 'body', m.body, 'at', m.created_at) order by m.id)
                   from home_messages m where m.request_id = p_request and m.id > coalesce(p_after, 0)), '[]'::jsonb);
end $$;

create or replace function home_send(p_request uuid, p_body text) returns bigint
language plpgsql security definer set search_path = public as $$
declare mid bigint; r home_requests; sid uuid; me uuid := require_user();
begin
  if not home_chat_allowed(p_request) then raise exception 'الشات بيتفتح بعد ما الزبون يختار العرض.' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_body, ''))) = 0 then raise exception 'اكتب رسالة.' using errcode = 'P0001'; end if;
  insert into home_messages (request_id, sender, body) values (p_request, me, left(trim(p_body), 1000)) returning id into mid;
  select * into r from home_requests where id = p_request;
  select shop_id into sid from home_offers where id = r.chosen_offer;
  if me = r.customer_id then
    perform notify_user((select owner_id from shops where id = sid), sid, 'bell', 'رسالة من الزبون', left(trim(p_body), 120));
  else
    perform notify_user(r.customer_id, sid, 'bell', 'رسالة من الحلاق', left(trim(p_body), 120));
  end if;
  return mid;
end $$;

/** my_shops also says whether the shop goes to homes. */
create or replace function my_shops() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name, 'is_verified', s.is_verified,
                                               'is_open', s.is_open, 'owner', s.owner_id = auth.uid(), 'state', sub_state(s.id),
                                               'plan', su.plan, 'tier', pl.tier, 'mode', pl.mode, 'plan_name', pl.name,
                                               'limit', pl.monthly_tickets, 'auto_accept', s.auto_accept,
                                               'home_service', s.home_service, 'home_radius_km', s.home_radius_km,
                                               'used', coalesce((select tickets from shop_usage where shop_id = s.id and month = month_key(now())), 0))
                            order by s.created_at), '[]'::jsonb)
  from shops s
  left join subscriptions su on su.shop_id = s.id
  left join plans pl on pl.key = su.plan
  where s.owner_id = auth.uid() or exists (select 1 from chairs c where c.shop_id = s.id and c.profile_id = auth.uid())
$$;
