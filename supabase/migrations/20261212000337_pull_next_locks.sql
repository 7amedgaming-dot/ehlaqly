-- Ehlaqly 2.0 decision 8: a chair never takes two customers and a customer never lands on two chairs.
-- pull_next (the automatic pick, «ابدأ التالي» and every settle) now locks the chair row and skips a queued
-- ticket another chair is taking at the same moment. Copied from 20261212000118_booking_ticket_turns.sql (the
-- live version); only «for update» on the chair and «for update of tk skip locked» on the ticket are new.
-- Grants stay as they were (create or replace keeps them).
create or replace function pull_next(p_chair uuid, p_now timestamptz) returns boolean
language plpgsql security definer set search_path = public as $$
declare c chairs; s shops; t tickets; grace numeric; since numeric;
begin
  select * into c from chairs where id = p_chair for update;
  if c.status <> 'free' then return false; end if;
  select * into s from shops where id = c.shop_id;
  select tk.* into t from tickets tk
    left join chairs pc on pc.id = tk.preferred_chair_id
    where tk.shop_id = c.shop_id and tk.status = 'queued'
      and (tk.preferred_chair_id is null or tk.preferred_chair_id = c.id or pc.status = 'off')
    order by tk.queue_pos limit 1
    for update of tk skip locked;
  if t.id is null then return false; end if;
  if t.checked_in then
    perform start_service(c.id, t.id, p_now);
  else
    since := coalesce(extract(epoch from (p_now - t.notified_leave_at)) / 60, 0);
    grace := greatest(s.grace_minutes, t.travel_min + 5 - since);
    update chairs set status = 'waiting', ticket_id = t.id, grace_until = p_now + make_interval(secs => grace * 60), ends_at = null where id = c.id;
    update tickets set status = 'called', called_at = p_now, chair_id = c.id where id = t.id;
  end if;
  return true;
end $$;
