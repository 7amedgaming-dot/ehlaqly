-- EHLAQLY 2.0, phase 0.5: the customer's real «حجوزاتي» and structured opening hours per shop.
--  * my_bookings(): every request of the signed-in customer, grouped, with a tab (upcoming / in progress /
--    completed / cancelled). Reads tickets only; booking rules are unchanged.
--  * shop_hours: open/close per weekday (closing after midnight allowed). The free-text shops.hours stays
--    for display. When a shop has no rows the old default (9:00–23:30) is kept, so nothing changes for it.

-- ============================================================ my bookings
create or replace function my_bookings() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(b order by (b->>'sort_at') desc), '[]'::jsonb) from (
    select jsonb_build_object(
      'request_id', t.group_id,
      'shop', s.name, 'slug', s.slug, 'area', s.area,
      'people', count(*),
      'status', (array_agg(t.status order by t.group_index))[1],
      'tab', case
        when bool_or(t.status in ('serving')) then 'in_progress'
        when bool_or(t.status in ('requested', 'booked', 'queued', 'called')) then 'upcoming'
        when bool_or(t.status in ('done', 'paid')) then 'completed'
        else 'cancelled' end,
      'numbers', coalesce(jsonb_agg(t.no order by t.group_index) filter (where t.no is not null and t.no > 0 and t.status in ('queued', 'called', 'serving', 'done', 'paid')), '[]'::jsonb),
      'services', jsonb_agg(to_jsonb(t.services) order by t.group_index),
      'styles', jsonb_agg(t.style order by t.group_index),
      'barber', (select ch.barber_name from chairs ch where ch.id = (array_agg(coalesce(t.chair_id, t.preferred_chair_id)))[1]),
      'price', sum(t.price),
      'scheduled_at', min(t.scheduled_at),
      'requested_at', min(coalesce(t.requested_at, t.created_at)),
      'finished_at', max(t.finished_at),
      'reject_reason', max(t.reject_reason),
      'sort_at', coalesce(min(t.scheduled_at), min(coalesce(t.requested_at, t.created_at)))
    ) as b
    from tickets t join shops s on s.id = t.shop_id
    where t.customer_id = auth.uid() and t.group_id is not null
    group by t.group_id, s.name, s.slug, s.area
    order by min(coalesce(t.requested_at, t.created_at)) desc
    limit 100) x
$$;

-- ============================================================ opening hours
create table if not exists shop_hours (
  shop_id uuid not null references shops (id) on delete cascade,
  dow smallint not null check (dow between 0 and 6),           -- 0 = Sunday (Postgres extract(dow))
  opens time not null default '10:00',
  closes time not null default '23:00',                         -- may be earlier than opens = closes after midnight
  closed boolean not null default false,
  primary key (shop_id, dow)
);
alter table shop_hours enable row level security;
drop policy if exists shop_hours_read on shop_hours;
create policy shop_hours_read on shop_hours for select using (true);

/** Is the shop open at this moment (Cairo time)? No hours set = the old default 9:00–24:00 every day. */
create or replace function shop_open_at(p_shop uuid, p_at timestamptz) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare local timestamp := p_at at time zone 'Africa/Cairo'; d smallint := extract(dow from local)::smallint;
        t time := local::time; prev smallint := ((extract(dow from local)::int + 6) % 7)::smallint; h shop_hours;
begin
  if not exists (select 1 from shop_hours where shop_id = p_shop) then return t >= '09:00'; end if;
  select * into h from shop_hours where shop_id = p_shop and dow = d;
  if found and not h.closed then
    if h.opens < h.closes and t >= h.opens and t < h.closes then return true; end if;
    if h.opens >= h.closes and t >= h.opens then return true; end if;     -- open past midnight: evening part
  end if;
  select * into h from shop_hours where shop_id = p_shop and dow = prev;   -- yesterday's hours spilling past midnight
  if found and not h.closed and h.opens >= h.closes and t < h.closes then return true; end if;
  return false;
end $$;

/** The week's hours for the shop page: [{dow, opens, closes, closed}] (empty = not set). */
create or replace function shop_hours_get(p_shop uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('dow', dow, 'opens', to_char(opens, 'HH24:MI'), 'closes', to_char(closes, 'HH24:MI'), 'closed', closed) order by dow), '[]'::jsonb)
  from shop_hours where shop_id = p_shop
$$;

/** Owner sets the whole week. p_hours = [{dow, opens: "10:00", closes: "02:00", closed: false}, …]. */
create or replace function shop_hours_set(p_shop uuid, p_hours jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare h jsonb;
begin
  perform require_owner(p_shop);
  if p_hours is null or jsonb_typeof(p_hours) <> 'array' or jsonb_array_length(p_hours) <> 7 then
    raise exception 'لازم مواعيد الأسبوع كله (7 أيام).' using errcode = 'P0001';
  end if;
  delete from shop_hours where shop_id = p_shop;
  for h in select * from jsonb_array_elements(p_hours) loop
    if (h->>'dow')::int not between 0 and 6 then raise exception 'يوم مش مظبوط.' using errcode = 'P0001'; end if;
    if coalesce((h->>'opens'), '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' or coalesce((h->>'closes'), '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
      raise exception 'الساعة مش مظبوطة.' using errcode = 'P0001';
    end if;
    if (h->>'opens') = (h->>'closes') and not coalesce((h->>'closed')::boolean, false) then
      raise exception 'ساعة الفتح زي ساعة القفل.' using errcode = 'P0001';
    end if;
    insert into shop_hours (shop_id, dow, opens, closes, closed)
    values (p_shop, (h->>'dow')::smallint, (h->>'opens')::time, (h->>'closes')::time, coalesce((h->>'closed')::boolean, false));
  end loop;
  if (select count(*) from shop_hours where shop_id = p_shop) <> 7 then raise exception 'كل يوم لازم يتكتب مرة واحدة.' using errcode = 'P0001'; end if;
end $$;

/** Free places per half-hour on one day (Cairo), only while the shop is open (default 9:00–23:30). */
create or replace function shop_slots(p_shop uuid, p_day date) returns jsonb
language sql stable security definer set search_path = public as $$
  with cap as (select greatest(count(*), 1)::int as n from chairs where shop_id = p_shop),
  slots as (
    select (p_day + make_interval(mins => m)) at time zone 'Africa/Cairo' as at
    from generate_series(0, 23 * 60 + 30, 30) m
  )
  select coalesce(jsonb_agg(jsonb_build_object('at', s.at, 'free', greatest(cap.n - slot_taken(p_shop, s.at), 0)) order by s.at), '[]'::jsonb)
  from slots s, cap
  where s.at >= now() + interval '30 minutes' and s.at <= now() + interval '14 days'
    and shop_open_at(p_shop, s.at)
$$;

/** An appointment must fall inside the shop's hours (the booking screen only offers those). */
create or replace function tickets_hours_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.scheduled_at is not null and new.status = 'requested' and not shop_open_at(new.shop_id, new.scheduled_at) then
    raise exception 'المحل مقفول في الميعاد ده. اختار ساعة تانية.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists tickets_hours_guard on tickets;
create trigger tickets_hours_guard before insert on tickets for each row execute function tickets_hours_guard();

do $$
declare f text;
begin
  foreach f in array array['tickets_hours_guard()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;
