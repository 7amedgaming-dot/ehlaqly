-- R25.2, Admin 2.0 §19: the admin sees where new shops came from (shops.signup_source, saved since 20261218001225).
-- admin_signup_sources: new shops of a Cairo date range per source and campaign, counted like admin_stats
-- (shops_new, shops_live, shops_paying). admin_shop_detail: live version 20261214052730, plus signup_source.

create function admin_signup_sources(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('stats') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_from is null or p_to is null or p_from > p_to then raise exception 'الفترة غير صالحة.' using errcode = '22023'; end if;
  return coalesce((select jsonb_agg(to_jsonb(x) order by x.shops desc, x.source nulls last, x.campaign nulls first) from (
    select lower(coalesce(s.signup_source ->> 'utm_source', s.signup_source ->> 'ref')) as source,
           lower(s.signup_source ->> 'utm_campaign') as campaign,
           count(*) as shops,
           count(*) filter (where s.is_verified and sub_state(s.id) in ('trial', 'active', 'grace')) as live,
           count(*) filter (where exists (select 1 from subscriptions su where su.shop_id = s.id and su.status = 'active' and su.period_end > now())) as paying
    from shops s
    where s.created_at >= p_from::timestamp at time zone 'Africa/Cairo'
      and s.created_at < (p_to + 1)::timestamp at time zone 'Africa/Cairo'
      and s.deleted_at is null and not is_test_shop(s.id)
    group by 1, 2 order by 3 desc limit 50) x), '[]'::jsonb);
end $$;
revoke all on function admin_signup_sources(date, date) from public, anon;
grant execute on function admin_signup_sources(date, date) to authenticated;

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
    'signup_source', s.signup_source,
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
