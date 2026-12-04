-- Phase 07, R11.2 part 2: a fixed or a changing worker per chair.
-- Owner's decision (2026-12-03): the worker keeps their own record (a chairs row: account, commission, attendance,
-- pay, bookings); a «changing» worker sits on a different physical seat from day to day. Nothing already recorded
-- moves to another worker.
--   * chairs.fixed_seat (default true): the worker always sits on their own chair (its name and number, part 1).
--   * shop_chair_fixed(chair, bool) (owner): switch a worker between fixed and changing; back to fixed clears the seat.
--   * shop_chair_seat(chair, seat) (staff; a worker only for themself): today's seat of a changing worker; empty
--     clears it. Two workers of a shop can't take the same seat the same day. A seat is kept for the Cairo day it was
--     set (chairs.seat_day) and shows as empty the next day.
--   * shop_state returns fixed_seat and today's seat.

alter table chairs add column if not exists fixed_seat boolean not null default true;
alter table chairs add column if not exists seat text check (seat is null or length(seat) between 1 and 30);
alter table chairs add column if not exists seat_day date;

create or replace function shop_chair_fixed(p_chair uuid, p_fixed boolean) returns void
language plpgsql security definer set search_path = public as $$
declare c chairs;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الكرسي مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(c.shop_id);
  update chairs set fixed_seat = coalesce(p_fixed, true),
                    seat = case when coalesce(p_fixed, true) then null else seat end,
                    seat_day = case when coalesce(p_fixed, true) then null else seat_day end
   where id = c.id;
end $$;

create or replace function shop_chair_seat(p_chair uuid, p_seat text) returns void
language plpgsql security definer set search_path = public as $$
declare c chairs := staff_chair(p_chair); v text := nullif(trim(coalesce(p_seat, '')), '');
        today date := (now() at time zone 'Africa/Cairo')::date; who text;
begin
  if c.fixed_seat then raise exception 'الحلاق ده على كرسي ثابت. خليه «بيتغير» الأول.' using errcode = 'P0001'; end if;
  if length(v) > 30 then raise exception 'اسم الكرسي 30 حرف بالكتير.' using errcode = 'P0001'; end if;
  if v is not null then
    select barber_name into who from chairs
     where shop_id = c.shop_id and id <> c.id and seat_day = today and lower(seat) = lower(v) limit 1;
    if who is not null then
      raise exception '%', format('%s قاعد عليه النهارده.', who) using errcode = 'P0001';
    end if;
  end if;
  update chairs set seat = v, seat_day = case when v is null then null else today end where id = c.id;
end $$;

-- live version copied from 20261212000248_chair_names_order_states.sql; chairs carry fixed_seat and today's seat.
create or replace function shop_state(p_shop uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare staff boolean := is_shop_staff(p_shop) or is_admin(); res jsonb;
begin
  if not exists (select 1 from shops where id = p_shop and (is_verified or staff)) then return null; end if;
  select jsonb_build_object(
    'chairs', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'position', c.position, 'barber', c.barber_name, 'status', c.status, 'label', c.label, 'off_reason', c.off_reason, 'fixed_seat', c.fixed_seat,
        'seat', case when c.seat_day = (now() at time zone 'Africa/Cairo')::date then c.seat end,
        'ends_at', c.ends_at, 'grace_until', c.grace_until) order by c.position) from chairs c where c.shop_id = p_shop), '[]'),
    'queue', coalesce((select jsonb_agg(jsonb_build_object(
        'id', t.id, 'no', t.no, 'start_min', e.start_min, 'chair_id', e.chair_id, 'duration_min', t.duration_min,
        'mine', t.customer_id is not distinct from auth.uid() and auth.uid() is not null,
        'name', case when staff or t.customer_id = auth.uid() then t.name end,
        'services', case when staff or t.customer_id = auth.uid() then to_jsonb(t.services) end,
        'source', case when staff then t.source end,
        'checked_in', case when staff then t.checked_in end) order by t.queue_pos)
      from tickets t join shop_estimate(p_shop) e on e.ticket_id = t.id), '[]'),
    'next_no', (select next_ticket_no from shops where id = p_shop)
  ) into res;
  return res;
end $$;

do $$ begin
  revoke all on function shop_chair_fixed(uuid, boolean), shop_chair_seat(uuid, text) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function shop_chair_fixed(uuid, boolean), shop_chair_seat(uuid, text) from anon;
    grant execute on function shop_chair_fixed(uuid, boolean), shop_chair_seat(uuid, text) to authenticated;
  end if;
end $$;
