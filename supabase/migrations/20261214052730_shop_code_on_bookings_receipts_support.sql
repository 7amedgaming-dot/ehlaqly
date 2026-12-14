-- shop code on bookings, receipts, share and support (Admin 3.0 A3.4 part 2)
--
-- The customer's bookings (my_bookings), the booking ticket (booking_ticket_info), the shared booking page
-- (booking_share_view), the shop receipt (shop_invoice), the barber desk (shop_desk_info) and the admin booking,
-- shop and support views (admin_booking_detail, admin_shop_detail, support_requester_shop) also return shop_code.
-- Each one is copied from its live version (scripts/db-map.cjs); only the code is added, permissions unchanged.

create or replace function my_bookings() returns jsonb
language sql stable security definer set search_path = public as $$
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
    where t.customer_id = auth.uid() and t.group_id is not null
    group by t.group_id, s.name, s.shop_code, s.slug, s.area
    order by min(coalesce(t.requested_at, t.created_at)) desc
    limit 100) x
$$;

create or replace function booking_share_view(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'shop', s.name, 'shop_code', s.shop_code, 'slug', s.slug, 'area', s.area, 'lat', s.lat, 'lng', s.lng,
    'scheduled_at', min(t.scheduled_at), 'people', count(*),
    'state', case when bool_or(t.status = 'serving') then 'serving' when bool_or(t.status = 'called') then 'called'
                  when bool_or(t.status in ('booked', 'queued')) then 'confirmed' when bool_or(t.status = 'requested') then 'waiting'
                  when bool_or(t.status in ('done', 'paid')) then 'done' else 'ended' end,
    'expires_at', b.expires_at)
  from booking_shares b
  join tickets t on t.group_id = b.group_id and t.customer_id = b.customer_id
  join shops s on s.id = t.shop_id and s.deleted_at is null
  where p_token ~ '^[A-Za-z0-9_-]{22,64}$' and b.token = p_token and b.revoked_at is null and b.expires_at > now()
  group by s.id, b.expires_at
$$;

create or replace function booking_ticket_info(p_group uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('name', s.name, 'shop_code', s.shop_code, 'slug', s.slug, 'area', s.area, 'lat', s.lat, 'lng', s.lng,
      'phone', case when not a.staff and s.share_contact_after_booking and exists (
        select 1 from tickets t where t.group_id = p_group and t.shop_id = s.id and t.customer_id = a.customer_id
          and t.status in ('booked','queued','called','serving')) then s.contact_phone end,
      'chat_open', a.chat_open)
  from booking_chat_access(p_group, auth.uid()) a join shops s on s.id = a.shop_id
$$;

create or replace function shop_invoice(p_receipt uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r receipts; s shops;
begin
  select * into r from receipts where id = p_receipt;
  if r.id is null then raise exception 'الفاتورة دي مش موجودة.' using errcode = 'P0001'; end if;
  perform require_staff(r.shop_id);
  select * into s from shops where id = r.shop_id;
  return to_jsonb(r) || jsonb_build_object('shop_name', s.name, 'shop_code', s.shop_code, 'shop_area', s.area);
end $$;

create or replace function admin_booking_detail(p_ticket uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t tickets;
begin
  if not platform_can('bookings.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select * into t from tickets where id = p_ticket or group_id = p_ticket order by group_index nulls first limit 1;
  if t.id is null then raise exception 'الحجز ده مش موجود.' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'id', t.id, 'group_id', t.group_id, 'no', t.no, 'booking_no', t.booking_no, 'shop_id', t.shop_id,
    'shop', (select name from shops where id = t.shop_id), 'shop_code', (select shop_code from shops where id = t.shop_id), 'source', t.source, 'status', t.status,
    'customer', nullif(split_part(btrim(t.name), ' ', 1), ''),
    'phone_last4', case when t.phone is null then null else right(regexp_replace(t.phone, '\D', '', 'g'), 4) end,
    'barber', (select barber_name from chairs where id = coalesce(t.chair_id, t.preferred_chair_id)),
    'services', t.services, 'duration_min', t.duration_min, 'price', t.price, 'wait_min', t.initial_wait_min,
    'scheduled_at', t.scheduled_at, 'reason', t.reject_reason, 'late', (t.status in ('requested', 'booked') and t.scheduled_at < now()),
    'people', (select coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'no', x.no, 'status', x.status) order by x.group_index), '[]'::jsonb)
               from tickets x where t.group_id is not null and x.group_id = t.group_id),
    -- what happened, from the times the booking flow already records
    'timeline', (select coalesce(jsonb_agg(jsonb_build_object('step', k, 'at', v) order by v), '[]'::jsonb) from (values
        ('created', t.created_at), ('requested', t.requested_at), ('proposed', t.proposed_at), ('responded', t.responded_at),
        ('reminded', t.reminded_at), ('late', t.late_at), ('called', t.called_at), ('started', t.started_at),
        ('finished', t.finished_at), ('pay_confirmed', t.pay_confirmed_at)) x(k, v) where v is not null),
    'admin_actions', (select coalesce(jsonb_agg(jsonb_build_object('at', l.at, 'by', coalesce(p.full_name, ''), 'reason', l.after ->> 'reason') order by l.id), '[]'::jsonb)
               from platform_audit_log l left join profiles p on p.id = l.actor
               where l.target_table = 'tickets' and l.target_id in (t.id::text, t.group_id::text)));
end $$;

create or replace function admin_shop_detail(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s shops; p profiles; su subscriptions; r jsonb;
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select * into s from shops where id = p_shop;
  if s.id is null then raise exception 'المحل مش موجود.' using errcode = 'P0001', hint = 'shop_not_found'; end if;
  select * into p from profiles where id = s.owner_id;
  select * into su from subscriptions where shop_id = p_shop;
  r := jsonb_build_object(
    'id', s.id, 'shop_code', s.shop_code, 'name', s.name, 'slug', s.slug, 'area', s.area, 'created_at', s.created_at, 'deleted_at', s.deleted_at,
    'is_verified', s.is_verified, 'badge', s.badge, 'admin_hidden', s.admin_hidden, 'admin_suspended', s.admin_suspended,
    'main_shop_id', s.main_shop_id, 'approval_status', s.approval_status,
    'owner', jsonb_build_object('name', p.full_name, 'phone', p.phone, 'created_at', p.created_at,
      'last_sign_in', (select to_jsonb(au) ->> 'last_sign_in_at' from auth.users au where au.id = s.owner_id)),
    'subscription', jsonb_build_object('plan', su.plan, 'state', sub_state(s.id), 'period_end', su.period_end, 'trial_ends_at', su.trial_ends_at),
    'team', (select count(*) from chairs c where c.shop_id = s.id and c.profile_id is not null),
    'chairs', (select count(*) from chairs c where c.shop_id = s.id),
    'branches', (select count(*) from shops b where b.main_shop_id = s.id and b.deleted_at is null),
    'bookings_total', (select count(*) from tickets t where t.shop_id = s.id),
    'bookings_30d', (select count(*) from tickets t where t.shop_id = s.id and t.created_at > now() - interval '30 days'),
    'last_booking_at', (select max(t.created_at) from tickets t where t.shop_id = s.id),
    'last_sale_at', (select max(x.created_at) from receipts x where x.shop_id = s.id and x.voided_at is null),
    'rating_avg', s.rating_avg, 'rating_count', s.rating_count,
    'setup', jsonb_build_object(
      'photo', coalesce(array_length(s.photos, 1), 0) > 0,
      'hours', exists (select 1 from shop_hours h where h.shop_id = s.id),
      'services', exists (select 1 from shop_services v where v.shop_id = s.id),
      'phone', coalesce(p.phone, '') <> ''));
  if platform_can('payments') then
    r := r || jsonb_build_object('invoices', coalesce((select jsonb_agg(x) from (
      select i.id, i.number, i.plan, i.cycle, i.egp, i.status, i.created_at, i.submitted_at
      from invoices i where i.shop_id = s.id order by i.created_at desc limit 6) x), '[]'::jsonb));
  end if;
  return r;
end $$;

create or replace function shop_desk_info(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s shops;
begin
  perform require_staff(p_shop);
  select * into s from shops where id = p_shop;
  return jsonb_build_object(
    'name', s.name, 'shop_code', s.shop_code, 'area', s.area, 'hours', s.hours, 'offer', s.offer, 'photos', to_jsonb(s.photos),
    'services', coalesce((select jsonb_agg(jsonb_build_object('key', c.key, 'name', coalesce(ss.display_name, c.name), 'duration_min', svc_minutes(s.id, c.key),
                                                              'price', svc_price(s, c.key), 'offered', svc_offered(s.id, c.key)) order by c.sort)
                          from service_catalog c left join shop_services ss on ss.shop_id = p_shop and ss.key = c.key
                          where c.shop_id is null or c.shop_id = p_shop), '[]'::jsonb),
    'barbers', coalesce((select jsonb_agg(ch.barber_name order by ch.position) from chairs ch where ch.shop_id = p_shop), '[]'::jsonb));
end $$;

create or replace function support_requester_shop(p_user uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', s.id, 'shop_code', s.shop_code, 'name', s.name) from shops s
  where s.deleted_at is null and (s.owner_id = p_user or exists (select 1 from chairs c where c.shop_id = s.id and c.profile_id = p_user))
  order by (s.owner_id = p_user) desc, s.created_at limit 1
$$;
