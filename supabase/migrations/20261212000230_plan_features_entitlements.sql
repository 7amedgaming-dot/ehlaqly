-- Phase 02 of the owner's master plan: one server-side entitlements system (R5.8), Basic's limits (R5.5) and
-- plan colours (R5.11).
--
-- Every plan lists what it opens in plans.features. The admin changes the list («أسعار الباقات») and every rule
-- follows, in the database and on the desk:
--   requests     platform booking requests on the phone (and the request log)
--   stats        the day / month numbers
--   auto_accept  bookings may join the queue without the barber's tap (R10.6)
--   pos          the cashier, invoices, products / drinks and the customer book (the old «system tier» bundle)
--   queue        chairs and the live queue
--   accounts     cash boxes, ledger, suppliers
--   reports      the reports screen
--   money        any book-keeping: expenses and manual receipts
--   staff        workers beyond the owner
--   stock        products and drinks with stock
--   customers    the customer book (CRM)
--   custom       «تخصيص»: the shop's own look, sections and invoice line
--   branches     more than one branch (phase 12)
-- require_tier(shop, 2 | 1), already called by about 50 functions and triggers, now reads this list: tier 2 means
-- «has pos», tier 1 means «has custom». So the plan table, not the tier number, decides.
-- Basic («الأساسي», key start) gets only requests and stats (R5.5): no money system, no stock, no chair / queue
-- screens, and one linked person (the owner): no staff. Its chair count stays open because appointment slots are
-- capped by chairs: a Basic shop with three barbers still takes three bookings at the same time.
-- Rows Basic shops made before stay (nothing is deleted); only new ones are refused.

alter table plans add column if not exists features text[] not null default '{}';
alter table plans add column if not exists color text check (color is null or color ~ '^#[0-9A-Fa-f]{6}$');

create or replace function plan_feature_keys() returns text[]
language sql immutable as $$
  select array['requests', 'stats', 'auto_accept', 'pos', 'queue', 'accounts', 'reports', 'money', 'staff', 'stock',
               'customers', 'custom', 'branches']
$$;

alter table plans drop constraint if exists plans_features_known;
alter table plans add constraint plans_features_known check (features <@ plan_feature_keys());

update plans set features = array['pos', 'queue', 'accounts', 'reports', 'money', 'staff', 'stock', 'customers'],
  color = '#475467' where key = 'system';
update plans set features = array['requests', 'stats'], color = '#2E7D4F', max_staff = 1 where key = 'start';
update plans set features = array['requests', 'stats', 'auto_accept', 'pos', 'queue', 'accounts', 'reports', 'money', 'staff',
  'stock', 'customers'], color = '#0B5BD3' where key in ('pro', 'salon');
update plans set features = array['requests', 'stats', 'auto_accept', 'pos', 'queue', 'accounts', 'reports', 'money', 'staff',
  'stock', 'customers', 'custom', 'branches'], color = '#7A4CC2' where key = 'chain';

-- ============================================================ the one check
/** Does the shop's plan open this feature? (A shop with no subscription is on Basic, like shop_plan.) */
create or replace function shop_has(p_shop uuid, p_feature text) returns boolean
language sql stable security definer set search_path = public as $$
  select p_feature = any ((shop_plan(p_shop)).features)
$$;

/** Refuses unless the plan opens the feature; the admin team may always. Hint plan_feature: the desk offers an upgrade. */
create or replace function require_feature(p_shop uuid, p_feature text) returns void
language plpgsql stable security definer set search_path = public as $$
declare up text;
begin
  if is_admin() or shop_has(p_shop, p_feature) then return; end if;
  select coalesce(name, key) into up from plans where active and public_offer and p_feature = any (features) order by sort limit 1;
  raise exception '%', case when up is null then 'الميزة دي مش في باقتك.'
                            else format('الميزة دي في باقة «%s» وأعلى. رقّي باقتك من «الاشتراك».', up) end
    using errcode = 'P0001', hint = 'plan_feature';
end $$;

-- live version: 20261211100000_tier_desks.sql. The tier number now maps to features, so the plans table decides.
create or replace function require_tier(p_shop uuid, p_tier int) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_feature(p_shop, case when p_tier = 1 then 'custom' else 'pos' end);
end $$;

/** The desk's view of the plan: what it opens and its limits (staff only; the server checks again on every call). */
create or replace function shop_entitlements(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p plans;
begin
  perform require_staff(p_shop);
  p := shop_plan(p_shop);
  return jsonb_build_object('plan', p.key, 'features', to_jsonb(p.features), 'color', p.color,
    'max_staff', p.max_staff, 'max_chairs', p.max_chairs, 'monthly_tickets', p.monthly_tickets);
end $$;

-- ============================================================ Basic: no money system (R5.5)
-- Guarded where rows are made, so every path (RPC or not) is covered without copying the RPCs.
create or replace function money_guard() returns trigger language plpgsql as $$
begin
  perform require_feature(new.shop_id, 'money');
  return new;
end $$;
drop trigger if exists shop_expenses_money on shop_expenses;
create trigger shop_expenses_money before insert on shop_expenses for each row execute function money_guard();
drop trigger if exists receipts_money on receipts;
create trigger receipts_money before insert on receipts for each row execute function money_guard();

-- live version: 20261118000000_tiers.sql. Auto-accept needs the plan's auto_accept (R10.6).
create or replace function shop_set_auto_accept(p_shop uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  if coalesce(p_on, false) then perform require_feature(p_shop, 'auto_accept'); end if;
  update shops set auto_accept = coalesce(p_on, false) where id = p_shop;
end $$;

-- A shop that moves to a plan without auto-accept stops auto-accepting at once (Basic is manual only).
create or replace function subscriptions_auto_accept_off() returns trigger language plpgsql as $$
begin
  if not shop_has(new.shop_id, 'auto_accept') then update shops set auto_accept = false where id = new.shop_id and auto_accept; end if;
  return new;
end $$;
drop trigger if exists subscriptions_auto_accept on subscriptions;
create trigger subscriptions_auto_accept after insert or update of plan on subscriptions
  for each row execute function subscriptions_auto_accept_off();
update shops s set auto_accept = false where auto_accept and not shop_has(s.id, 'auto_accept');

-- ============================================================ admin: features and colour per plan
-- live version: 20261212000221_platform_roles_mfa_audit.sql; adds features and colour.
create or replace function admin_plans() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('plans.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('key', p.key, 'name', p.name, 'tier', p.tier, 'active', p.active,
            'egp_month', (plan_quote(p.key, 'month')->>'egp')::int, 'egp_per_usd', (plan_quote(p.key, 'month')->>'egp_per_usd')::numeric,
            'monthly_tickets', p.monthly_tickets, 'discount_pct', p.discount_pct,
            'max_staff', p.max_staff, 'max_chairs', p.max_chairs, 'features', to_jsonb(p.features), 'color', p.color) order by p.sort), '[]'::jsonb)
          from plans p where p.active);
end $$;

/** Admin: what a plan opens and its colour. Every desk and every server check follows at once. */
create or replace function admin_set_plan_features(p_plan text, p_features text[], p_color text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare f text[] := array(select distinct x from unnest(coalesce(p_features, '{}')) x order by 1);
begin
  if not platform_can('plans.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if not exists (select 1 from plans where key = p_plan and active) then raise exception 'الباقة دي مش موجودة.' using errcode = 'P0001'; end if;
  if not f <@ plan_feature_keys() then raise exception 'فيه ميزة مش معروفة.' using errcode = 'P0001'; end if;
  if p_color is not null and p_color !~ '^#[0-9A-Fa-f]{6}$' then raise exception 'اللون لازم يكون زي #0B5BD3.' using errcode = 'P0001'; end if;
  update plans set features = f, color = coalesce(p_color, color) where key = p_plan;
  update shops s set auto_accept = false where auto_accept and not shop_has(s.id, 'auto_accept');
  return (select x from jsonb_array_elements(admin_plans()) x where x->>'key' = p_plan);
end $$;

-- live version: 20261212000127_plans_v2_system_tier.sql; adds features and colour for the screens.
create or replace function plans_public(p_shop uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', p.key, 'name', p.name, 'name_en', p.name_en, 'icon', p.icon,
           'tier', p.tier, 'mode', p.mode, 'monthly_tickets', p.monthly_tickets,
           'max_staff', p.max_staff, 'max_chairs', p.max_chairs,
           'public_listing', p.public_listing, 'public_offer', p.public_offer, 'referral_rewards', p.referral_rewards,
           'features', to_jsonb(p.features), 'color', p.color,
           'month', case when p_shop is not null and is_shop_owner(p_shop) then plan_quote_for(p_shop, p.key, 'month') else plan_quote(p.key, 'month') end,
           'year', plan_quote(p.key, 'year')) order by p.sort), '[]'::jsonb)
  from plans p where p.active
$$;

do $$
begin
  revoke all on function money_guard() from public, anon, authenticated;
  revoke all on function subscriptions_auto_accept_off() from public, anon, authenticated;
  revoke all on function require_feature(uuid, text) from public, anon, authenticated;
  revoke all on function shop_has(uuid, text) from public, anon, authenticated;
  grant execute on function shop_entitlements(uuid) to authenticated;
  grant execute on function admin_set_plan_features(text, text[], text) to authenticated;
end $$;
