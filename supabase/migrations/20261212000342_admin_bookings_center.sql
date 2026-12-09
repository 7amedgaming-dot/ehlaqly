-- Admin 2.0 §16 (owner, 2026-12-09): the bookings page. The booking flow, numbers and optional services are unchanged.
-- admin_bookings gains filters (shop name, source, Cairo dates, late = a booked or requested time already passed)
--   and operational fields (barber, services, first wait estimate, late). Still no customer name or phone in the list.
-- admin_booking_detail: one booking or group with its timeline (from the ticket's own times) and admin actions;
--   the customer appears as first name + last 4 phone digits only.
-- admin_booking_cancel: cancel a booking that has not started, with a reason (shops.edit + fresh 2FA). The customer
--   and the shop are told; the action is written to platform_audit_log.
-- admin_booking_report: counts by status and source, cancel / no-show rates, average first wait, by day.

drop function if exists admin_bookings(text, uuid, timestamptz, uuid);
create or replace function admin_bookings(
  p_status text default null, p_reference uuid default null,
  p_before_at timestamptz default null, p_before_id uuid default null,
  p_shop text default null, p_source text default null, p_from date default null, p_to date default null,
  p_late boolean default false
) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := nullif(left(btrim(coalesce(p_shop, '')), 80), '');
begin
  if not platform_can('bookings.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if (p_before_at is null) <> (p_before_id is null) then
    raise exception 'طلب الصفحة مش مظبوط.' using errcode = '22023';
  end if;
  return (
    with page as (
      select t.id, t.group_id, t.no, t.booking_no, s.name as shop, t.source, t.status, t.created_at, t.scheduled_at,
             c.barber_name as barber, t.services, t.initial_wait_min as wait_min,
             (t.status in ('requested', 'booked') and t.scheduled_at < now()) as late
      from tickets t join shops s on s.id = t.shop_id left join chairs c on c.id = coalesce(t.chair_id, t.preferred_chair_id)
      where (p_status is null or t.status = p_status)
        and (p_reference is null or t.id = p_reference or t.group_id = p_reference)
        and (q is null or strpos(lower(s.name), lower(q)) > 0)
        and (p_source is null or t.source = p_source)
        and (p_from is null or t.created_at >= (p_from::timestamp at time zone 'Africa/Cairo'))
        and (p_to is null or t.created_at < ((p_to + 1)::timestamp at time zone 'Africa/Cairo'))
        and (not coalesce(p_late, false) or (t.status in ('requested', 'booked') and t.scheduled_at < now()))
        and (p_before_at is null or (t.created_at, t.id) < (p_before_at, p_before_id))
      order by t.created_at desc, t.id desc
      limit 51
    )
    select jsonb_build_object(
      'items', (select coalesce(jsonb_agg(to_jsonb(p) order by p.created_at desc, p.id desc), '[]'::jsonb)
                from (select * from page order by created_at desc, id desc limit 50) p),
      'hasMore', (select count(*) > 50 from page)
    )
  );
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
    'shop', (select name from shops where id = t.shop_id), 'source', t.source, 'status', t.status,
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

create or replace function admin_booking_cancel(p_ticket uuid, p_reason text) returns int
language plpgsql security definer set search_path = public as $$
declare t tickets; why text := nullif(left(btrim(coalesce(p_reason, '')), 200), ''); ids uuid[]; owner uuid;
begin
  if not platform_can('shops.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if why is null or char_length(why) < 5 then raise exception 'اكتب سبب الإلغاء (5 حروف على الأقل).' using errcode = 'P0001'; end if;
  select * into t from tickets where id = p_ticket;
  if t.id is null then raise exception 'الحجز ده مش موجود.' using errcode = 'P0001'; end if;
  perform lock_shop(t.shop_id);
  with cancelled as (
    update tickets set status = 'cancelled', chair_id = null, reject_reason = 'إلغاء من إدارة احلقلي: ' || why,
                       responded_at = coalesce(responded_at, now())
    where shop_id = t.shop_id and (id = t.id or (t.group_id is not null and group_id = t.group_id))
      and status in ('requested', 'booked', 'queued', 'called')
    returning id
  ) select array_agg(id) into ids from cancelled;
  if ids is null then raise exception 'الحجز ده بدأ أو خلص أو اتلغى قبل كده.' using errcode = 'P0001'; end if;
  update chairs set status = 'free', ticket_id = null, ends_at = null, grace_until = null where ticket_id = any(ids);
  insert into platform_audit_log (actor, actor_role, aal, action, target_table, target_id, before, after)
  values (auth.uid(), platform_role(auth.uid()), jwt_claims() ->> 'aal', 'update', 'tickets', coalesce(t.group_id, t.id)::text,
          jsonb_build_object('status', t.status), jsonb_build_object('status', 'cancelled', 'reason', why, 'tickets', to_jsonb(ids)));
  if t.customer_id is not null then
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'حجزك اتلغى', 'إدارة احلقلي لغت الحجز. السبب: ' || why);
  end if;
  select owner_id into owner from shops where id = t.shop_id;
  if owner is not null then
    perform notify_user(owner, t.shop_id, 'warn', 'حجز اتلغى من الإدارة', format('حجز %s اتلغى. السبب: %s', coalesce(nullif(t.name, ''), 'زبون'), why));
  end if;
  perform settle_shop(t.shop_id, now());
  return cardinality(ids);
end $$;

create or replace function admin_booking_report(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t0 timestamptz := (p_from::timestamp at time zone 'Africa/Cairo'); t1 timestamptz := ((p_to + 1)::timestamp at time zone 'Africa/Cairo');
begin
  if not platform_can('bookings.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_to < p_from or p_to - p_from > 400 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  return (with b as (select * from tickets where created_at >= t0 and created_at < t1)
    select jsonb_build_object('from', p_from, 'to', p_to, 'total', (select count(*) from b),
      'by_status', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from b group by 1) x),
      'by_source', (select coalesce(jsonb_object_agg(source, n), '{}'::jsonb) from (select source, count(*) n from b group by 1) x),
      'cancel_pct', (select round(100.0 * count(*) filter (where status in ('cancelled', 'rejected', 'expired')) / nullif(count(*), 0), 1) from b),
      'no_show_pct', (select round(100.0 * count(*) filter (where status = 'no_show') / nullif(count(*), 0), 1) from b),
      'avg_wait_min', (select round(avg(initial_wait_min) filter (where source <> 'app' or scheduled_at is null), 1) from b),
      'late_now', (select count(*) from tickets where status in ('requested', 'booked') and scheduled_at < now()),
      'by_day', (select coalesce(jsonb_agg(jsonb_build_object('day', d, 'n', n, 'done', ok) order by d), '[]'::jsonb) from (
          select (created_at at time zone 'Africa/Cairo')::date d, count(*) n, count(*) filter (where status in ('done', 'paid')) ok from b group by 1) x)));
end $$;

do $$ begin
  revoke all on function admin_bookings(text, uuid, timestamptz, uuid, text, text, date, date, boolean), admin_booking_detail(uuid),
    admin_booking_cancel(uuid, text), admin_booking_report(date, date) from public, anon;
  grant execute on function admin_bookings(text, uuid, timestamptz, uuid, text, text, date, date, boolean), admin_booking_detail(uuid),
    admin_booking_cancel(uuid, text), admin_booking_report(date, date) to authenticated;
end $$;
