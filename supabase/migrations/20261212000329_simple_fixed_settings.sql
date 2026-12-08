-- Owner's decision 2026-12-08: fewer settings, fixed values instead.
--   * Booking window fixed: 30 minutes ahead at the earliest, 14 days ahead at the latest.
--   * No longest-wait limit, no break times, no holidays / special days.
--   * No per-barber prices, services or days off: every barber does every shop service at the shop's price.
--   * Chairs: a fixed number (order) and the barber's name; only open / closed.
-- Existing values go back to the fixed ones, and the setters are closed to browser roles.

update shops set book_lead_min = 30, book_ahead_days = 14 where book_lead_min <> 30 or book_ahead_days <> 14;
update shops set max_wait_min = null where max_wait_min is not null;
delete from shop_breaks;
delete from shop_special_days;
delete from shop_worker_prices;
update barber_profiles set services = '{}', days_off = '{}' where cardinality(services) > 0 or cardinality(days_off) > 0;
-- a barber's own extra service becomes the shop's (its key, so old bookings, stay the same)
update service_catalog set chair_id = null where chair_id is not null;
update chairs set label = null, fixed_seat = true, seat = null, seat_day = null
 where label is not null or not fixed_seat or seat is not null or seat_day is not null;

-- barber_profile_update still receives services / days_off from old clients: always keep them empty
create or replace function barber_profiles_fixed() returns trigger
language plpgsql set search_path = public as $$
begin
  new.services := '{}';
  new.days_off := '{}';
  return new;
end $$;
drop trigger if exists barber_profiles_fixed on barber_profiles;
create trigger barber_profiles_fixed before insert or update on barber_profiles
  for each row execute function barber_profiles_fixed();

do $$ begin
  revoke all on function barber_profiles_fixed() from public;
  revoke all on function shop_set_book_window(uuid, int, int), shop_max_wait_set(uuid, int), shop_breaks_set(uuid, jsonb),
    shop_special_days_set(uuid, date, date, boolean, time, time, text), shop_special_days_clear(uuid, date, date),
    shop_worker_price_set(uuid, text, int), shop_chair_label(uuid, text), shop_chair_move(uuid, int),
    shop_chair_fixed(uuid, boolean), shop_chair_seat(uuid, text) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function barber_profiles_fixed() from anon, authenticated;
    revoke all on function shop_set_book_window(uuid, int, int), shop_max_wait_set(uuid, int), shop_breaks_set(uuid, jsonb),
      shop_special_days_set(uuid, date, date, boolean, time, time, text), shop_special_days_clear(uuid, date, date),
      shop_worker_price_set(uuid, text, int), shop_chair_label(uuid, text), shop_chair_move(uuid, int),
      shop_chair_fixed(uuid, boolean), shop_chair_seat(uuid, text) from anon, authenticated;
  end if;
end $$;
