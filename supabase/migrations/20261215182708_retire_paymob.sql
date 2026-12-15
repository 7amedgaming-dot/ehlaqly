-- Phase 12 R19 / A4-05d (owner decision 2026-12-15): Paymob is retired. Plans are paid by manual Vodafone Cash /
-- InstaPay transfer (admin confirms) or with a coupon; there is no online gateway and none replaces it.
-- Read-only checks on Staging and Production before this file: zero Paymob invoices, zero ledger lines on the
-- Paymob clearing treasury. History is kept: invoices.paymob_order, paymob_events and the treasury row stay;
-- only the server functions go, new Paymob invoices are refused and the empty treasury is closed.

-- billing_tick's renewal invoices take the column default; a manual method, the barber can switch it when paying.
alter table invoices alter column provider set default 'vodafone_cash';
alter table invoices drop constraint if exists invoices_provider_not_paymob;
alter table invoices add constraint invoices_provider_not_paymob check (provider <> 'paymob') not valid;

drop function if exists paymob_create_order(uuid, uuid, text, text, text);
drop function if exists paymob_bind_order(uuid, uuid, bigint);
drop function if exists paymob_confirm_order(bigint, bigint, bigint);

-- closed only when nothing was ever booked on it; platform_treasury_route('paymob') then falls to «unassigned»
update platform_treasuries tr set active = false
where tr.kind = 'paymob_clearing' and tr.active
  and not exists (select 1 from platform_journal_lines l where l.treasury_id = tr.id);

-- live version: 20261215171232_admin_free_days_shop_discount.sql; only the manual methods, p_online no longer matters
create or replace function plan_order_with_provider(p_shop uuid, p_plan text, p_cycle text, p_method text, p_coupon text, p_online boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q jsonb; inv invoices; t jsonb := pay_targets(); c coupons; code text; pct int := 0; amount int := 0; months int := 0;
        egp int; usd int; base int; base_usd int; deal int; method text := p_method; refs int := 0; total int; previous subscriptions;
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
  q := plan_change_quote(p_shop, p_plan, p_cycle);
  if q->>'requires_cycle' is not null then
    raise exception 'اختار نفس مدة اشتراكك الحالي عشان ترقي الباقة.' using errcode = 'P0001';
  end if;
  if q->>'egp' is null then raise exception 'سعر الاشتراك بالجنيه لسه ما اتحددش. كلّم الدعم.' using errcode = 'P0001'; end if;
  base := coalesce(q->>'base_egp', q->>'egp')::int;   -- without the shop's own discount
  base_usd := coalesce(q->>'base_usd', q->>'usd')::int;
  perform require_downgrade_staff_limit(p_shop, p_plan);
  update invoices set status = 'void' where shop_id = p_shop and status = 'pending';   -- frees what an old order held
  if nullif(coupon_norm(p_coupon), '') is not null then
    c := coupon_for(p_coupon, p_shop, p_plan, p_cycle, true);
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
