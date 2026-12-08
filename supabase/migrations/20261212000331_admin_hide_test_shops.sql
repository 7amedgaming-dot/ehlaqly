-- The admin dashboard leaves out the team's test data (owner's decision, 2026-12-08): the numbers («admin_stats»)
-- and the shop list («admin_shops») skip the test accounts on 0159999xxxx (scripts/seed-dev.cjs) and their shops,
-- bookings and plan invoices.
-- admin_stats: live version 20261212000221_platform_roles_mfa_audit.sql; admin_shops: 20261212000308_shop_plan_overrides.sql.

-- Internal: a test account is one whose phone is on 0159999xxxx (local or E.164). A deleted profile has no phone.
create or replace function is_test_profile(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles p where p.id = p_user and (p.phone like '0159999%' or p.phone like '+20159999%'));
$$;

-- Internal: a test shop is one a test account owns.
create or replace function is_test_shop(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from shops s where s.id = p_shop and is_test_profile(s.owner_id));
$$;

create or replace function admin_stats(p_days int default 14) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d int := least(greatest(coalesce(p_days, 14), 1), 90); since timestamptz;
begin
  if not platform_can('stats') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  since := now() - make_interval(days => d);
  return jsonb_build_object(
    'days', d,
    'shops', (select count(*) from shops s where deleted_at is null and not is_test_shop(s.id)),
    'shops_live', (select count(*) from shops s where s.is_verified and sub_state(s.id) in ('trial', 'active', 'grace') and not is_test_shop(s.id)),
    'shops_pending', (select count(*) from shops s where not is_verified and deleted_at is null and not is_test_shop(s.id)),
    'shops_trial', (select count(*) from subscriptions su join shops s on s.id = su.shop_id
                    where su.status = 'trial' and su.trial_ends_at > now() and s.deleted_at is null and not is_test_shop(s.id)),
    'shops_paying', (select count(*) from subscriptions su where status = 'active' and period_end > now() and not is_test_shop(su.shop_id)),
    'shops_new', (select count(*) from shops s where created_at > since and deleted_at is null and not is_test_shop(s.id)),
    'customers', (select count(*) from profiles p where role = 'customer' and deleted_at is null and not is_test_profile(p.id)),
    'customers_new', (select count(*) from profiles p where role = 'customer' and created_at > since and deleted_at is null and not is_test_profile(p.id)),
    'bookings', (select count(*) from tickets t where source = 'app' and created_at > since and not is_test_shop(t.shop_id)),
    'accepted', (select count(*) from tickets t where source = 'app' and created_at > since and status in ('booked', 'queued', 'called', 'serving', 'done', 'paid', 'no_show') and not is_test_shop(t.shop_id)),
    'rejected', (select count(*) from tickets t where source = 'app' and created_at > since and status in ('rejected', 'expired') and not is_test_shop(t.shop_id)),
    'finished', (select count(*) from tickets t where created_at > since and status in ('done', 'paid') and not is_test_shop(t.shop_id)),
    'no_shows', (select count(*) from tickets t where created_at > since and status = 'no_show' and not is_test_shop(t.shop_id)),
    'home_requests', (select count(*) from home_requests where created_at > since),
    'revenue_month_egp', (select coalesce(sum(egp), 0) from invoices i where status = 'paid' and settled_at >= date_trunc('month', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo' and not is_test_shop(i.shop_id)),
    'revenue_period_egp', (select coalesce(sum(egp), 0) from invoices i where status = 'paid' and settled_at > since and not is_test_shop(i.shop_id)),
    'payments_waiting', (select count(*) from invoices i where status = 'pending' and submitted_at is not null and not is_test_shop(i.shop_id)),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'bookings', b, 'finished', f) order by day) from (
        select (created_at at time zone 'Africa/Cairo')::date as day, count(*) filter (where source = 'app') as b,
               count(*) filter (where status in ('done', 'paid')) as f
        from tickets t where created_at > since and not is_test_shop(t.shop_id) group by 1) x), '[]'::jsonb),
    'by_area', coalesce((select jsonb_agg(jsonb_build_object('area', area, 'n', n) order by n desc) from (
        select coalesce(nullif(split_part(area, '،', 1), ''), 'من غير منطقة') as area, count(*) as n from shops s
        where is_verified and not is_test_shop(s.id) group by 1 order by 2 desc limit 10) x), '[]'::jsonb)
  );
end $$;

create or replace function admin_shops(p_q text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := '%' || trim(coalesce(p_q, '')) || '%';
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x order by (x->>'deleted_at') is not null, (x->>'created_at') desc) from (
    select jsonb_build_object('id', s.id, 'name', s.name, 'slug', s.slug, 'area', s.area, 'is_verified', s.is_verified,
             'everywhere', s.everywhere, 'badge', s.badge,
             'admin_hidden', s.admin_hidden, 'admin_suspended', s.admin_suspended, 'is_open', s.is_open, 'state', sub_state(s.id),
             'featured_until', case when s.featured_until > now() then s.featured_until end,
             'featured_start_day', (s.featured_from at time zone 'Africa/Cairo')::date,
             'featured_end_day', case when s.featured_until > now() then ((s.featured_until - interval '1 microsecond') at time zone 'Africa/Cairo')::date end,
             'featured_order', s.featured_order,
             'plan', pl.name, 'plan_key', su.plan, 'main_shop_id', s.main_shop_id,
             'plan_limits', jsonb_build_object('max_staff', pl.max_staff, 'max_chairs', pl.max_chairs, 'monthly_tickets', pl.monthly_tickets),
             'overrides', case when o.shop_id is null then null else jsonb_build_object('max_staff', o.max_staff, 'max_chairs', o.max_chairs,
               'monthly_tickets', o.monthly_tickets, 'reason', o.reason, 'updated_at', o.updated_at) end,
             'owner', p.full_name, 'phone', p.phone, 'created_at', s.created_at, 'deleted_at', s.deleted_at,
             'rating_avg', s.rating_avg, 'rating_count', s.rating_count,
             'bookings_30d', (select count(*) from tickets t where t.shop_id = s.id and t.source = 'app' and t.created_at > now() - interval '30 days'),
             'used', coalesce(u.tickets, 0), 'limit', coalesce(o.monthly_tickets, pl.monthly_tickets),
             'usage_pct', case when coalesce(o.monthly_tickets, pl.monthly_tickets) is null then null
                               else round(coalesce(u.tickets, 0) * 100.0 / coalesce(o.monthly_tickets, pl.monthly_tickets))::int end) as x
    from shops s left join profiles p on p.id = s.owner_id
         left join subscriptions su on su.shop_id = s.id left join plans pl on pl.key = su.plan
         left join shop_plan_overrides o on o.shop_id = s.id
         left join shop_usage u on u.shop_id = s.id and u.month = month_key(now())
    where (s.name ilike q or s.area ilike q or coalesce(p.phone, '') ilike q or coalesce(p.full_name, '') ilike q)
      and not is_test_profile(s.owner_id)
    order by s.deleted_at is not null, s.created_at desc limit 200) y), '[]'::jsonb);
end $$;

do $$ begin
  revoke all on function is_test_profile(uuid), is_test_shop(uuid) from public, anon, authenticated;
end $$;
