-- Phase 07, R11.8 part 2: the queue closes and reopens with the wait limit, and customers see it.
-- tickets_max_wait (20261212000135_shop_max_wait) already refuses a «now» booking while the expected wait is over
-- «أقصى انتظار» and takes them again once it drops. Customers learned it only when they pressed «احجز».
-- shop_queue_state(shop) tells anyone, before booking, whether «now» bookings are taken and why not:
--   reason 'closed' = the shop closed by hand or with its hours (manual control, part 1); 'busy' = the wait is over
--   the limit. Appointments are not affected. Uses the same estimate and limit as the trigger.

create or replace function shop_queue_state(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s shops; wait int;
begin
  select * into s from shops where id = p_shop and deleted_at is null;
  if s.id is null then return null; end if;
  select coalesce(ceil(max(start_min)), 0)::int into wait from shop_estimate(p_shop, now());
  return jsonb_build_object(
    'wait_min', wait,
    'limit', s.max_wait_min,
    'now_open', s.is_open and (s.max_wait_min is null or wait <= s.max_wait_min),
    'reason', case when not s.is_open then 'closed'
                   when s.max_wait_min is not null and wait > s.max_wait_min then 'busy' end);
end $$;

do $$ begin
  revoke all on function shop_queue_state(uuid) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    grant execute on function shop_queue_state(uuid) to anon, authenticated;
  end if;
end $$;
