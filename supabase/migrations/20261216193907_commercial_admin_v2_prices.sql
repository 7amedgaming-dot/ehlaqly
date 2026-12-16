-- Commercial phases 8 and 9 (#501): the admin controls V2 prices, and the advertising share of
-- the full-marketing bundles moves from app code to marketing_offers.
-- No price changes here: the seeded advertising values are the approved ones (1500/3000/10000).

-- Phase 9: the advertising share of each full-marketing bundle, edited with its price.
alter table marketing_offers add column ad_value_egp int
  check (ad_value_egp is null or ad_value_egp between 1 and 1000000);
update marketing_offers set ad_value_egp = case tier when 'START' then 1500 when 'GROWTH' then 3000 when 'PRO' then 10000 end
  where kind = 'bundle';
alter table marketing_offers add constraint marketing_offers_ad_value
  check ((kind = 'bundle') = (ad_value_egp is not null) and coalesce(ad_value_egp, 0) <= price_egp);

-- marketing_offers_list: copied from 20261215212633_marketing_orders.sql, plus ad_value_egp.
create or replace function marketing_offers_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_user();
  return (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'kind', kind, 'tier', tier, 'price_egp', price_egp,
            'duration_days', duration_days, 'ad_value_egp', ad_value_egp) order by sort, key), '[]'::jsonb)
          from marketing_offers where orderable);
end $$;

-- admin_set_marketing_offer: from 20261215212633_marketing_orders.sql, plus the bundle's advertising share.
-- Null keeps the current share; a social package has none.
drop function admin_set_marketing_offer(text, int, boolean);
create function admin_set_marketing_offer(p_key text, p_price_egp int, p_orderable boolean, p_ad_value_egp int default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare f marketing_offers;
begin
  if not platform_can('plans.edit') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_price_egp is null or p_price_egp not between 1 and 1000000 or p_orderable is null then
    raise exception 'السعر مش مظبوط.' using errcode = 'P0001';
  end if;
  select * into f from marketing_offers where key = p_key for update;
  if not found then raise exception 'الباقة مش موجودة.' using errcode = 'P0001'; end if;
  if f.kind = 'social' and p_ad_value_egp is not null then
    raise exception 'باقة إدارة الصفحات مافيهاش إعلانات.' using errcode = 'P0001';
  end if;
  if f.kind = 'bundle' and coalesce(p_ad_value_egp, f.ad_value_egp) not between 1 and p_price_egp then
    raise exception 'قيمة الإعلانات لازم تكون أقل من سعر الباقة أو تساويه.' using errcode = 'P0001';
  end if;
  update marketing_offers set price_egp = p_price_egp, orderable = p_orderable, updated_at = now(),
    ad_value_egp = case when kind = 'bundle' then coalesce(p_ad_value_egp, ad_value_egp) end
  where key = p_key returning * into f;
  return to_jsonb(f);
end $$;

-- Phase 8: V2 prices for the admin. A V2 plan's terms are immutable versions; a new price makes a new
-- version and selects it. Invoices, paid periods and earlier versions keep what they were made with;
-- quotes for enrolled shops follow the new version from now on, like admin_set_plan does for legacy plans.
create function admin_v2_offers() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare rate int := 50;
begin
  if not platform_can('plans.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return jsonb_build_object(
    'enroll_new_shops', (select g.enroll_new_shops from subscription_v2.release_gate g where g.singleton),
    'enrolled_shops', (select count(*) from subscription_v2.shop_enrollments),
    'offers', (select coalesce(jsonb_agg(jsonb_build_object(
        'key', o.plan_key, 'revision', o.revision, 'selected_at', o.selected_at,
        'name', v.snapshot->>'name', 'sort', (v.snapshot->>'sort')::int,
        'egp_month', (v.snapshot->>'usd')::numeric * rate,
        'branch_egp', (v.snapshot->>'branch_usd')::numeric * rate,
        'monthly_tickets', (v.snapshot->>'monthly_tickets')::int,
        'max_staff', (v.snapshot->>'max_staff')::int, 'max_chairs', (v.snapshot->>'max_chairs')::int,
        'included_shops', v.included_shops,
        'shops', (select count(*) from subscription_v2.shop_enrollments e join subscriptions s on s.shop_id = e.shop_id
                  where s.plan = o.plan_key))
        order by (v.snapshot->>'sort')::int, o.plan_key), '[]'::jsonb)
      from subscription_v2.offer_versions o
      join subscription_v2.plan_versions v on v.plan_key = o.plan_key and v.revision = o.revision),
    'addons', (select coalesce(jsonb_agg(jsonb_build_object('quantity', a.quantity, 'egp', a.egp) order by a.quantity), '[]'::jsonb)
      from subscription_v2.quota_addon_options a));
end $$;

create function admin_v2_set_offer_price(p_plan text, p_egp_month int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o subscription_v2.offer_versions; v subscription_v2.plan_versions; rate int := 50; next_rev int;
begin
  if not platform_can('plans.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select * into o from subscription_v2.offer_versions where plan_key = p_plan for update;
  if not found then raise exception 'الباقة دي مش موجودة.' using errcode = 'P0001', hint = 'plan_not_found'; end if;
  if p_egp_month is null or p_egp_month < rate or p_egp_month > 100000 or p_egp_month % rate <> 0 then
    raise exception 'السعر لازم يكون من % لـ 100٬000 جنيه، ومضاعفات %.', rate, rate using errcode = 'P0001', hint = 'bad_price';
  end if;
  select * into v from subscription_v2.plan_versions where plan_key = o.plan_key and revision = o.revision;
  if (v.snapshot->>'usd')::numeric * rate <> p_egp_month then
    select max(revision) + 1 into next_rev from subscription_v2.plan_versions where plan_key = p_plan;
    insert into subscription_v2.plan_versions (plan_key, revision, source_key, state, snapshot, included_shops, annual_months, quota_basis)
    values (v.plan_key, next_rev, v.source_key, v.state, v.snapshot || jsonb_build_object('usd', p_egp_month / rate),
            v.included_shops, v.annual_months, v.quota_basis);
    update subscription_v2.offer_versions set revision = next_rev, selected_at = statement_timestamp() where plan_key = p_plan;
  end if;
  return (select x from jsonb_array_elements(admin_v2_offers()->'offers') x where x->>'key' = p_plan);
end $$;

create function admin_v2_set_addon_price(p_quantity int, p_egp int) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('plans.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_egp is null or p_egp < 50 or p_egp > 100000 or p_egp % 50 <> 0 then
    raise exception 'السعر لازم يكون من 50 لـ 100٬000 جنيه، ومضاعفات 50.' using errcode = 'P0001', hint = 'bad_price';
  end if;
  update subscription_v2.quota_addon_options set egp = p_egp where quantity = p_quantity;
  if not found then raise exception 'الإضافة دي مش موجودة.' using errcode = 'P0001'; end if;
  return jsonb_build_object('quantity', p_quantity, 'egp', p_egp);
end $$;

-- Who changed a V2 price, and from what, goes to the platform audit log.
create trigger platform_audit after insert or update or delete on subscription_v2.offer_versions
  for each row execute function platform_audit_row('always', 'plan_key');
create trigger platform_audit after insert or update or delete on subscription_v2.quota_addon_options
  for each row execute function platform_audit_row('always', 'quantity');

revoke all on function admin_set_marketing_offer(text, int, boolean, int), admin_v2_offers(),
  admin_v2_set_offer_price(text, int), admin_v2_set_addon_price(int, int) from public, anon, authenticated;
grant execute on function admin_set_marketing_offer(text, int, boolean, int), admin_v2_offers(),
  admin_v2_set_offer_price(text, int), admin_v2_set_addon_price(int, int) to authenticated;
