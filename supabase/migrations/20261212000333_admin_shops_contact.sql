-- The admin shop list also gives the owner's e-mail, for the «كلّم صاحب المحل» buttons (owner, 2026-12-09).
-- Copied from the live version in 20261212000331_admin_hide_test_shops.sql; only 'email' is new.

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
             'owner', p.full_name, 'phone', p.phone,
             -- a real address only: not the phone sign-in or a deleted login; else the recovery e-mail
             'email', coalesce((select lower(to_jsonb(au) ->> 'email') from auth.users au where au.id = s.owner_id
                                  and (to_jsonb(au) ->> 'email') !~* '@(phone|deleted)\.ehlaqly\.app$'),
                               (select r.email from recovery_emails r where r.user_id = s.owner_id)), 'created_at', s.created_at, 'deleted_at', s.deleted_at,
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
