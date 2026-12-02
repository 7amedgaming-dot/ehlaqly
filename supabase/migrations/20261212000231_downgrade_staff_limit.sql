-- R19.10: a shop must fit the destination staff limit before a paid downgrade.
-- A linked worker without a staff record still counts. Leave keeps a place on
-- the team; stopped and departed workers keep their records without filling one.
create function require_downgrade_staff_limit(p_shop uuid, p_plan text) returns void
language plpgsql security definer set search_path = public as $$
declare staff_limit int; workers int;
begin
  select target.max_staff into staff_limit
  from subscriptions s
  join plans current_plan on current_plan.key = s.plan
  join plans target on target.key = p_plan
  where s.shop_id = p_shop and s.status <> 'trial' and s.period_end is not null
    and target.sort < current_plan.sort;
  if staff_limit is null then return; end if;

  select count(*) into workers
  from chairs c
  left join acc_staff a on a.chair_id = c.id
  where c.shop_id = p_shop
    and (a.status in ('active', 'leave') or (a.chair_id is null and c.profile_id is not null));

  if workers > staff_limit then
    raise exception 'عدد العمال الحالي (%) أكتر من حد الباقة الجديدة (%). قلّل العدد قبل تخفيض الباقة.', workers, staff_limit
      using errcode = 'P0001', hint = 'plan_limit';
  end if;
end $$;

-- Settlement holds the subscription row through the staff check and plan update.
-- Take that same lock before changes that can add a worker to the count.
create function lock_subscription_for_staff_change() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform 1 from subscriptions where shop_id = new.shop_id for update;
  return new;
end $$;

create trigger chairs_billing_staff_lock before insert or update of profile_id on chairs
  for each row when (new.profile_id is not null) execute function lock_subscription_for_staff_change();

create trigger acc_staff_billing_staff_lock before insert or update of status on acc_staff
  for each row when (new.status in ('active', 'leave')) execute function lock_subscription_for_staff_change();

revoke all on function require_downgrade_staff_limit(uuid, text), lock_subscription_for_staff_change()
  from public, anon, authenticated;

create or replace function plan_order(p_shop uuid, p_plan text, p_cycle text, p_method text, p_coupon text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q jsonb; inv invoices; t jsonb := pay_targets(); c coupons; code text; pct int := 0; amount int := 0; months int := 0;
        egp int; usd int; base int; method text := p_method; refs int := 0; total int;
begin
  perform require_owner(p_shop);
  q := plan_quote_for(p_shop, p_plan, p_cycle);
  if q->>'egp' is null then raise exception 'سعر الاشتراك بالجنيه لسه ما اتحددش. كلّم الدعم.' using errcode = 'P0001'; end if;
  base := (q->>'egp')::int;
  perform 1 from shops where id = p_shop for update;
  if exists (select 1 from invoices where shop_id = p_shop and status = 'pending' and submitted_at is not null) then
    raise exception 'عندك دفعة بتتراجع دلوقتي. استنى التأكيد الأول.' using errcode = 'P0001';
  end if;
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
    if p_method not in ('vodafone_cash', 'instapay') then raise exception 'اختار فودافون كاش أو إنستاباي.' using errcode = 'P0001'; end if;
    if (p_method = 'vodafone_cash' and t->>'vodafone' is null) or (p_method = 'instapay' and t->>'instapay' is null and t->>'instapay_link' is null) then
      raise exception 'طريقة الدفع دي لسه مش متاحة. اختار التانية أو كلّم الدعم.' using errcode = 'P0001';
    end if;
  end if;
  insert into invoices (shop_id, plan, cycle, usd, usd_full, discount_pct, egp_per_usd, rate_date, egp, provider, idempotency_key,
                        coupon, coupon_pct, coupon_amount, free_months, ref_credits)
  values (p_shop, p_plan, p_cycle, usd, (q->>'usd_full')::int, (q->>'discount_pct')::int, (q->>'egp_per_usd')::numeric,
          (q->>'rate_date')::timestamptz, egp, method, 'manual-' || gen_random_uuid(), code, nullif(pct, 0), nullif(amount, 0),
          nullif(months, 0), refs)
  returning * into inv;
  if egp = 0 then
    perform settle_invoice(inv.id, true, 'free ' || coalesce(code, 'referrals'));   -- the plan starts now
    if months > 1 then   -- settle_invoice gave one month (the code's cycle is monthly); add the rest
      update invoices set period_end = period_end + make_interval(months => months - 1) where id = inv.id;
      update subscriptions set period_end = period_end + make_interval(months => months - 1), updated_at = now() where shop_id = p_shop;
    end if;
    select * into inv from invoices where id = inv.id;
  end if;
  return to_jsonb(inv) || jsonb_build_object('plan_name', q->>'name', 'targets', t, 'free', egp = 0, 'ref_pct', refs * 10);
end $$;

create or replace function settle_invoice(p_invoice uuid, p_ok boolean, p_provider_ref text default null) returns void
language plpgsql security definer set search_path = public as $$
declare inv invoices; st text; cur subscriptions; frm timestamptz;
begin
  select * into inv from invoices where id = p_invoice for update;
  if inv.id is null then raise exception 'الفاتورة دي مش موجودة.' using errcode = 'P0001'; end if;
  if inv.status <> 'pending' then return; end if;
  if not p_ok then
    update invoices set status = 'failed', settled_at = now(), provider_ref = coalesce(p_provider_ref, provider_ref) where id = inv.id;
    perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'warn', 'الدفع ماتمش',
      'جرّب تاني أو استخدم طريقة دفع تانية. باقتك ما اتغيرتش.');
    return;
  end if;
  st := sub_state(inv.shop_id);
  select * into cur from subscriptions where shop_id = inv.shop_id for update;
  perform require_downgrade_staff_limit(inv.shop_id, inv.plan);
  -- A renewal or a paid plan starts after the current paid period, a payment during the free month after the
  -- free month (with any reward months added to it); an ended plan starts now.
  frm := case when st in ('active', 'grace') and cur.period_end is not null then greatest(now(), cur.period_end)
              when st = 'trial' and cur.trial_ends_at is not null then greatest(now(), cur.trial_ends_at)
              else now() end;
  update invoices set status = 'paid', settled_at = now(), provider_ref = coalesce(p_provider_ref, provider_ref),
                      period_start = frm, period_end = add_period(frm, inv.cycle)
    where id = inv.id
    returning * into inv;
  insert into subscriptions (shop_id, plan, cycle, status, period_end, auto_renew, renew_approved_at, updated_at)
  values (inv.shop_id, inv.plan, inv.cycle, 'active', add_period(frm, inv.cycle), inv.auto_renew, case when inv.auto_renew then now() end, now())
  on conflict (shop_id) do update set plan = excluded.plan, cycle = excluded.cycle, status = 'active', trial_ends_at = null,
    period_end = excluded.period_end, auto_renew = excluded.auto_renew, renew_approved_at = excluded.renew_approved_at, updated_at = now();
  perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'ok', 'اتدفع الاشتراك', 'باقتك اتفعلت.');
  perform shop_invite_reward(inv);
  perform shop_rewards_apply(inv.shop_id);
end $$;
