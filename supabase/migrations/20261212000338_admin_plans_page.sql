-- Admin 2.0 §11 (owner, 2026-12-09): the plans page.
-- Adds to each plan an admin-written description (shown on the sign-up cards instead of the built-in line) and
-- «hide from sign-up» (new barbers stop seeing it; shops already on it keep it and its terms). The admin can rename
-- a plan (the key never changes), reorder plans, and read every change to prices and limits from the audit log,
-- which already records each write to plans. No price or limit is changed here.

alter table plans add column if not exists description text check (description is null or char_length(description) <= 300);
alter table plans add column if not exists signup_hidden boolean not null default false;

-- live version: 20261212000230_plan_features_entitlements.sql; adds description, sign-up visibility and order.
create or replace function admin_plans() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('plans.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('key', p.key, 'name', p.name, 'tier', p.tier, 'active', p.active,
            'egp_month', (plan_quote(p.key, 'month')->>'egp')::int, 'egp_per_usd', (plan_quote(p.key, 'month')->>'egp_per_usd')::numeric,
            'monthly_tickets', p.monthly_tickets, 'discount_pct', p.discount_pct,
            'max_staff', p.max_staff, 'max_chairs', p.max_chairs, 'features', to_jsonb(p.features), 'color', p.color,
            'description', p.description, 'signup_hidden', p.signup_hidden, 'public_offer', p.public_offer, 'sort', p.sort) order by p.sort), '[]'::jsonb)
          from plans p where p.active);
end $$;

-- live version: 20261212000230_plan_features_entitlements.sql; adds description and sign-up visibility.
create or replace function plans_public(p_shop uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', p.key, 'name', p.name, 'name_en', p.name_en, 'icon', p.icon,
           'tier', p.tier, 'mode', p.mode, 'monthly_tickets', p.monthly_tickets,
           'max_staff', p.max_staff, 'max_chairs', p.max_chairs,
           'public_listing', p.public_listing, 'public_offer', p.public_offer, 'referral_rewards', p.referral_rewards,
           'features', to_jsonb(p.features), 'color', p.color,
           'description', p.description, 'signup_hidden', p.signup_hidden,
           'month', case when p_shop is not null and is_shop_owner(p_shop) then plan_quote_for(p_shop, p.key, 'month') else plan_quote(p.key, 'month') end,
           'year', plan_quote(p.key, 'year')) order by p.sort), '[]'::jsonb)
  from plans p where p.active
$$;

/** Admin: a plan's shown name, description and whether new barbers see it at sign-up. */
create or replace function admin_set_plan_details(p_plan text, p_name text, p_description text, p_signup_hidden boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare nm text := btrim(coalesce(p_name, '')); ds text := nullif(btrim(coalesce(p_description, '')), '');
begin
  if not platform_can('plans.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if not exists (select 1 from plans where key = p_plan and active) then raise exception 'الباقة دي مش موجودة.' using errcode = 'P0001'; end if;
  if char_length(nm) not between 2 and 30 then raise exception 'اسم الباقة من 2 لـ 30 حرف.' using errcode = 'P0001'; end if;
  if char_length(coalesce(ds, '')) > 300 then raise exception 'الوصف 300 حرف بالكتير.' using errcode = 'P0001'; end if;
  if coalesce(p_signup_hidden, false) and not exists (select 1 from plans
       where active and public_offer and not signup_hidden and key <> p_plan) then
    raise exception 'لازم تفضل باقة واحدة على الأقل ظاهرة في التسجيل.' using errcode = 'P0001', hint = 'last_signup_plan';
  end if;
  update plans set name = nm, description = ds, signup_hidden = coalesce(p_signup_hidden, false) where key = p_plan;
  return (select x from jsonb_array_elements(admin_plans()) x where x->>'key' = p_plan);
end $$;

/** Admin: the order plans show in, as the full list of active plan keys, first to last. */
create or replace function admin_set_plan_order(p_keys text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('plans.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if coalesce(cardinality(p_keys), 0) <> (select count(*) from plans where active)
     or (select count(distinct k) from unnest(p_keys) k) <> cardinality(p_keys)
     or exists (select 1 from unnest(p_keys) k where not exists (select 1 from plans where key = k and active)) then
    raise exception 'رتّب كل الباقات مرة واحدة بس.' using errcode = 'P0001';
  end if;
  update plans p set sort = o.n from unnest(p_keys) with ordinality o(k, n) where p.key = o.k and p.sort is distinct from o.n;
  return admin_plans();
end $$;

/** Admin: who changed what on a plan and when (prices, limits, name, features, visibility), newest first. */
create or replace function admin_plan_changes(p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('plans.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return coalesce((select jsonb_agg(x order by x.at desc) from (
    select a.at, a.target_id as plan, pr.full_name as by_name,
           -- a price shows in pounds at today's fixed rate (plan_quote), never as the stored dollar amount
           (select jsonb_object_agg(case k when 'usd' then 'egp' else k end,
                     case k when 'usd' then jsonb_build_array(
                         ((a.before ->> 'usd')::numeric * (plan_quote(a.target_id, 'month') ->> 'egp_per_usd')::numeric)::int,
                         ((a.after ->> 'usd')::numeric * (plan_quote(a.target_id, 'month') ->> 'egp_per_usd')::numeric)::int)
                     else jsonb_build_array(a.before -> k, a.after -> k) end)
              from unnest(array['name', 'usd', 'monthly_tickets', 'discount_pct', 'max_staff', 'max_chairs', 'features',
                                'signup_hidden', 'description', 'active']) k
              where a.before -> k is distinct from a.after -> k) as changes
    from platform_audit_log a left join profiles pr on pr.id = a.actor
    where a.target_table = 'plans' and a.action = 'update'
      and exists (select 1 from unnest(array['name', 'usd', 'monthly_tickets', 'discount_pct', 'max_staff', 'max_chairs', 'features',
                                             'signup_hidden', 'description', 'active']) k
                  where a.before -> k is distinct from a.after -> k)
    order by a.at desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) x), '[]'::jsonb);
end $$;

do $$ begin
  revoke all on function admin_set_plan_details(text, text, text, boolean), admin_set_plan_order(text[]), admin_plan_changes(int) from public, anon;
  grant execute on function admin_set_plan_details(text, text, text, boolean), admin_set_plan_order(text[]), admin_plan_changes(int) to authenticated;
end $$;
