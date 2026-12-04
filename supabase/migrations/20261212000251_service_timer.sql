-- Phase 07, R11.5: the service timer on the desk.
-- A busy chair already had ends_at (the expected end). shop_state now also returns when the service started and,
-- for staff only, the customer in the chair, so the desk shows a running timer and how much is left or over.
-- The rest of R11.5 already exists: services are edited in the cashier before the invoice (the finished booking
-- opens there as an editable cart), each line has its worker and may be shared by 2 – 3 workers
-- (20261212000157_staff_pay_types_commissions). Paying later is R10.13.

-- live version copied from 20261212000249_changing_seat.sql; chairs carry started_at and, for staff, the customer.
create or replace function shop_state(p_shop uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare staff boolean := is_shop_staff(p_shop) or is_admin(); res jsonb;
begin
  if not exists (select 1 from shops where id = p_shop and (is_verified or staff)) then return null; end if;
  select jsonb_build_object(
    'chairs', coalesce((select jsonb_agg(jsonb_build_object(
        'id', c.id, 'position', c.position, 'barber', c.barber_name, 'status', c.status, 'label', c.label, 'off_reason', c.off_reason, 'fixed_seat', c.fixed_seat,
        'seat', case when c.seat_day = (now() at time zone 'Africa/Cairo')::date then c.seat end,
        'ends_at', c.ends_at, 'grace_until', c.grace_until,
        'started_at', case when c.status = 'busy' then (select k.started_at from tickets k where k.id = c.ticket_id) end,
        'customer', case when staff and c.status in ('busy', 'waiting') then (select k.name from tickets k where k.id = c.ticket_id) end) order by c.position) from chairs c where c.shop_id = p_shop), '[]'),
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
