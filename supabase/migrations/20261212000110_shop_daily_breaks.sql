-- Weekly breaks, interpreted as Cairo local hours. Overnight breaks end the next day.
create table shop_breaks (
  shop_id uuid not null references shops(id) on delete cascade,
  dow smallint not null check (dow between 0 and 6),
  starts time not null,
  ends time not null,
  label text not null default '' check (length(label) <= 40),
  primary key (shop_id, dow, starts),
  check (starts <> ends)
);
alter table shop_breaks enable row level security;

create function shop_breaks_get(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((
    select jsonb_agg(jsonb_build_object('dow', dow, 'starts', to_char(starts, 'HH24:MI'),
      'ends', to_char(ends, 'HH24:MI'), 'label', label) order by dow, starts)
    from shop_breaks where shop_id = p_shop
  ), '[]'::jsonb);
end $$;

create function shop_breaks_set(p_shop uuid, p_breaks jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare b record;
begin
  perform require_owner(p_shop);
  perform 1 from shops where id = p_shop for update;
  if jsonb_typeof(p_breaks) is distinct from 'array' or jsonb_array_length(p_breaks) > 35 then
    raise exception 'راجع قايمة الفسحات.' using errcode = 'P0001';
  end if;
  delete from shop_breaks where shop_id = p_shop;
  for b in select * from jsonb_to_recordset(p_breaks) x(dow int, starts text, ends text, label text) loop
    if b.dow is null or b.dow not between 0 and 6
      or coalesce(b.starts, '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      or coalesce(b.ends, '') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      or b.starts = b.ends then
      raise exception 'راجع يوم الفسحة وساعة البداية والنهاية.' using errcode = 'P0001';
    end if;
    if exists (select 1 from shop_breaks where shop_id = p_shop and dow = b.dow and starts = b.starts::time) then
      raise exception 'في فسحتين بيبدأوا في نفس المعاد.' using errcode = 'P0001';
    end if;
    insert into shop_breaks(shop_id, dow, starts, ends, label)
    values (p_shop, b.dow, b.starts::time, b.ends::time, left(trim(coalesce(b.label, '')), 40));
  end loop;
end $$;

create function shop_break_overlaps(p_shop uuid, p_from timestamptz, p_to timestamptz) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1
    from generate_series(
      ((p_from at time zone 'Africa/Cairo')::date - 1)::timestamp,
      ((p_to at time zone 'Africa/Cairo')::date)::timestamp,
      interval '1 day') d(at)
    join shop_breaks b on b.shop_id = p_shop and b.dow = extract(dow from d.at)
    where ((d.at::date + b.starts) at time zone 'Africa/Cairo') < p_to
      and ((d.at::date + case when b.ends < b.starts then 1 else 0 end + b.ends) at time zone 'Africa/Cairo') > p_from
  )
$$;

create function booking_break_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare at_ timestamptz;
begin
  if tg_op = 'UPDATE' then
    if new.scheduled_at is not distinct from old.scheduled_at then return new; end if;
  end if;
  if new.status not in ('requested', 'booked') then return new; end if;
  at_ := coalesce(new.scheduled_at, new.requested_at, now());
  if shop_break_overlaps(new.shop_id, at_,
      at_ + make_interval(mins => case when new.scheduled_at is null then 1 else appt_minutes(new.duration_min) end)) then
    raise exception 'المحل واخد فسحة في الميعاد ده. اختار ميعاد تاني.' using errcode = 'P0001', hint = 'shop_break';
  end if;
  return new;
end $$;

create trigger booking_break_guard before insert or update of scheduled_at on tickets
for each row execute function booking_break_guard();

create or replace function shop_slots(p_shop uuid, p_day date, p_minutes int default 30) returns jsonb
language sql stable security definer set search_path = public as $$
  with cap as (select greatest(count(*), 1)::int as n from chairs where shop_id = p_shop),
  need as (select appt_minutes(p_minutes) as m),
  day as (select (p_day::timestamp at time zone 'Africa/Cairo') as a, ((p_day + 1)::timestamp at time zone 'Africa/Cairo') as z),
  starts as (
    select (p_day + make_interval(mins => m)) at time zone 'Africa/Cairo' as at from generate_series(0, 23 * 60 + 30, 30) m
    union
    -- right after each booking that day ends (rounded up to 5 minutes)
    select appt_start(t.scheduled_at + make_interval(mins => appt_minutes(t.duration_min)) + interval '4 minutes 59 seconds')
    from tickets t, day
    where t.shop_id = p_shop and t.scheduled_at is not null and t.status in ('requested', 'booked', 'queued', 'called', 'serving')
      and t.scheduled_at >= day.a - interval '12 hours' and t.scheduled_at < day.z
  )
  select coalesce(jsonb_agg(jsonb_build_object('at', s.at,
           'free', greatest(cap.n - appt_load(p_shop, s.at, s.at + make_interval(mins => need.m)), 0)) order by s.at), '[]'::jsonb)
  from starts s, cap, need, day
  where s.at >= day.a and s.at < day.z
    and s.at >= now() + interval '30 minutes' and s.at <= now() + interval '14 days'
    and shop_open_at(p_shop, s.at)
    and not shop_break_overlaps(p_shop, s.at, s.at + make_interval(mins => need.m))
$$;

revoke execute on function shop_breaks_get(uuid), shop_breaks_set(uuid,jsonb),
  shop_break_overlaps(uuid,timestamptz,timestamptz), booking_break_guard() from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function shop_breaks_get(uuid), shop_breaks_set(uuid,jsonb) to authenticated;
  end if;
end $$;
