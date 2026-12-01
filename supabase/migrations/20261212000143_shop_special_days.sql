-- shop special days (R9.14): holidays (closed all day) and days with other hours, on top of the weekly hours
-- (shop_hours) and daily breaks (shop_breaks). Dates are Cairo local. shop_open_at() reads them, so the
-- booking screen (shop_slots) and the appointment guard follow; a «now» request on a closed day is refused.

create table if not exists shop_special_days (
  shop_id uuid not null references shops (id) on delete cascade,
  day date not null,
  closed boolean not null default true,
  opens time,
  closes time,                          -- same day; '00:00' = midnight
  label text not null default '' check (length(label) <= 40),
  primary key (shop_id, day),
  check (closed or (opens is not null and closes is not null and (closes > opens or closes = '00:00')))
);
alter table shop_special_days enable row level security;   -- read and written only through the functions below

-- live version from 20261129000000_bookings_hours, plus special days (today's, and yesterday's for the spill past midnight)
create or replace function shop_open_at(p_shop uuid, p_at timestamptz) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare local timestamp := p_at at time zone 'Africa/Cairo'; d smallint := extract(dow from local)::smallint;
        t time := local::time; prev smallint := ((extract(dow from local)::int + 6) % 7)::smallint; h shop_hours;
        sp shop_special_days; prev_special boolean;
begin
  select * into sp from shop_special_days where shop_id = p_shop and day = local::date;
  if found then
    if sp.closed then return false; end if;
    return t >= sp.opens and (sp.closes = '00:00' or t < sp.closes);
  end if;
  prev_special := exists (select 1 from shop_special_days where shop_id = p_shop and day = local::date - 1);
  if not exists (select 1 from shop_hours where shop_id = p_shop) then return t >= '09:00'; end if;
  select * into h from shop_hours where shop_id = p_shop and dow = d;
  if found and not h.closed then
    if h.opens < h.closes and t >= h.opens and t < h.closes then return true; end if;
    if h.opens >= h.closes and t >= h.opens then return true; end if;     -- open past midnight: evening part
  end if;
  if prev_special then return false; end if;                               -- yesterday was special: no spill
  select * into h from shop_hours where shop_id = p_shop and dow = prev;   -- yesterday's hours spilling past midnight
  if found and not h.closed and h.opens >= h.closes and t < h.closes then return true; end if;
  return false;
end $$;

-- the owner adds a holiday (closed) or other hours for one day or a range of days (up to 60 days, within a year)
create or replace function shop_special_days_set(p_shop uuid, p_from date, p_to date, p_closed boolean,
  p_opens time default null, p_closes time default null, p_label text default '') returns void
language plpgsql security definer set search_path = public as $$
declare today date := (now() at time zone 'Africa/Cairo')::date; d date;
begin
  perform require_owner(p_shop);
  if p_from is null or p_to is null or p_to < p_from then raise exception 'اختار من يوم لـ يوم صح.' using errcode = 'P0001'; end if;
  if p_from < today or p_to > today + 366 then raise exception 'الأيام لازم تكون من النهارده ولحد سنة قدام.' using errcode = 'P0001'; end if;
  if p_to - p_from >= 60 then raise exception 'لحد ٦٠ يوم في المرة.' using errcode = 'P0001'; end if;
  if not coalesce(p_closed, true) and (p_opens is null or p_closes is null or not (p_closes > p_opens or p_closes = '00:00')) then
    raise exception 'ميعاد القفل لازم يكون بعد الفتح (في نفس اليوم).' using errcode = 'P0001';
  end if;
  for d in select generate_series(p_from, p_to, interval '1 day')::date loop
    insert into shop_special_days (shop_id, day, closed, opens, closes, label)
    values (p_shop, d, coalesce(p_closed, true),
      case when coalesce(p_closed, true) then null else p_opens end,
      case when coalesce(p_closed, true) then null else p_closes end,
      left(trim(coalesce(p_label, '')), 40))
    on conflict (shop_id, day) do update set closed = excluded.closed, opens = excluded.opens,
      closes = excluded.closes, label = excluded.label;
  end loop;
end $$;

create or replace function shop_special_days_clear(p_shop uuid, p_from date, p_to date) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  delete from shop_special_days where shop_id = p_shop and day between p_from and coalesce(p_to, p_from);
end $$;

-- the shop page and the desk: today and later, in order (public shop information, like the hours)
create or replace function shop_special_days_get(p_shop uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('day', day, 'closed', closed,
    'opens', to_char(opens, 'HH24:MI'), 'closes', to_char(closes, 'HH24:MI'), 'label', label) order by day), '[]'::jsonb)
  from shop_special_days where shop_id = p_shop and day >= (now() at time zone 'Africa/Cairo')::date
$$;

-- a «now» request from the app on a day the shop is closed for a holiday is refused
create or replace function tickets_holiday_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'requested' and new.scheduled_at is null and exists (
    select 1 from shop_special_days where shop_id = new.shop_id and closed
      and day = (now() at time zone 'Africa/Cairo')::date) then
    raise exception 'المحل أجازة النهارده. احجز في يوم تاني.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists tickets_holiday_guard on tickets;
create trigger tickets_holiday_guard before insert on tickets for each row execute function tickets_holiday_guard();

do $$
declare f text;
begin
  revoke all on function tickets_holiday_guard() from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function tickets_holiday_guard() from anon, authenticated; end if;
  foreach f in array array['shop_special_days_set(uuid,date,date,boolean,time,time,text)', 'shop_special_days_clear(uuid,date,date)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
  -- public shop information, like shop_hours_get
  revoke all on function shop_special_days_get(uuid) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then grant execute on function shop_special_days_get(uuid) to anon, authenticated; end if;
end $$;
