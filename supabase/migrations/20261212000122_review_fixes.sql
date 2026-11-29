-- review fixes (2026-11-29)
--  1. Coupons: one use per shop, and the use limit holds under concurrent orders (the coupon row is
--     locked while an order counts its uses). Before, one shop could reuse a 100% coupon every month
--     (forever when it had no use limit), and two shops ordering at once could both pass max_uses.
--  2. has_gmail(uuid) is internal: Supabase grants new functions to anon/authenticated directly, so
--     revoking from PUBLIC alone left it callable by anyone (it tells whether any user has a Gmail).
--  3. Subscription payment e-mails stop retrying after 20 tries (about 5 hours) instead of forever.

-- 1. coupons ------------------------------------------------------------------------------------
-- The percent a code gives this shop now, or an error the screen shows (hint coupon_invalid).
-- p_lock: plan_order locks the coupon row so concurrent orders count uses one at a time.
create or replace function coupon_pct_for(p_code text, p_shop uuid, p_lock boolean default false) returns int
language plpgsql volatile security definer set search_path = public as $$
declare c coupons; used int;
begin
  if p_lock then
    select * into c from coupons where code = coupon_norm(p_code) for update;
  else
    select * into c from coupons where code = coupon_norm(p_code);
  end if;
  if c.code is null or not c.active or (c.expires_at is not null and c.expires_at < now()) then
    raise exception 'الكوبون ده مش صحيح أو خلص.' using errcode = 'P0001', hint = 'coupon_invalid';
  end if;
  if c.max_uses is not null then
    select count(*) into used from invoices where coupon = c.code and status in ('pending', 'paid');
    if used >= c.max_uses then raise exception 'الكوبون ده اتستخدم لآخره.' using errcode = 'P0001', hint = 'coupon_invalid'; end if;
  end if;
  if exists (select 1 from invoices where coupon = c.code and shop_id = p_shop and status in ('pending', 'paid')) then
    raise exception 'محلك استخدم الكوبون ده قبل كده.' using errcode = 'P0001', hint = 'coupon_invalid';
  end if;
  return c.pct;
end $$;

drop function if exists coupon_pct_of(text);

create or replace function coupon_check(p_shop uuid, p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  return jsonb_build_object('code', coupon_norm(p_code), 'pct', coupon_pct_for(p_code, p_shop));
end $$;

-- plan_order (last version: 20261212000112_qr_referrals). The coupon is checked after the shop's
-- old unsent order is voided, so re-ordering with the same coupon still works, and under the lock.
create or replace function plan_order(p_shop uuid, p_plan text, p_cycle text, p_method text, p_coupon text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q jsonb; inv invoices; t jsonb := pay_targets(); pct int; code text; egp int; usd int; method text := p_method; refs int := 0; total int;
begin
  perform require_owner(p_shop);
  q := plan_quote_for(p_shop, p_plan, p_cycle);
  if q->>'egp' is null then raise exception 'سعر الاشتراك بالجنيه لسه ما اتحددش. كلّم الدعم.' using errcode = 'P0001'; end if;
  perform 1 from shops where id = p_shop for update;
  if exists (select 1 from invoices where shop_id = p_shop and status = 'pending' and submitted_at is not null) then
    raise exception 'عندك دفعة بتتراجع دلوقتي. استنى التأكيد الأول.' using errcode = 'P0001';
  end if;
  update invoices set status = 'void' where shop_id = p_shop and status = 'pending';   -- frees credits an old order held
  if nullif(coupon_norm(p_coupon), '') is not null then
    pct := coupon_pct_for(p_coupon, p_shop, true);
    code := coupon_norm(p_coupon);
  end if;
  if p_cycle = 'month' then
    -- only as many 10% steps as still lower the price after the coupon
    refs := least(referral_available(p_shop), greatest(0, ceil((100 - coalesce(pct, 0)) / 10.0)::int), 10);
  end if;
  total := least(100, coalesce(pct, 0) + refs * 10);
  egp := round((q->>'egp')::int * (100 - total) / 100.0);
  usd := round((q->>'usd')::int * (100 - total) / 100.0);
  if egp = 0 then
    method := 'coupon';   -- nothing to pay
  else
    if p_method not in ('vodafone_cash', 'instapay') then raise exception 'اختار فودافون كاش أو إنستاباي.' using errcode = 'P0001'; end if;
    if (p_method = 'vodafone_cash' and t->>'vodafone' is null) or (p_method = 'instapay' and t->>'instapay' is null and t->>'instapay_link' is null) then
      raise exception 'طريقة الدفع دي لسه مش متاحة. اختار التانية أو كلّم الدعم.' using errcode = 'P0001';
    end if;
  end if;
  insert into invoices (shop_id, plan, cycle, usd, usd_full, discount_pct, egp_per_usd, rate_date, egp, provider, idempotency_key, coupon, coupon_pct, ref_credits)
  values (p_shop, p_plan, p_cycle, usd, (q->>'usd_full')::int, (q->>'discount_pct')::int, (q->>'egp_per_usd')::numeric,
          (q->>'rate_date')::timestamptz, egp, method, 'manual-' || gen_random_uuid(), code, pct, refs)
  returning * into inv;
  if egp = 0 then
    perform settle_invoice(inv.id, true, 'free ' || coalesce(code, 'referrals'));   -- the plan starts now
    select * into inv from invoices where id = inv.id;
  end if;
  return to_jsonb(inv) || jsonb_build_object('plan_name', q->>'name', 'targets', t, 'free', egp = 0, 'ref_pct', refs * 10);
end $$;

-- 3. payment e-mail retries (last version: 20261212000121_transfer_receipts) ----------------------
create or replace function claim_subscription_payment_emails() returns jsonb
language sql security definer set search_path = public as $$
  with candidates as (
    select id from subscription_payment_emails where sent_at is null and retry_at <= now() and attempts < 20
    order by retry_at, created_at, id limit 12 for update skip locked
  ), claimed as (
    update subscription_payment_emails q set attempts = q.attempts + 1, retry_at = now() + interval '5 minutes'
    from candidates c where q.id = c.id returning q.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'attempt', c.attempts, 'event', c.event,
    'invoice', i.id, 'shop', s.name, 'plan', p.name, 'method', i.provider, 'amount', i.egp, 'at', c.created_at)), '[]'::jsonb)
  from claimed c join invoices i on i.id = c.invoice_id join shops s on s.id = i.shop_id join plans p on p.key = i.plan
$$;

-- grants -----------------------------------------------------------------------------------------
revoke all on function coupon_pct_for(text, uuid, boolean), has_gmail(uuid), claim_subscription_payment_emails() from public;
revoke all on function coupon_check(uuid, text), plan_order(uuid, text, text, text, text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function coupon_pct_for(text, uuid, boolean), has_gmail(uuid), claim_subscription_payment_emails() from anon, authenticated;
    grant execute on function claim_subscription_payment_emails() to service_role;
    revoke all on function coupon_check(uuid, text), plan_order(uuid, text, text, text, text) from anon;
    grant execute on function coupon_check(uuid, text), plan_order(uuid, text, text, text, text) to authenticated;
  end if;
end $$;
