-- Subscription V2 for new shops only (#501): choosing a plan during the free trial.
-- shop_choose_tier read the active plans row, so an enrolled trial shop could not pick
-- startup/plus (inactive rows) and got legacy terms for shared keys (start/pro).
-- An enrolled shop now chooses among the selected offers; legacy shops are unchanged.
-- my_shops showed tier, mode, limit and auto-accept from the plans row; it now uses
-- plan_for_shop, which equals the plans row (plus overrides) for legacy shops.

-- public.shop_choose_tier: copied from 20261212000127_plans_v2_system_tier.sql
create or replace function shop_choose_tier(p_shop uuid, p_plan text) returns void
language plpgsql security definer set search_path = public as $$
declare pl plans;
begin
  perform require_owner(p_shop);
  if subscription_v2.is_v2_shop(p_shop) then
    pl := subscription_v2.offer_plan(p_plan);   -- the selected offer, never the legacy row
  else
    select * into pl from plans where key = p_plan and active;
  end if;
  if pl.key is null then raise exception 'الفئة دي مش موجودة.' using errcode = 'P0001'; end if;
  if not exists (select 1 from subscriptions where shop_id = p_shop and status = 'trial') then
    raise exception 'غيّر الفئة من «الاشتراك» عشان تدفع الفرق.' using errcode = 'P0001';
  end if;
  if not pl.public_offer then
    raise exception '%', format('باقة «%s» مش ضمن التجربة المجانية. اشترك فيها من «الاشتراك».', pl.name)
      using errcode = 'P0001', hint = 'plan_limit';
  end if;
  update subscriptions set plan = pl.key, updated_at = now() where shop_id = p_shop;
  update shops set auto_advance = (pl.mode = 'system'), auto_accept = case when pl.mode = 'simple' then false else auto_accept end
    where id = p_shop;
end $$;

-- public.my_shops: copied from 20261212000308_shop_plan_overrides.sql
create or replace function my_shops() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name, 'is_verified', s.is_verified,
                                               'is_open', s.is_open, 'owner', s.owner_id = auth.uid(), 'state', sub_state(s.id),
                                               'plan', su.plan, 'tier', pl.tier, 'mode', pl.mode, 'plan_name', pl.name,
                                               'limit', coalesce(o.monthly_tickets, pl.monthly_tickets), 'auto_accept', (s.auto_accept and 'auto_accept' = any(pl.features)),
                                               'home_service', s.home_service, 'home_radius_km', s.home_radius_km,
                                               'used', coalesce((select tickets from shop_usage where shop_id = s.id and month = month_key(now())), 0),
                                               'main_shop_id', s.main_shop_id, 'branch_status', s.branch_status)
                            order by s.main_shop_id is not null, s.created_at), '[]'::jsonb)
  from shops s
  cross join lateral effective_subscription(s.id, now()) su
  -- the shop's own terms (V2 offer or paid version when enrolled; the plans row otherwise)
  left join lateral (select * from plan_for_shop(s.id, su.plan)) pl on true
  left join shop_plan_overrides o on o.shop_id = s.id
  where s.owner_id = auth.uid() or exists (select 1 from chairs c where c.shop_id = s.id and c.profile_id = auth.uid())
$$;
