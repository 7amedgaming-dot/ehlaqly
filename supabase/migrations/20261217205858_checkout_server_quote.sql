-- R19. Keep the checkout calculation shared. Only the order locks a coupon.
create function subscription_v2.checkout_amount(p_shop uuid, p_plan text, p_cycle text, p_coupon text, q jsonb, p_lock boolean,
  out egp int, out usd int, out deal int, out code text, out pct int, out amount int, out months int, out refs int)
language plpgsql set search_path = public, pg_temp as $$
declare c coupons; base int; base_usd int; total int;
begin
  pct := 0; amount := 0; months := 0; refs := 0;
  base := coalesce(q->>'base_egp', q->>'egp')::int;   -- without the shop's own discount
  base_usd := coalesce(q->>'base_usd', q->>'usd')::int;
  if nullif(coupon_norm(p_coupon), '') is not null then
    c := coupon_for(p_coupon, p_shop, p_plan, p_cycle, p_lock);
    code := c.code; pct := coalesce(c.pct, 0); amount := coalesce(c.amount_egp, 0); months := coalesce(c.free_months, 0);
  end if;
  if months > 0 then
    egp := 0; usd := 0;   -- a free period: nothing to pay
  else
    if p_cycle = 'month' and base > 0 then
      -- only as many 10 % steps as still lower the price after the code
      refs := least(referral_available(p_shop), 10,
                    greatest(0, ceil((base * (100 - pct) / 100.0 - amount) * 10 / base)::int));
    end if;
    total := least(100, pct + refs * 10);
    egp := greatest(0, round(base * (100 - total) / 100.0)::int - amount);
    usd := case when amount = 0 then round(base_usd * (100 - total) / 100.0)
                when base = 0 then 0
                else round(base_usd * egp / base::numeric) end;
    -- the shop's own discount never adds to a code or a referral credit: the lower price counts, the other stays unused
    if q ? 'shop_pct' and (q->>'egp')::int < egp then
      deal := (q->>'shop_pct')::int; egp := (q->>'egp')::int; usd := (q->>'usd')::int;
      code := null; pct := 0; amount := 0; refs := 0;
    end if;
  end if;
end $$;
revoke all on function subscription_v2.checkout_amount(uuid,text,text,text,jsonb,boolean) from public, anon, authenticated, service_role;

create function public.checkout_quote(p_shop uuid, p_plan text, p_cycle text, p_code text) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare q jsonb; price record; coupon jsonb;
begin
  perform require_owner(p_shop);
  q := plan_change_quote(p_shop, p_plan, p_cycle);
  if q->>'egp' is null then return q; end if;
  if nullif(coupon_norm(p_code), '') is not null then
    coupon := coupon_check(p_shop, p_code, p_plan, p_cycle);
  end if;
  select * into price from subscription_v2.checkout_amount(p_shop,p_plan,p_cycle,p_code,q,false);
  return q || jsonb_build_object('payable', price.egp, 'deal_wins', price.deal is not null,
    'ref_pct', price.refs * 10, 'coupon', coupon);
end $$;
revoke all on function public.checkout_quote(uuid,text,text,text) from public, anon;
grant execute on function public.checkout_quote(uuid,text,text,text) to authenticated;

-- From 20261215182708_retire_paymob. Keep one pending invoice per shop.
create or replace function plan_order_with_provider(p_shop uuid, p_plan text, p_cycle text, p_method text, p_coupon text, p_online boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q jsonb; inv invoices; t jsonb := pay_targets(); code text; pct int := 0; amount int := 0; months int := 0;
        egp int; usd int; deal int; method text := p_method; refs int := 0; previous subscriptions;
begin
  perform require_owner(p_shop);
  perform 1 from shops where id = p_shop for update;
  perform apply_scheduled_plan(p_shop);
  select * into previous from subscriptions where shop_id = p_shop;
  if previous.next_plan_invoice is not null then
    raise exception 'فيه تخفيض مدفوع مقدّمًا للمحل ده.' using errcode = 'P0001';
  end if;
  if exists (select 1 from invoices where shop_id = p_shop and status = 'pending' and submitted_at is not null) then
    raise exception 'عندك دفعة بتتراجع دلوقتي. استنى التأكيد الأول.' using errcode = 'P0001';
  end if;
  if exists (select 1 from invoices where shop_id=p_shop and status='pending' and kind='quota_addon') then
    raise exception 'عندك طلب حجوزات إضافية مفتوح. كمّل الدفع أو الغي الطلب الأول.';
  end if;
  q := plan_change_quote(p_shop, p_plan, p_cycle);
  if q->>'requires_cycle' is not null then
    raise exception 'اختار نفس مدة اشتراكك الحالي عشان ترقي الباقة.' using errcode = 'P0001';
  end if;
  if q->>'egp' is null then raise exception 'سعر الاشتراك بالجنيه لسه ما اتحددش. كلّم الدعم.' using errcode = 'P0001'; end if;
  perform require_downgrade_staff_limit(p_shop, p_plan);
  update invoices set status = 'void' where shop_id = p_shop and status = 'pending' and kind is distinct from 'quota_addon';
  select * into egp, usd, deal, code, pct, amount, months, refs
    from subscription_v2.checkout_amount(p_shop,p_plan,p_cycle,p_coupon,q,true);
  if egp = 0 then
    method := 'coupon';   -- nothing to pay
  else
    if p_method not in ('vodafone_cash', 'instapay') then raise exception 'اختار فودافون كاش أو إنستاباي.' using errcode = 'P0001'; end if;
    if (p_method = 'vodafone_cash' and t->>'vodafone' is null) or (p_method = 'instapay' and t->>'instapay' is null and t->>'instapay_link' is null) then
      raise exception 'طريقة الدفع دي لسه مش متاحة. اختار التانية أو كلّم الدعم.' using errcode = 'P0001';
    end if;
  end if;
  insert into invoices (shop_id, plan, cycle, usd, usd_full, discount_pct, egp_per_usd, rate_date, egp, provider, idempotency_key,
                        coupon, coupon_pct, coupon_amount, free_months, ref_credits,
                        plan_change, change_from_plan, change_from_end, shop_pct)
  values (p_shop, p_plan, p_cycle, usd, (q->>'usd_full')::int, coalesce(deal, (q->>'base_pct')::int, (q->>'discount_pct')::int), (q->>'egp_per_usd')::numeric,
          (q->>'rate_date')::timestamptz, egp, method, 'manual-' || gen_random_uuid(), code, nullif(pct, 0), nullif(amount, 0),
          nullif(months, 0), refs, q->>'kind',
          case when q ? 'kind' then previous.plan end, case when q ? 'kind' then previous.period_end end, deal)
  returning * into inv;
  if egp = 0 then
    perform settle_invoice(inv.id, true, 'free ' || coalesce(code, 'referrals'));   -- the plan starts now
    if months > 1 and inv.plan_change is null then   -- settle_invoice gave one month (the code's cycle is monthly); add the rest
      update invoices set period_end = period_end + make_interval(months => months - 1) where id = inv.id;
      update subscriptions set period_end = period_end + make_interval(months => months - 1), updated_at = now() where shop_id = p_shop;
    end if;
    select * into inv from invoices where id = inv.id;
  end if;
  return to_jsonb(inv) || jsonb_build_object('plan_name', q->>'name', 'targets', t, 'free', egp = 0, 'ref_pct', refs * 10);
end $$;

-- From 20261216041724_subscription_v2_per_shop_routing. Guard the reverse order too.
create or replace function public.quota_addon_order(p_shop uuid, p_quantity integer, p_method text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q jsonb; s subscriptions; inv invoices; t jsonb := pay_targets(); egp int;
begin
  perform require_owner(p_shop);
  if not subscription_v2.is_v2_shop(p_shop) then
    raise exception 'إضافة الحجوزات لسه مش متاحة.' using errcode = 'P0001', hint = 'addon_unavailable';
  end if;
  perform 1 from shops where id = p_shop for update;
  -- Paid plans only: an add-on paid during the free trial would count as the shop's first payment
  -- (first-month discount, new-shop coupons, referral review). A branch follows its main shop.
  if sub_state((select coalesce(main_shop_id, id) from shops where id = p_shop), now()) not in ('active', 'grace') then
    raise exception 'إضافة الحجوزات متاحة بعد ما تدفع اشتراك الباقة.' using errcode = 'P0001', hint = 'addon_unavailable';
  end if;
  if exists (select 1 from invoices where shop_id = p_shop and status = 'pending' and submitted_at is not null) then
    raise exception 'عندك دفعة بتتراجع دلوقتي. استنى التأكيد الأول.' using errcode = 'P0001';
  end if;
  if exists (select 1 from invoices where shop_id=p_shop and status='pending' and kind is distinct from 'quota_addon') then
    raise exception 'عندك طلب دفع مفتوح. كمّل الدفع أو الغي الطلب الأول.';
  end if;
  if p_method is null or p_method not in ('vodafone_cash', 'instapay') then
    raise exception 'اختار فودافون كاش أو إنستاباي.' using errcode = 'P0001';
  end if;
  if (p_method = 'vodafone_cash' and t->>'vodafone' is null) or (p_method = 'instapay' and t->>'instapay' is null and t->>'instapay_link' is null) then
    raise exception 'طريقة الدفع دي لسه مش متاحة. اختار التانية أو كلّم الدعم.' using errcode = 'P0001';
  end if;
  begin
    q := subscription_v2.quote_quota_addon(p_shop, p_quantity, now());
  exception when sqlstate '22023' then
    raise exception 'إضافة الحجوزات مش متاحة للمحل ده دلوقتي.' using errcode = 'P0001', hint = 'addon_unavailable';
  end;
  egp := (q->>'egp')::int;
  s := effective_subscription(p_shop, now());
  -- An unpaid older add-on order is replaced; plan and branch orders are left alone.
  update invoices set status = 'void' where shop_id = p_shop and status = 'pending' and kind = 'quota_addon';
  insert into invoices (shop_id, plan, cycle, usd, usd_full, discount_pct, egp_per_usd, rate_date, egp, provider,
                        idempotency_key, kind)
  values (p_shop, s.plan, 'month', round(egp / 50.0)::int, round(egp / 50.0)::int, 0, 50, now(), egp, p_method,
          'addon-' || gen_random_uuid(), 'quota_addon')
  returning * into inv;
  insert into subscription_v2.quota_addon_orders (invoice_id, shop_id, quantity, egp, cycle_start, cycle_end_exclusive, ordered_by)
  values (inv.id, p_shop, p_quantity, egp, (q->>'cycle_start')::date, (q->>'cycle_end_exclusive')::date, auth.uid());
  return to_jsonb(inv) || jsonb_build_object('quantity', p_quantity, 'cycle_start', q->'cycle_start',
    'cycle_end_exclusive', q->'cycle_end_exclusive', 'targets', t);
end $$;
