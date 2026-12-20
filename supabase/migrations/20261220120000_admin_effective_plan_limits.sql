-- Admin display must use the same effective plan as booking enforcement.
-- shop_plan resolves V2, paid periods, pins, branches and per-shop overrides.
CREATE OR REPLACE FUNCTION public.admin_shops(p_q text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare q text := '%' || trim(coalesce(p_q, '')) || '%';
        q_code text := digits_norm(trim(coalesce(p_q, '')));
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x order by (x->>'deleted_at') is not null, (x->>'created_at') desc) from (
    select jsonb_build_object('id', s.id, 'shop_code', s.shop_code, 'name', s.name, 'slug', s.slug, 'area', s.area, 'is_verified', s.is_verified,
             'everywhere', s.everywhere, 'badge', s.badge,
             'admin_hidden', s.admin_hidden, 'admin_suspended', s.admin_suspended, 'is_open', s.is_open, 'state', sub_state(s.id),
             'featured_until', case when s.featured_until > now() then s.featured_until end,
             'featured_start_day', (s.featured_from at time zone 'Africa/Cairo')::date,
             'featured_end_day', case when s.featured_until > now() then ((s.featured_until - interval '1 microsecond') at time zone 'Africa/Cairo')::date end,
             'featured_order', s.featured_order,
             'plan', (eff.p).name, 'plan_key', (eff.p).key, 'deal_pct', case when su.deal_months_left > 0 then su.deal_pct end, 'deal_months_left', su.deal_months_left, 'main_shop_id', s.main_shop_id,
             'plan_limits', jsonb_build_object('max_staff', (eff.p).max_staff, 'max_chairs', (eff.p).max_chairs, 'monthly_tickets', (eff.p).monthly_tickets),
             'overrides', case when o.shop_id is null then null else jsonb_build_object('max_staff', o.max_staff, 'max_chairs', o.max_chairs,
               'monthly_tickets', o.monthly_tickets, 'reason', o.reason, 'updated_at', o.updated_at) end,
             'owner', p.full_name, 'phone', p.phone,
             -- a real address only: not the phone sign-in or a deleted login; else the recovery e-mail
             'email', coalesce((select lower(to_jsonb(au) ->> 'email') from auth.users au where au.id = s.owner_id
                                  and (to_jsonb(au) ->> 'email') !~* '@(phone|deleted)\.ehlaqly\.app$'),
                               (select r.email from recovery_emails r where r.user_id = s.owner_id)), 'created_at', s.created_at, 'deleted_at', s.deleted_at,
             'rating_avg', s.rating_avg, 'rating_count', s.rating_count,
             'bookings_30d', (select count(*) from tickets t where t.shop_id = s.id and t.source = 'app' and t.created_at > now() - interval '30 days'),
             'used', coalesce(u.tickets, 0), 'limit', (eff.p).monthly_tickets,
             'usage_pct', case when (eff.p).monthly_tickets is null then null
                               else round(coalesce(u.tickets, 0) * 100.0 / (eff.p).monthly_tickets)::int end) as x
    from shops s left join profiles p on p.id = s.owner_id
         left join subscriptions su on su.shop_id = s.id left join lateral (select case when su.plan is not null or s.main_shop_id is not null then public.shop_plan(s.id) else null::public.plans end as p offset 0) eff on true
         left join shop_plan_overrides o on o.shop_id = s.id
         left join shop_usage u on u.shop_id = s.id and u.month = month_key(now())
    where ((q_code ~ '^[0-9]{3,9}$' and s.shop_code = q_code::int) or s.name ilike q or s.area ilike q or coalesce(p.phone, '') ilike q or coalesce(p.full_name, '') ilike q)
      and not is_test_profile(s.owner_id)
    order by s.deleted_at is not null, s.created_at desc limit 200) y), '[]'::jsonb);
end $function$
;
