-- The shop's appointments by date, for the calendar (owner's master plan R10.14: «قائمة وتقويم يومي/أسبوعي/شهري»).
-- Staff only. One row per booking (group), with its time, customer, people, services, price and status, for every
-- platform booking or walk-in that has a time between p_from and p_to (Cairo dates, inclusive; at most 62 days).

create or replace function shop_calendar(p_shop uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a timestamptz; z timestamptz;
begin
  perform require_staff(p_shop);
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 62 then
    raise exception 'اختار فترة لحد شهرين.' using errcode = 'P0001';
  end if;
  a := p_from::timestamp at time zone 'Africa/Cairo';
  z := (p_to + 1)::timestamp at time zone 'Africa/Cairo';
  return coalesce((
    select jsonb_agg(r order by r->>'at') from (
      select jsonb_build_object(
        'request_id', t.group_id,
        'at', min(t.scheduled_at),
        'name', (array_agg(t.name order by t.group_index))[1],
        'phone', (array_agg(t.phone order by t.group_index))[1],
        'people', count(*),
        'services', jsonb_agg(to_jsonb(t.services) order by t.group_index),
        'price', sum(t.price),
        'status', (array_agg(t.status order by t.group_index))[1]) as r
      from tickets t
      where t.shop_id = p_shop and t.group_id is not null and t.scheduled_at >= a and t.scheduled_at < z
      group by t.group_id) x), '[]'::jsonb);
end $$;

do $$
begin
  revoke all on function shop_calendar(uuid, date, date) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function shop_calendar(uuid, date, date) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function shop_calendar(uuid, date, date) to authenticated; end if;
end $$;
