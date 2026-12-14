-- A3.10 part 1: platform money apart from shop sales, expected apart from collected.
-- Copied from 20261214214732_admin_stats_date_ranges.sql (latest admin_stats(date,date)); admin_stats(int) untouched.
-- New keys (current and previous window): platform_collected_egp (paid plan invoices settled in the window),
-- platform_expected_egp (plan invoices issued in the window and still pending), platform_waiting_egp (of those, proof sent),
-- shop_sales_egp (shops' own cashier receipts, net of returns, never platform revenue). Also 'bucket' (day/week/month),
-- and «all time» buckets start at the first real shop/ticket. home_requests stays in the data for history; the UI hides it.
create or replace function admin_stats(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  span int;
  start_at timestamptz;
  end_at timestamptz;
  prior_start timestamptz;
  prior_end timestamptz;
  result jsonb;
  current_metrics jsonb;
  previous_metrics jsonb;
  bucket_unit text;
  bucket_step interval;
  bucket_from date;
  bucket_to date;
  first_day date;
begin
  if not platform_can('stats') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_from is null or p_to is null or p_from > p_to
     or p_to > (now() at time zone 'Africa/Cairo')::date then
    raise exception 'الفترة غير صالحة.' using errcode = '22023';
  end if;
  span := p_to - p_from + 1;
  start_at := p_from::timestamp at time zone 'Africa/Cairo';
  end_at := (p_to + 1)::timestamp at time zone 'Africa/Cairo';
  prior_start := (p_from - span)::timestamp at time zone 'Africa/Cairo';
  prior_end := start_at;
  bucket_unit := case when span <= 45 then 'day' when span <= 366 then 'week' else 'month' end;
  bucket_step := case bucket_unit when 'day' then interval '1 day' when 'week' then interval '1 week' else interval '1 month' end;
  bucket_from := case bucket_unit when 'day' then p_from when 'week' then date_trunc('week', p_from)::date else date_trunc('month', p_from)::date end;
  bucket_to := case bucket_unit when 'day' then p_to when 'week' then date_trunc('week', p_to)::date else date_trunc('month', p_to)::date end;
  -- «كل الوقت» starts in 1900: draw buckets only from the first real record, not 1,500 empty months.
  select least((select min(created_at) from shops), (select min(created_at) from tickets)) at time zone 'Africa/Cairo'
    into first_day;
  if first_day is not null and first_day > bucket_from then
    bucket_from := case bucket_unit when 'day' then first_day when 'week' then date_trunc('week', first_day)::date else date_trunc('month', first_day)::date end;
    if bucket_from > bucket_to then bucket_from := bucket_to; end if;
  end if;

  -- Preserve the established snapshot metrics and replace the range-dependent fields below.
  result := admin_stats(least(span, 90));
  select jsonb_build_object(
    'shops_new', (select count(*) from shops s where s.created_at >= start_at and s.created_at < end_at and s.deleted_at is null and not is_test_shop(s.id)),
    'customers_new', (select count(*) from profiles p where p.role = 'customer' and p.created_at >= start_at and p.created_at < end_at and p.deleted_at is null and not is_test_profile(p.id)),
    'bookings', (select count(*) from tickets t where t.source = 'app' and t.created_at >= start_at and t.created_at < end_at and not is_test_shop(t.shop_id)),
    'accepted', (select count(*) from tickets t where t.source = 'app' and t.created_at >= start_at and t.created_at < end_at and t.status in ('booked','queued','called','serving','done','paid','no_show') and not is_test_shop(t.shop_id)),
    'rejected', (select count(*) from tickets t where t.source = 'app' and t.created_at >= start_at and t.created_at < end_at and t.status in ('rejected','expired') and not is_test_shop(t.shop_id)),
    'finished', (select count(*) from tickets t where t.created_at >= start_at and t.created_at < end_at and t.status in ('done','paid') and not is_test_shop(t.shop_id)),
    'no_shows', (select count(*) from tickets t where t.created_at >= start_at and t.created_at < end_at and t.status = 'no_show' and not is_test_shop(t.shop_id)),
    'home_requests', (select count(*) from home_requests h where h.created_at >= start_at and h.created_at < end_at),
    'revenue_period_egp', (select coalesce(sum(i.egp),0) from invoices i where i.status = 'paid' and i.settled_at >= start_at and i.settled_at < end_at and not is_test_shop(i.shop_id)),
    'platform_collected_egp', (select coalesce(sum(i.egp),0) from invoices i where i.status = 'paid' and i.settled_at >= start_at and i.settled_at < end_at and not is_test_shop(i.shop_id)),
    'platform_expected_egp', (select coalesce(sum(i.egp),0) from invoices i where i.status = 'pending' and i.created_at >= start_at and i.created_at < end_at and not is_test_shop(i.shop_id)),
    'platform_waiting_egp', (select coalesce(sum(i.egp),0) from invoices i where i.status = 'pending' and i.submitted_at is not null and i.created_at >= start_at and i.created_at < end_at and not is_test_shop(i.shop_id)),
    'shop_sales_egp', (select coalesce(sum(r.total),0) from receipts r where r.voided_at is null and r.created_at >= start_at and r.created_at < end_at and not is_test_shop(r.shop_id))
  ) into current_metrics;
  select jsonb_build_object(
    'shops_new', (select count(*) from shops s where s.created_at >= prior_start and s.created_at < prior_end and s.deleted_at is null and not is_test_shop(s.id)),
    'customers_new', (select count(*) from profiles p where p.role = 'customer' and p.created_at >= prior_start and p.created_at < prior_end and p.deleted_at is null and not is_test_profile(p.id)),
    'bookings', (select count(*) from tickets t where t.source = 'app' and t.created_at >= prior_start and t.created_at < prior_end and not is_test_shop(t.shop_id)),
    'accepted', (select count(*) from tickets t where t.source = 'app' and t.created_at >= prior_start and t.created_at < prior_end and t.status in ('booked','queued','called','serving','done','paid','no_show') and not is_test_shop(t.shop_id)),
    'rejected', (select count(*) from tickets t where t.source = 'app' and t.created_at >= prior_start and t.created_at < prior_end and t.status in ('rejected','expired') and not is_test_shop(t.shop_id)),
    'finished', (select count(*) from tickets t where t.created_at >= prior_start and t.created_at < prior_end and t.status in ('done','paid') and not is_test_shop(t.shop_id)),
    'no_shows', (select count(*) from tickets t where t.created_at >= prior_start and t.created_at < prior_end and t.status = 'no_show' and not is_test_shop(t.shop_id)),
    'home_requests', (select count(*) from home_requests h where h.created_at >= prior_start and h.created_at < prior_end),
    'revenue_period_egp', (select coalesce(sum(i.egp),0) from invoices i where i.status = 'paid' and i.settled_at >= prior_start and i.settled_at < prior_end and not is_test_shop(i.shop_id)),
    'platform_collected_egp', (select coalesce(sum(i.egp),0) from invoices i where i.status = 'paid' and i.settled_at >= prior_start and i.settled_at < prior_end and not is_test_shop(i.shop_id)),
    'platform_expected_egp', (select coalesce(sum(i.egp),0) from invoices i where i.status = 'pending' and i.created_at >= prior_start and i.created_at < prior_end and not is_test_shop(i.shop_id)),
    'platform_waiting_egp', (select coalesce(sum(i.egp),0) from invoices i where i.status = 'pending' and i.submitted_at is not null and i.created_at >= prior_start and i.created_at < prior_end and not is_test_shop(i.shop_id)),
    'shop_sales_egp', (select coalesce(sum(r.total),0) from receipts r where r.voided_at is null and r.created_at >= prior_start and r.created_at < prior_end and not is_test_shop(r.shop_id))
  ) into previous_metrics;

  result := result || current_metrics || jsonb_build_object(
    'days', span, 'bucket', bucket_unit, 'from', p_from, 'to', p_to, 'previous', previous_metrics,
    'by_period', coalesce((select jsonb_agg(jsonb_build_object('period', bucket, 'day', bucket, 'bookings', bookings, 'finished', finished) order by bucket)
      from (select gs.bucket::date as bucket,
                   count(t.id) filter (where t.source = 'app') as bookings,
                   count(t.id) filter (where t.status in ('done','paid')) as finished
            from generate_series(bucket_from::timestamp, bucket_to::timestamp, bucket_step) gs(bucket)
            left join tickets t on t.created_at >= start_at and t.created_at < end_at and not is_test_shop(t.shop_id)
              and case bucket_unit when 'day' then (t.created_at at time zone 'Africa/Cairo')::date
                    when 'week' then date_trunc('week', t.created_at at time zone 'Africa/Cairo')::date
                    else date_trunc('month', t.created_at at time zone 'Africa/Cairo')::date end = gs.bucket::date
            group by gs.bucket) grouped), '[]'::jsonb)
  );
  result := jsonb_set(result, '{by_day}', result->'by_period', true);
  return result;
end $$;

revoke all on function admin_stats(date, date) from public, anon;
grant execute on function admin_stats(date, date) to authenticated;
