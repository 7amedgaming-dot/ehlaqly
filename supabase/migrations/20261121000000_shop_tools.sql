-- Shop tools: walk-in receipts (فاتورة), the shop's report, editing the shop, customer reviews,
-- no-show history on requests, appointment reminders and real push notifications.

-- ============================================================ receipts (فواتير)
alter table shops add column if not exists next_receipt_no int not null default 1;
alter table tickets add column if not exists reminded_at timestamptz;

create table if not exists receipts (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  no int not null,
  ticket_id uuid references tickets (id) on delete set null,
  barber text not null default '' check (length(barber) <= 60),
  customer_name text not null default '' check (length(customer_name) <= 60),
  customer_phone text check (customer_phone is null or customer_phone ~ '^(01[0125][0-9]{8}|\+[1-9][0-9]{7,14})$'),
  -- where the customer came from: off the street, a regular, an احلقلي booking, a phone call, a home visit
  source text not null check (source in ('street', 'regular', 'app', 'phone', 'home')),
  items jsonb not null,                 -- [{key?, name, price}]
  discount int not null default 0 check (discount >= 0),
  total int not null check (total >= 0),
  pay_method text not null default 'cash' check (pay_method in ('cash', 'vodafone_cash', 'instapay', 'card')),
  note text not null default '' check (length(note) <= 200),
  created_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  unique (shop_id, no)
);
create index if not exists receipts_shop_day on receipts (shop_id, created_at desc);
create unique index if not exists receipts_ticket on receipts (ticket_id) where ticket_id is not null;
alter table receipts enable row level security;

/** What the desk needs to write a receipt: the shop's prices and its barbers (staff only). */
create or replace function shop_desk_info(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s shops;
begin
  perform require_staff(p_shop);
  select * into s from shops where id = p_shop;
  return jsonb_build_object(
    'name', s.name, 'area', s.area, 'hours', s.hours, 'offer', s.offer, 'photos', to_jsonb(s.photos),
    'services', coalesce((select jsonb_agg(jsonb_build_object('key', c.key, 'name', c.name, 'duration_min', c.duration_min,
                                                              'price', svc_price(s, c.key), 'offered', svc_offered(s.id, c.key)) order by c.sort)
                          from service_catalog c), '[]'::jsonb),
    'barbers', coalesce((select jsonb_agg(ch.barber_name order by ch.position) from chairs ch where ch.shop_id = p_shop), '[]'::jsonb));
end $$;

/**
 * A receipt for a customer the shop served. Name and phone are optional (a walk-in off the street).
 * Items are the shop's services (priced from the shop's list) and/or free lines with a price.
 * Receipts are the shop's own book-keeping: they don't count on the احلقلي plan.
 */
create or replace function shop_receipt_create(p_shop uuid, p_items jsonb, p_source text, p_name text default '',
                                               p_phone text default null, p_discount int default 0, p_pay text default 'cash',
                                               p_barber text default '', p_note text default '', p_ticket uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops; it jsonb; clean jsonb := '[]'::jsonb; nm text; pr int; sub int := 0; no_ int; ph text; r receipts;
begin
  perform require_staff(p_shop);
  select * into s from shops where id = p_shop for update;
  if p_source not in ('street', 'regular', 'app', 'phone', 'home') then raise exception 'اختار الزبون جه منين.' using errcode = 'P0001'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'اختار الشغل اللي اتعمل.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_items) > 20 then raise exception 'الفاتورة فيها حاجات كتير.' using errcode = 'P0001'; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    nm := nullif(trim(coalesce(it->>'name', '')), '');
    if it ? 'key' and (it->>'key') is not null then
      if not exists (select 1 from service_catalog where key = it->>'key') then raise exception 'خدمة مش معروفة.' using errcode = 'P0001'; end if;
      nm := coalesce(nm, (select name from service_catalog where key = it->>'key'));
      pr := coalesce((it->>'price')::int, svc_price(s, it->>'key'));
    else
      if nm is null then raise exception 'اكتب اسم الشغل.' using errcode = 'P0001'; end if;
      pr := (it->>'price')::int;
    end if;
    if pr is null or pr < 0 or pr > 100000 then raise exception 'السعر مش مظبوط.' using errcode = 'P0001'; end if;
    clean := clean || jsonb_build_array(jsonb_build_object('key', it->>'key', 'name', left(nm, 40), 'price', pr));
    sub := sub + pr;
  end loop;
  if coalesce(p_discount, 0) < 0 or coalesce(p_discount, 0) > sub then raise exception 'الخصم أكبر من الحساب.' using errcode = 'P0001'; end if;
  if coalesce(p_pay, 'cash') not in ('cash', 'vodafone_cash', 'instapay', 'card') then raise exception 'طريقة دفع مش مظبوطة.' using errcode = 'P0001'; end if;
  ph := nullif(regexp_replace(coalesce(p_phone, ''), '[^0-9+]', '', 'g'), '');
  if ph is not null and ph !~ '^(01[0125][0-9]{8}|\+[1-9][0-9]{7,14})$' then
    raise exception 'رقم الموبايل مش مظبوط (اكتبه 11 رقم أو سيبه فاضي).' using errcode = 'P0001';
  end if;
  if p_ticket is not null and not exists (select 1 from tickets where id = p_ticket and shop_id = p_shop) then
    raise exception 'الحجز ده مش في محلك.' using errcode = 'P0001';
  end if;
  if p_ticket is not null and exists (select 1 from receipts where ticket_id = p_ticket) then
    raise exception 'الحجز ده اتعمله فاتورة قبل كده.' using errcode = 'P0001';
  end if;
  update shops set next_receipt_no = next_receipt_no + 1 where id = p_shop returning next_receipt_no - 1 into no_;
  insert into receipts (shop_id, no, ticket_id, barber, customer_name, customer_phone, source, items, discount, total, pay_method, note, created_by)
  values (p_shop, no_, p_ticket, left(trim(coalesce(p_barber, '')), 60), left(trim(coalesce(p_name, '')), 60), ph, p_source, clean,
          coalesce(p_discount, 0), sub - coalesce(p_discount, 0), coalesce(p_pay, 'cash'), left(trim(coalesce(p_note, '')), 200), auth.uid())
  returning * into r;
  return to_jsonb(r) || jsonb_build_object('shop_name', s.name, 'shop_area', s.area);
end $$;

/** The shop's receipts for one Cairo day (default today), newest first (staff only). */
create or replace function shop_receipts(p_shop uuid, p_day date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d date := coalesce(p_day, (now() at time zone 'Africa/Cairo')::date);
begin
  perform require_staff(p_shop);
  return coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from receipts r
                   where r.shop_id = p_shop and (r.created_at at time zone 'Africa/Cairo')::date = d), '[]'::jsonb);
end $$;

/** Owner can delete a receipt written by mistake, the same day only. */
create or replace function shop_receipt_delete(p_receipt uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r receipts;
begin
  select * into r from receipts where id = p_receipt;
  if r.id is null then raise exception 'الفاتورة دي مش موجودة.' using errcode = 'P0001'; end if;
  perform require_owner(r.shop_id);
  if (r.created_at at time zone 'Africa/Cairo')::date <> (now() at time zone 'Africa/Cairo')::date then
    raise exception 'تقدر تمسح فاتورة النهارده بس.' using errcode = 'P0001';
  end if;
  delete from receipts where id = p_receipt;
end $$;

/**
 * The shop's report between two Cairo days: customers, income, by source, by day, top work and no-shows.
 * Income = receipts + finished احلقلي bookings that have no receipt (so nothing is counted twice).
 */
create or replace function shop_report(p_shop uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare res jsonb;
begin
  perform require_staff(p_shop);
  if p_to < p_from or p_to - p_from > 366 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  with sales as (
    select (r.created_at at time zone 'Africa/Cairo')::date as day, r.source, r.total as amount, r.items
    from receipts r
    where r.shop_id = p_shop and (r.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
    union all
    select (t.finished_at at time zone 'Africa/Cairo')::date, case when t.source = 'app' then 'app' else 'street' end,
           coalesce(t.paid_total, t.price),
           (select coalesce(jsonb_agg(jsonb_build_object('key', k, 'name', c.name)), '[]'::jsonb)
              from unnest(t.services) k join service_catalog c on c.key = k)
    from tickets t
    where t.shop_id = p_shop and t.status in ('done', 'paid') and t.finished_at is not null
      and (t.finished_at at time zone 'Africa/Cairo')::date between p_from and p_to
      and not exists (select 1 from receipts r where r.ticket_id = t.id)
  )
  select jsonb_build_object(
    'customers', (select count(*) from sales),
    'income', (select coalesce(sum(amount), 0) from sales),
    'no_shows', (select count(*) from tickets t where t.shop_id = p_shop and t.status = 'no_show'
                   and (coalesce(t.called_at, t.created_at) at time zone 'Africa/Cairo')::date between p_from and p_to),
    'app_bookings', (select count(*) from tickets t where t.shop_id = p_shop and t.source = 'app'
                       and t.status in ('booked', 'queued', 'called', 'serving', 'done', 'paid', 'no_show')
                       and (t.created_at at time zone 'Africa/Cairo')::date between p_from and p_to),
    'by_source', coalesce((select jsonb_object_agg(source, jsonb_build_object('n', n, 'amount', a))
                           from (select source, count(*) n, sum(amount) a from sales group by source) x), '{}'::jsonb),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'n', n, 'amount', a) order by day)
                        from (select day, count(*) n, sum(amount) a from sales group by day) x), '[]'::jsonb),
    'top', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'n', n) order by n desc)
                     from (select i->>'name' as name, count(*) n from sales, jsonb_array_elements(items) i
                           group by i->>'name' order by count(*) desc limit 5) x), '[]'::jsonb)
  ) into res;
  return res;
end $$;

-- ============================================================ editing the shop
/** Owner edits the shop's name, address, hours, offer and prices (price 0 = not offered). */
create or replace function shop_edit(p_shop uuid, p_name text default null, p_area text default null, p_hours text default null,
                                     p_offer text default null, p_prices jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
declare k text; v int;
begin
  perform require_owner(p_shop);
  if p_name is not null and length(trim(p_name)) not between 2 and 80 then raise exception 'اسم المحل من 2 لـ 80 حرف.' using errcode = 'P0001'; end if;
  update shops set
    name = coalesce(nullif(trim(p_name), ''), name),
    area = coalesce(left(trim(p_area), 120), area),
    hours = coalesce(left(trim(p_hours), 80), hours),
    offer = case when p_offer is null then offer else nullif(left(trim(p_offer), 120), '') end
  where id = p_shop;
  if p_prices is not null then
    for k, v in select key, nullif(value #>> '{}', '')::int from jsonb_each(p_prices) loop
      if not exists (select 1 from service_catalog where key = k) then continue; end if;
      if v is null or v <= 0 then delete from shop_services where shop_id = p_shop and key = k;
      elsif v > 100000 then raise exception 'السعر كبير أوي.' using errcode = 'P0001';
      else insert into shop_services (shop_id, key, price) values (p_shop, k, v) on conflict (shop_id, key) do update set price = v;
      end if;
    end loop;
    if not exists (select 1 from shop_services where shop_id = p_shop) then
      raise exception 'لازم خدمة واحدة على الأقل بسعر.' using errcode = 'P0001';
    end if;
  end if;
end $$;

/** Owner sets the shop's photos (up to 6 links from احلقلي's photo storage). */
create or replace function shop_set_photos(p_shop uuid, p_photos text[]) returns void
language plpgsql security definer set search_path = public as $$
declare u text;
begin
  perform require_owner(p_shop);
  foreach u in array coalesce(p_photos, '{}') loop
    if u !~ '^https://[a-z0-9.-]+/storage/v1/object/public/shop-photos/' then raise exception 'الصورة مش مظبوطة.' using errcode = 'P0001'; end if;
  end loop;
  update shops set photos = coalesce(p_photos[1:6], '{}') where id = p_shop;
end $$;

-- ============================================================ reviews
/** The customer rates a finished visit once (1–5 stars + optional comment). */
create or replace function rate_visit(p_ticket uuid, p_stars int, p_comment text default '', p_tags text[] default '{}')
returns void language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); t tickets;
begin
  select * into t from tickets where id = p_ticket;
  if t.id is null or t.customer_id is distinct from u then raise exception 'الحجز ده مش بتاعك.' using errcode = 'P0001'; end if;
  if t.status not in ('done', 'paid') then raise exception 'تقدر تقيّم بعد ما تخلص الحلاقة.' using errcode = 'P0001'; end if;
  if p_stars is null or p_stars not between 1 and 5 then raise exception 'اختار من 1 لـ 5 نجوم.' using errcode = 'P0001'; end if;
  if exists (select 1 from reviews where ticket_id = p_ticket) then raise exception 'إنت قيّمت الزيارة دي قبل كده.' using errcode = 'P0001'; end if;
  insert into reviews (ticket_id, shop_id, chair_id, customer_id, stars, tags, comment)
  values (t.id, t.shop_id, t.chair_id, u, p_stars, coalesce(p_tags[1:5], '{}'), left(trim(coalesce(p_comment, '')), 500));
  update shops set rating_avg = round(((rating_avg * rating_count) + p_stars) / (rating_count + 1), 2), rating_count = rating_count + 1
    where id = t.shop_id;
end $$;

/** A shop's latest reviews for its public page (first name only). */
create or replace function shop_reviews(p_shop uuid, p_limit int default 20) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x order by x->>'at' desc), '[]'::jsonb) from (
    select jsonb_build_object('stars', r.stars, 'comment', r.comment, 'tags', to_jsonb(r.tags), 'at', r.created_at,
                              'name', coalesce(nullif(split_part(trim(p.full_name), ' ', 1), ''), 'زبون')) as x
    from reviews r left join profiles p on p.id = r.customer_id
    where r.shop_id = p_shop
    order by r.created_at desc
    limit least(greatest(coalesce(p_limit, 20), 1), 50)) y
$$;

/** The customer's latest finished visit (last 7 days) that isn't rated yet. */
create or replace function my_unrated() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('ticket_id', t.id, 'shop', s.name, 'slug', s.slug, 'at', t.finished_at)
  from tickets t join shops s on s.id = t.shop_id
  where t.customer_id = auth.uid() and t.status in ('done', 'paid') and t.finished_at > now() - interval '7 days'
    and not exists (select 1 from reviews r where r.ticket_id = t.id)
    and not exists (select 1 from reviews r where r.customer_id = t.customer_id and r.shop_id = t.shop_id and r.created_at > t.finished_at)
  order by t.finished_at desc limit 1
$$;

-- ============================================================ requests show the customer's history
create or replace function shop_requests(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((
    select jsonb_agg(r order by r->>'requested_at') from (
      select jsonb_build_object('request_id', t.group_id, 'name', min(p.full_name), 'phone', min(p.phone), 'people', count(*),
                                'requested_at', min(t.requested_at), 'scheduled_at', min(t.scheduled_at),
                                'price', sum(t.price), 'duration_min', sum(t.duration_min),
                                'no_shows', coalesce(max(p.no_shows), 0),
                                'visits', (select count(*) from tickets t2 where t2.shop_id = p_shop
                                             and t2.customer_id = (array_agg(t.customer_id))[1] and t2.status in ('done', 'paid')),
                                'members', jsonb_agg(jsonb_build_object('services', to_jsonb(t.services), 'price', t.price) order by t.group_index)) as r
      from tickets t left join profiles p on p.id = t.customer_id
      where t.shop_id = p_shop and t.status = 'requested'
      group by t.group_id) x), '[]'::jsonb);
end $$;

-- ============================================================ push notifications
-- A browser/phone that agreed to notifications. The server sends the notifications outbox to these.
create table if not exists push_subs (
  endpoint text primary key check (endpoint ~ '^https://' and length(endpoint) <= 800),
  user_id uuid not null references profiles (id) on delete cascade,
  p256dh text not null check (length(p256dh) <= 200),
  auth text not null check (length(auth) <= 100),
  created_at timestamptz not null default now()
);
create index if not exists push_subs_user on push_subs (user_id);
alter table push_subs enable row level security;

create or replace function push_subscribe(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user();
begin
  if not exists (select 1 from profiles where id = u) then raise exception 'كمّل بيانات حسابك الأول.' using errcode = 'P0001'; end if;
  insert into push_subs (endpoint, user_id, p256dh, auth) values (p_endpoint, u, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = u, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
  -- keep the newest 5 devices per person
  delete from push_subs where user_id = u and endpoint not in (select endpoint from push_subs where user_id = u order by created_at desc limit 5);
end $$;

create or replace function push_unsubscribe(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from push_subs where endpoint = p_endpoint and user_id = auth.uid();
$$;

-- ============================================================ appointment reminders
/** About an hour before a confirmed appointment, remind the customer (once). */
create or replace function reminders_tick() returns int
language plpgsql security definer set search_path = public as $$
declare t record; n int := 0;
begin
  for t in
    update tickets set reminded_at = now()
    where status = 'booked' and reminded_at is null and scheduled_at between now() + interval '15 minutes' and now() + interval '65 minutes'
    returning id, customer_id, shop_id, scheduled_at
  loop
    perform notify_user(t.customer_id, t.shop_id, 'bell', 'ميعادك قرّب',
      format('ميعادك في %s الساعة %s. اتحرك في وقتك.', (select name from shops where id = t.shop_id),
             to_char(t.scheduled_at at time zone 'Africa/Cairo', 'HH12:MI')));
    n := n + 1;
  end loop;
  return n;
end $$;

do $$
declare f text;
begin
  foreach f in array array['reminders_tick()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$
      select cron.schedule('ehlaqly-reminders', '* * * * *', 'select public.reminders_tick()')
      where not exists (select 1 from cron.job where jobname = 'ehlaqly-reminders')
    $q$;
  end if;
end $$;

-- ============================================================ photo storage (Supabase only)
-- Public bucket; uploads go through the server (/api/shop-photo), which checks the owner.
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'storage')
     and exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    execute $q$
      insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
      values ('shop-photos', 'shop-photos', true, 2097152, array['image/jpeg', 'image/webp', 'image/png'])
      on conflict (id) do nothing
    $q$;
  end if;
end $$;

-- ============================================================ send push every minute (Supabase only)
-- The database calls the site's /api/push/flush, which delivers waiting notifications to phones.
do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron')
     and exists (select 1 from pg_available_extensions where name = 'pg_net') then
    begin
      create extension if not exists pg_net;
      execute $q$
        select cron.schedule('ehlaqly-push', '* * * * *',
          $c$select net.http_post(url := 'https://ehlaqly.vercel.app/api/push/flush', body := '{}'::jsonb)$c$)
        where not exists (select 1 from cron.job where jobname = 'ehlaqly-push')
      $q$;
    exception when others then raise notice 'push schedule not set: %', sqlerrm;
    end;
  end if;
end $$;
