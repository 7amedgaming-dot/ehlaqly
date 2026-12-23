-- Booking Rules V4 section 8 (growth): the way of a new shop to its first work, next to the customer's way to a first booking.
-- Live version from 20261223142351_activity_days.sql, plus shop_journey. Grants stay as they are.
create or replace function admin_activity(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  today date := (now() at time zone 'Africa/Cairo')::date;
  since date;
  start_at timestamptz;
  end_at timestamptz;
begin
  if not platform_can('stats') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_from is null or p_to is null or p_from > p_to or p_to > today then
    raise exception 'الفترة غير صالحة.' using errcode = '22023';
  end if;
  select min(day) into since from activity_days;
  start_at := p_from::timestamp at time zone 'Africa/Cairo';
  end_at := (p_to + 1)::timestamp at time zone 'Africa/Cairo';
  return (
    with people as materialized (
      select p.id, p.role, (p.created_at at time zone 'Africa/Cairo')::date as joined, p.created_at
      from profiles p where p.role in ('customer', 'barber') and p.deleted_at is null and not is_test_profile(p.id)
    ),
    active as materialized (
      select p.role, a.user_id, max(a.day) as last_day
      from activity_days a join people p on p.id = a.user_id
      where a.day between p_to - 29 and p_to group by 1, 2
    ),
    live as materialized (
      select s.id, s.is_open, s.created_at, shop_bookable(s.id) as bookable from shops s
      where shop_visible(s.id) and not is_test_shop(s.id)
    ),
    -- the owner or a linked worker used the app
    shop_use as materialized (
      select l.id, (l.created_at at time zone 'Africa/Cairo')::date as joined, max(a.day) as last_day
      from live l join shops s on s.id = l.id
      left join activity_days a on a.day <= today
        and (a.user_id = s.owner_id or a.user_id in (select c.profile_id from chairs c where c.shop_id = l.id))
      group by 1, 2
    ),
    cohort as materialized (select p.id, p.joined, p.created_at from people p where p.role = 'customer' and p.created_at >= start_at and p.created_at < end_at),
    visits as materialized (
      select t.customer_id, coalesce(t.group_id, t.id) as booking, min(t.created_at) as at, bool_or(t.status in ('done', 'paid')) as finished
      from tickets t join people p on p.id = t.customer_id and p.role = 'customer'
      where t.source = 'app' and not is_test_shop(t.shop_id) group by 1, 2
    ),
    new_shops as materialized (
      select s.id, s.is_verified, exists (select 1 from subscriptions b where b.shop_id = s.id and b.plan = 'system') as desk_only,
        exists (select 1 from tickets t where t.shop_id = s.id and t.source = 'app') as booked,
        exists (select 1 from invoices i where i.shop_id = s.id and i.status = 'paid' and i.kind = 'plan' and i.egp > 0) as paid,
        extract(epoch from least(
          (select min(coalesce(t.finished_at, t.created_at)) from tickets t where t.shop_id = s.id and t.status in ('done', 'paid')),
          (select min(r.created_at) from receipts r where r.shop_id = s.id and r.voided_at is null)) - s.created_at) / 86400 as work_days
      from shops s where s.created_at >= start_at and s.created_at < end_at and s.deleted_at is null and not is_test_shop(s.id)
    )
    select jsonb_build_object(
      'since', since,
      'customers', case when since <= p_to then (select jsonb_build_object(
          'day', count(*) filter (where last_day = p_to), 'week', count(*) filter (where last_day > p_to - 7), 'month', count(*))
        from active where role = 'customer') end,
      'barbers', case when since <= p_to then (select jsonb_build_object(
          'day', count(*) filter (where last_day = p_to), 'week', count(*) filter (where last_day > p_to - 7), 'month', count(*))
        from active where role = 'barber') end,
      -- now, whatever the period
      'quiet_customers', case when since <= today - 30 then (select count(*) from people p where p.role = 'customer' and p.joined <= today - 30
        and not exists (select 1 from activity_days a where a.user_id = p.id and a.day > today - 30)) end,
      'shops', (select jsonb_build_object('live', count(*), 'open', count(*) filter (where is_open), 'bookable', count(*) filter (where bookable)) from live)
        || jsonb_build_object(
          'quiet_7', case when since <= today - 7 then (select count(*) from shop_use where joined <= today - 7 and coalesce(last_day <= today - 7, true)) end,
          'quiet_14', case when since <= today - 14 then (select count(*) from shop_use where joined <= today - 14 and coalesce(last_day <= today - 14, true)) end),
      -- only customers whose sign-up and day N are both inside the records, and whose day N is over
      'retention', (select jsonb_agg(jsonb_build_object('day', n, 'of', x.total, 'back', x.back) order by n)
        from unnest(array[1, 7, 30]) n cross join lateral (
          select count(*) as total, count(*) filter (where exists (select 1 from activity_days a where a.user_id = c.id and a.day = c.joined + n)) as back
          from cohort c where c.joined >= since and c.joined + n < today) x),
      'journey', (select jsonb_build_object('joined', count(*),
          'booked', count(*) filter (where exists (select 1 from visits v where v.customer_id = c.id)),
          'finished', count(*) filter (where exists (select 1 from visits v where v.customer_id = c.id and v.finished))) from cohort c),
      -- first work = the first finished turn, from the app or the street, or the first cashier invoice
      'shop_journey', (select jsonb_build_object('joined', count(*), 'approved', count(*) filter (where is_verified),
          'booked_of', count(*) filter (where not desk_only), 'booked', count(*) filter (where booked and not desk_only),
          'worked', count(work_days), 'work_days', round((percentile_cont(0.5) within group (order by work_days))::numeric, 1),
          'paid', count(*) filter (where paid)) from new_shops),
      'rebook', (select jsonb_build_object('of', count(*),
          'back', count(*) filter (where exists (select 1 from visits v where v.customer_id = f.customer_id and v.at > f.at)))
        from (select customer_id, min(at) as at from visits where finished and at >= start_at and at < end_at group by 1) f)
    ));
end $$;
