-- Subscription V2 for new shops only (#501): choosing a plan during the free trial.
-- shop_choose_tier read the active plans row, so an enrolled trial shop could not pick
-- startup/plus (inactive rows) and got legacy terms for shared keys (start/pro).
-- An enrolled shop now chooses among the selected offers; legacy shops are unchanged.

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
