-- Booking Rules V4 2.7: the rules shown before booking say that a no-show recorded early does not count (D3) and that a
-- group is one no-show (D2). «مجاش» on the chair (shop_no_show) was missed by both changes and still added one per person
-- to the count shops see. The 7-day stop was never affected: it reads the tickets, not this count.

-- live version: 20261115000000_init.sql
create or replace function shop_no_show(p_chair uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c chairs := staff_chair(p_chair); t tickets;
begin
  if c.status <> 'waiting' or c.ticket_id is null then return; end if;
  select * into t from tickets where id = c.ticket_id;
  update chairs set status = 'free', ticket_id = null, grace_until = null where id = c.id;
  update tickets set status = 'no_show', chair_id = null where id = t.id;
  update profiles set no_shows = no_shows + 1 where id = t.customer_id
    and no_show_counted(t.id)
    and not exists (select 1 from tickets o where o.group_id = t.group_id and o.id <> t.id and o.status = 'no_show' and no_show_counted(o.id));
  perform notify_user(t.customer_id, t.shop_id, 'warn', 'الحلاق سجلك غياب', 'الحجز اتلغى عشان مجتش.');
  perform settle_shop(c.shop_id, now());
end $$;
