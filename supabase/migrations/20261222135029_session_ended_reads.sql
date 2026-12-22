-- L03-06 / L03-21: a signed-out, suspended or deleted account keeps a token that is valid for up to an hour.
-- Table rows and the functions behind require_user() already refuse it; these two still answered with the
-- caller's own bookings and shops. They now answer empty. Each body is the live one plus session_alive().

CREATE OR REPLACE FUNCTION public.my_bookings()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(b order by (b->>'sort_at') desc), '[]'::jsonb) from (
    select jsonb_build_object(
      'request_id', t.group_id, 'booking_no', max(t.booking_no),
      'shop', s.name, 'shop_code', s.shop_code, 'slug', s.slug, 'area', s.area,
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
    where t.customer_id = auth.uid() and t.group_id is not null and session_alive()
    group by t.group_id, s.name, s.shop_code, s.slug, s.area
    order by min(coalesce(t.requested_at, t.created_at)) desc
    limit 100) x
$function$;

CREATE OR REPLACE FUNCTION public.my_shops()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name, 'is_verified', s.is_verified,
                                               'is_open', s.is_open, 'owner', s.owner_id = auth.uid(), 'state', sub_state(s.id),
                                               'plan', su.plan, 'tier', pl.tier, 'mode', pl.mode, 'plan_name', pl.name,
                                               'limit', coalesce(o.monthly_tickets, pl.monthly_tickets), 'auto_accept', (s.auto_accept and 'auto_accept' = any(pl.features)),
                                               'home_service', s.home_service, 'home_radius_km', s.home_radius_km,
                                               'used', coalesce((select tickets from shop_usage where shop_id = s.id and month = month_key(now())), 0),
                                               'main_shop_id', s.main_shop_id, 'branch_status', s.branch_status)
                            order by s.main_shop_id is not null, s.created_at), '[]'::jsonb)
  from shops s
  cross join lateral effective_subscription(s.id, now()) su
  -- the shop's own terms (V2 offer or paid version when enrolled; the plans row otherwise)
  left join lateral (select * from plan_for_shop(s.id, su.plan)) pl on true
  left join shop_plan_overrides o on o.shop_id = s.id
  where session_alive() and (s.owner_id = auth.uid() or exists (select 1 from chairs c where c.shop_id = s.id and c.profile_id = auth.uid()))
$function$;
