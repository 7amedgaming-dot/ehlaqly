-- Decision 85 («حلاقي المعتاد»): my_bookings also gives the barber's chair id, so the customer home can offer
-- «احجز عند حلاقك المعتاد» and open the shop page with that barber chosen (`?barber=<id>`, already read there).
-- Only the person's own bookings; a chair id is already public on the shop page.

-- live version: 20261212000310_daily_booking_references.sql
create or replace function my_bookings() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(b order by (b->>'sort_at') desc), '[]'::jsonb) from (
    select jsonb_build_object(
      'request_id', t.group_id, 'booking_no', max(t.booking_no),
      'shop', s.name, 'slug', s.slug, 'area', s.area,
      'people', count(*),
      'status', (array_agg(t.status order by t.group_index))[1],
      'tab', case
        when bool_or(t.status in ('serving')) then 'in_progress'
        when bool_or(t.status in ('requested', 'booked', 'queued', 'called')) then 'upcoming'
        when bool_or(t.status in ('done', 'paid')) then 'completed'
        else 'cancelled' end,
      'numbers', coalesce(jsonb_agg(t.no order by t.group_index) filter (where t.no is not null and t.no > 0 and t.status in ('queued', 'called', 'serving', 'done', 'paid')), '[]'::jsonb),
      'services', jsonb_agg(to_jsonb(t.services) order by t.group_index),
      'styles', jsonb_agg(t.style order by t.group_index),
      'barber', (select ch.barber_name from chairs ch where ch.id = (array_agg(coalesce(t.chair_id, t.preferred_chair_id)))[1]),
      'barber_id', (array_agg(coalesce(t.chair_id, t.preferred_chair_id)))[1],
      'price', sum(t.price),
      'scheduled_at', min(t.scheduled_at),
      'requested_at', min(coalesce(t.requested_at, t.created_at)),
      'finished_at', max(t.finished_at),
      'reject_reason', max(t.reject_reason),
      'sort_at', coalesce(min(t.scheduled_at), min(coalesce(t.requested_at, t.created_at)))
    ) as b
    from tickets t join shops s on s.id = t.shop_id
    where t.customer_id = auth.uid() and t.group_id is not null
    group by t.group_id, s.name, s.slug, s.area
    order by min(coalesce(t.requested_at, t.created_at)) desc
    limit 100) x
$$;
