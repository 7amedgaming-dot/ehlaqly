-- Paymob pilot. Only service-role RPCs can create, attach and settle an online test invoice.

create function plan_order_with_provider(p_shop uuid, p_plan text, p_cycle text, p_method text, p_coupon text, p_paymob_test boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q jsonb; inv invoices; t jsonb := pay_targets(); c coupons; code text; pct int := 0; amount int := 0; months int := 0;
        egp int; usd int; base int; method text := p_method; refs int := 0; total int; previous subscriptions;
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
  base := (q->>'egp')::int;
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
    usd := case when amount = 0 then round((q->>'usd')::int * (100 - total) / 100.0)
                when base = 0 then 0
                else round((q->>'usd')::int * egp / base::numeric) end;
  end if;
  if egp = 0 then
    method := 'coupon';   -- nothing to pay
  else
    if p_method not in ('vodafone_cash', 'instapay') and not (p_paymob_test and p_method = 'paymob') then raise exception 'اختار فودافون كاش أو إنستاباي.' using errcode = 'P0001'; end if;
    if (p_method = 'vodafone_cash' and t->>'vodafone' is null) or (p_method = 'instapay' and t->>'instapay' is null and t->>'instapay_link' is null) then
      raise exception 'طريقة الدفع دي لسه مش متاحة. اختار التانية أو كلّم الدعم.' using errcode = 'P0001';
    end if;
  end if;
  insert into invoices (shop_id, plan, cycle, usd, usd_full, discount_pct, egp_per_usd, rate_date, egp, provider, idempotency_key,
                        coupon, coupon_pct, coupon_amount, free_months, ref_credits,
                        plan_change, change_from_plan, change_from_end)
  values (p_shop, p_plan, p_cycle, usd, (q->>'usd_full')::int, (q->>'discount_pct')::int, (q->>'egp_per_usd')::numeric,
          (q->>'rate_date')::timestamptz, egp, method, (case when p_paymob_test and method = 'paymob' then 'paymob-test-' else 'manual-' end) || gen_random_uuid(), code, nullif(pct, 0), nullif(amount, 0),
          nullif(months, 0), refs, q->>'kind',
          case when q ? 'kind' then previous.plan end, case when q ? 'kind' then previous.period_end end)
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

-- Keep Paymob test orders separate from historical Paymob invoices.
alter table invoices add column paymob_test_order bigint unique;
alter table invoices add constraint invoices_paymob_test_order_check
  check (paymob_test_order is null or (paymob_test_order > 0 and provider = 'paymob' and idempotency_key like 'paymob-test-%'));

-- Preserve the manual RPC and share its pricing, discounts, locking and invoice creation with the pilot.
create or replace function plan_order(p_shop uuid, p_plan text, p_cycle text, p_method text, p_coupon text default null) returns jsonb
language sql security definer set search_path = public as $$
  select plan_order_with_provider(p_shop, p_plan, p_cycle, p_method, p_coupon, false);
$$;

create function paymob_test_create_order(p_user uuid, p_shop uuid, p_plan text, p_cycle text, p_coupon text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare previous_sub text := current_setting('request.jwt.claim.sub', true);
        previous_claims text := current_setting('request.jwt.claims', true);
        invoice jsonb;
begin
  if not exists (select 1 from shops where id = p_shop and owner_id = p_user and deleted_at is null) then
    raise exception 'المحل ده مش متاح للاختبار.' using errcode = 'P0001';
  end if;
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  invoice := plan_order_with_provider(p_shop, p_plan, p_cycle, 'paymob', p_coupon, true);
  perform set_config('request.jwt.claim.sub', coalesce(previous_sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(previous_claims, ''), true);
  return invoice;
end $$;

create function paymob_test_bind_order(p_invoice uuid, p_shop uuid, p_order bigint) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update invoices set paymob_test_order = p_order
  where id = p_invoice and shop_id = p_shop and status = 'pending'
    and provider = 'paymob' and idempotency_key like 'paymob-test-%' and paymob_test_order is null;
  return found;
end $$;

create function paymob_test_confirm_order(p_shop uuid, p_order bigint, p_amount bigint, p_transaction bigint) returns boolean
language plpgsql security definer set search_path = public as $$
declare inv invoices;
begin
  -- Same lock order as manual checkout and cancellation.
  perform 1 from shops where id = p_shop and deleted_at is null for update;
  if not found then return false; end if;
  select * into inv from invoices where paymob_test_order = p_order and shop_id = p_shop for update;
  if not found or inv.egp::bigint * 100 is distinct from p_amount or p_transaction is null or p_transaction <= 0 then
    return false;
  end if;
  if inv.status = 'paid' then return inv.provider_ref = 'paymob-test:' || p_transaction; end if;
  if inv.status <> 'pending' then return false; end if;
  perform settle_invoice(inv.id, true, 'paymob-test:' || p_transaction);
  return true;
end $$;

revoke all on function plan_order_with_provider(uuid,text,text,text,text,boolean) from public, anon, authenticated;
revoke all on function plan_order(uuid,text,text,text,text) from public, anon;
grant execute on function plan_order(uuid,text,text,text,text) to authenticated;
revoke all on function paymob_test_create_order(uuid,uuid,text,text,text),
  paymob_test_bind_order(uuid,uuid,bigint), paymob_test_confirm_order(uuid,bigint,bigint,bigint) from public, anon, authenticated;
grant execute on function paymob_test_create_order(uuid,uuid,text,text,text),
  paymob_test_bind_order(uuid,uuid,bigint), paymob_test_confirm_order(uuid,bigint,bigint,bigint) to service_role;
