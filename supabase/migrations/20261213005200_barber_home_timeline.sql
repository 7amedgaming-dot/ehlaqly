-- Smart Home Package D: enrich shop_dashboard upcoming timeline with assigned staff,
-- arrival state and authorized chat flag while preserving all existing keys and access rules.
-- Live version copied from 20261212000256_deferred_booking_invoices.sql.

create or replace function shop_dashboard(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d date := (now() at time zone 'Africa/Cairo')::date; sales jsonb;
begin
  perform require_staff(p_shop);
  sales := shop_sales_report(p_shop, d, d);
  return jsonb_build_object(
    'day', d,
    'sales', sales,
    'bookings', (select count(*) from tickets t where t.shop_id = p_shop and t.source = 'app'
                   and t.status in ('booked', 'queued', 'called', 'serving', 'done', 'paid')
                   and (coalesce(t.scheduled_at, t.created_at) at time zone 'Africa/Cairo')::date = d),
    'served', (sales->>'invoices')::int + (select count(*) from tickets t where t.shop_id = p_shop and t.status in ('done', 'paid')
                   and t.finished_at is not null and (t.finished_at at time zone 'Africa/Cairo')::date = d
                   and not exists (select 1 from receipts r where r.ticket_id = t.id and r.voided_at is null)),
    'waiting', (select count(*) from tickets t where t.shop_id = p_shop and t.status in ('queued', 'called')),
    'requests', (select count(*) from tickets t where t.shop_id = p_shop and t.status = 'requested'),
    'upcoming', coalesce((select jsonb_agg(x order by x->>'at') from (
        select jsonb_build_object(
          'id', t.id,
          'group_id', t.group_id,
          'name', t.name,
          'at', coalesce(t.scheduled_at, t.responded_at, t.created_at),
          'scheduled', t.scheduled_at is not null,
          'status', t.status,
          'no', t.no,
          'services', to_jsonb(t.services),
          'price', t.price,
          'chair_id', coalesce(t.chair_id, t.preferred_chair_id, (select c.id from chairs c where c.ticket_id = t.id limit 1)),
          'barber', (select coalesce(nullif(c.label, ''), c.barber_name)
                     from chairs c
                     where c.id = coalesce(t.chair_id, t.preferred_chair_id, (select c2.id from chairs c2 where c2.ticket_id = t.id limit 1))),
          'arrival', case when t.customer_id is not null then booking_arrival_state(t.group_id) end,
          'late_min', case when t.late_at > now() - interval '3 hours' then t.late_minutes end,
          'can_chat', t.customer_id is not null and t.group_id is not null
                      and booking_comms_on(t.shop_id, 'chat')
                      and booking_staff_ok(t.shop_id, t.group_id, auth.uid())
        ) x
        from tickets t where t.shop_id = p_shop and t.status in ('booked', 'queued', 'called', 'serving')
          and (t.scheduled_at is null or t.scheduled_at < (d + 1)::timestamp at time zone 'Africa/Cairo')
        order by coalesce(t.scheduled_at, t.created_at) limit 20) y), '[]'::jsonb),
    -- finished today with no live invoice: ready to open in the POS
    'unbilled', case when shop_has(p_shop, 'pos') and shop_can(p_shop, 'pos') then coalesce((select jsonb_agg(x order by x->>'at' desc) from (
        select jsonb_build_object('id', t.id, 'name', t.name, 'at', t.finished_at, 'no', t.no, 'status', t.status,
                                  'phone', coalesce(t.phone, (select p.phone from profiles p where p.id = t.customer_id)),
                                  'services', to_jsonb(t.services), 'price', t.price) x
        from tickets t where t.shop_id = p_shop and t.status in ('done', 'paid') and t.finished_at is not null
          and (t.finished_at at time zone 'Africa/Cairo')::date = d
          and not exists (select 1 from receipts r where r.ticket_id = t.id and r.voided_at is null)
        order by t.finished_at desc limit 10) y), '[]'::jsonb) else '[]'::jsonb end,
    'free_slots', (select coalesce(sum((x->>'free')::int), 0) from jsonb_array_elements(shop_slots(p_shop, d)) x),
    'next_free', (select x->>'at' from jsonb_array_elements(shop_slots(p_shop, d)) x where (x->>'free')::int > 0 order by x->>'at' limit 1),
    'low_stock', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'name', i.name, 'stock', i.stock, 'kind', i.kind) order by i.stock)
                           from shop_items i where i.shop_id = p_shop and i.active and i.track_stock and i.stock <= i.low_stock), '[]'::jsonb));
end $$;

revoke all on function shop_dashboard(uuid) from public, anon;
grant execute on function shop_dashboard(uuid) to authenticated;
