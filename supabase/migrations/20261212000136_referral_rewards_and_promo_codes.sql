-- Phase 13 of the owner's master plan: referrals and promo codes (R21.1–R21.10, conflicts C-04, C-05, C-05b).
--
-- 1. Rewards ledger («المكافآت»): every free month a shop earns is one row in shop_rewards, unique per
--    (shop, kind, ref), so the same reward can never be given twice. A row is applied at once to a running
--    trial or plan; when the shop has none it waits (pending) and is added on the shop's next paid plan.
--    A plan without referral rewards (System) gets nothing: the row is written as «refused».
-- 2. Customer referrals (C-04): every 10 new customers who finish a first real service at the shop = one
--    free month for the shop. No partial credit and no reward for the customer.
--    DATA: customers who already counted under the old rule (10 % off per customer, qr_referrals) are marked
--    legacy. Their 10 % credits stay exactly as they were: the credits a shop has not used yet still lower its
--    next monthly order, as before. Only customers who count from now on build towards free months.
-- 3. Shop invites (C-05): the inviting shop gets one free month after the invited shop's first confirmed
--    payment (a real payment: an order made free by a promo code is not one). The invited shop's reward is set
--    by the admin (app_settings.referral.invitee_months, 0–3 months, 0 at first) and fixed on the shop when it
--    types the code, so a later change never touches a promise already made.
--    DATA: shops that already typed a code and haven't paid yet keep the free month they were promised.
-- 4. Promo codes (C-05b): % off, an amount off (EGP) or a free period (months), for chosen plans and cycles.
--    One use in total (which also means once per shop), an expiry date is required, the admin switches a code
--    on and off. A code that leaves nothing to pay (100 %, a big enough amount, a free period) activates the
--    plan by itself.
--    DATA: every code becomes one-use (the old limit stays in legacy_max_uses); a code that was already used
--    can't be used again. Codes without an expiry get one 30 days from this migration (the admin can change an
--    unused code). Orders already placed with a code keep the price they were quoted.
-- 5. Self and duplicate referrals: a shop can't use its own owner's code or the code of a shop it invited;
--    a customer counts once, for one shop, and never for the shop's own staff (unchanged).
-- The old trigger referral_reward (both shops got a month, and the invited shop's month was overwritten by
-- settle_invoice when its plan was running) is replaced by shop_invite_reward, called from settle_invoice.

-- ============================================================ 1. the rewards ledger
create table if not exists shop_rewards (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  kind text not null check (kind in ('customers', 'invite', 'invited')),
  ref text not null,                      -- customers: the block number (1 = first 10); invite / invited: the other shop
  months int not null check (months between 1 and 12),
  status text not null check (status in ('pending', 'applied', 'refused')),
  note text not null default '' check (length(note) <= 120),
  created_at timestamptz not null default now(),
  applied_at timestamptz,
  unique (shop_id, kind, ref)
);
create index if not exists shop_rewards_pending on shop_rewards (shop_id) where status = 'pending';
alter table shop_rewards enable row level security;   -- read and written only through the functions below

-- «شهر» / «شهرين» / «٣ شهور»
create or replace function months_label(p_n int) returns text language sql immutable as $$
  select case when p_n = 1 then 'شهر' when p_n = 2 then 'شهرين' else p_n || ' شهور' end
$$;

/** Adds the shop's pending free months to its running trial or plan. Returns the months added. */
create or replace function shop_rewards_apply(p_shop uuid) returns int
language plpgsql security definer set search_path = public as $$
declare st text; m int;
begin
  perform 1 from subscriptions where shop_id = p_shop for update;
  if not (shop_plan(p_shop)).referral_rewards then
    update shop_rewards set status = 'refused', note = left(note || ' · باقة سيستم مالهاش مكافآت', 120)
      where shop_id = p_shop and status = 'pending';
    return 0;
  end if;
  st := sub_state(p_shop);
  if st not in ('trial', 'active', 'grace') then return 0; end if;   -- waits for the next paid plan
  select coalesce(sum(months), 0) into m from shop_rewards where shop_id = p_shop and status = 'pending';
  if m = 0 then return 0; end if;
  if st = 'trial' then
    update subscriptions set trial_ends_at = greatest(trial_ends_at, now()) + make_interval(months => m), updated_at = now()
      where shop_id = p_shop;
  else
    update subscriptions set period_end = greatest(period_end, now()) + make_interval(months => m), updated_at = now()
      where shop_id = p_shop;
  end if;
  update shop_rewards set status = 'applied', applied_at = now() where shop_id = p_shop and status = 'pending';
  perform notify_user((select owner_id from shops where id = p_shop), p_shop, 'ok', 'كسبت ' || months_label(m) || ' ببلاش',
    format('اتضافلك %s ببلاش على باقتك من المكافآت.', months_label(m)));
  return m;
end $$;

/** Gives a shop a reward once (the ledger's unique key stops duplicates) and applies it when it can. */
create or replace function shop_reward_grant(p_shop uuid, p_kind text, p_ref text, p_months int, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare s shops; ok boolean;
begin
  if coalesce(p_months, 0) <= 0 then return; end if;
  select * into s from shops where id = p_shop;
  if s.id is null then return; end if;
  ok := s.deleted_at is null and (shop_plan(p_shop)).referral_rewards;
  insert into shop_rewards (shop_id, kind, ref, months, status, note)
  values (p_shop, p_kind, p_ref, p_months, case when ok then 'pending' else 'refused' end,
          left(coalesce(p_note, '') || case when ok then '' when s.deleted_at is not null then ' · المحل اتمسح' else ' · باقة سيستم مالهاش مكافآت' end, 120))
  on conflict (shop_id, kind, ref) do nothing;
  if not found or not ok then return; end if;
  if shop_rewards_apply(p_shop) = 0 and exists (select 1 from shop_rewards where shop_id = p_shop and status = 'pending') then
    perform notify_user(s.owner_id, p_shop, 'ok', 'كسبت ' || months_label(p_months) || ' ببلاش',
      format('%s ببلاش هيتضاف لباقتك أول ما تشترك.', months_label(p_months)));
  end if;
end $$;

-- ============================================================ 2. customer referrals: 10 customers = one free month
alter table referrals add column if not exists counted_at timestamptz;              -- when the customer started to count
alter table referrals add column if not exists legacy boolean not null default false; -- counted under the old 10 % rule

-- DATA (C-04): customers who count today were paid out as 10 % credits (used or still available). Mark them
-- legacy so they keep feeding those credits and never count twice towards a free month.
update referrals r set counted_at = now(), legacy = true
where r.counted_at is null
  and exists (select 1 from profiles p where p.id = r.customer_id and p.phone_verified and p.deleted_at is null)
  and exists (select 1 from tickets t where t.shop_id = r.shop_id and t.customer_id = r.customer_id and t.status in ('done', 'paid'));

/**
 * Marks the shop's newly qualifying customers (a confirmed phone and one finished visit at the shop) and gives
 * one free month for every full 10 of them. A customer, once counted, stays counted: nothing is taken back.
 */
create or replace function referral_milestones(p_shop uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n int; given int;
begin
  update referrals r set counted_at = now()
  where r.shop_id = p_shop and r.counted_at is null
    and exists (select 1 from profiles p where p.id = r.customer_id and p.phone_verified and p.deleted_at is null)
    and exists (select 1 from tickets t where t.shop_id = p_shop and t.customer_id = r.customer_id and t.status in ('done', 'paid'));
  select count(*) into n from referrals where shop_id = p_shop and counted_at is not null and not legacy;
  select count(*) into given from shop_rewards where shop_id = p_shop and kind = 'customers';
  for k in given + 1 .. n / 10 loop
    perform shop_reward_grant(p_shop, 'customers', k::text, 1, format('%s زبون جديد', k * 10));
  end loop;
end $$;

-- live version: 20261212000112_qr_referrals; every customer who counts (old and new)
create or replace function referral_qualified(p_shop uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from referrals where shop_id = p_shop and counted_at is not null
$$;

-- live version: 20261212000127_plans_v2_system_tier; the old 10 % credits: legacy customers minus credits held by orders
create or replace function referral_available(p_shop uuid) returns int
language sql stable security definer set search_path = public as $$
  select case when not (shop_plan(p_shop)).referral_rewards then 0 else
    greatest(0, (select count(*) from referrals where shop_id = p_shop and legacy)
      - coalesce((select sum(ref_credits) from invoices where shop_id = p_shop and status in ('pending', 'paid')), 0))::int end
$$;

-- a visit finished or a phone confirmed: the customer may count now
create or replace function tickets_referral_count() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.customer_id is not null and new.status in ('done', 'paid')
     and exists (select 1 from referrals where customer_id = new.customer_id and shop_id = new.shop_id and counted_at is null) then
    perform referral_milestones(new.shop_id);
  end if;
  return null;
end $$;
drop trigger if exists tickets_referral_count on tickets;
create trigger tickets_referral_count after insert or update of status on tickets
  for each row execute function tickets_referral_count();

create or replace function profiles_referral_count() returns trigger
language plpgsql security definer set search_path = public as $$
declare s uuid;
begin
  if new.phone_verified and not coalesce(old.phone_verified, false) then
    select shop_id into s from referrals where customer_id = new.id and counted_at is null;
    if s is not null then perform referral_milestones(s); end if;
  end if;
  return null;
end $$;
drop trigger if exists profiles_referral_count on profiles;
create trigger profiles_referral_count after update of phone_verified on profiles
  for each row execute function profiles_referral_count();

-- ============================================================ 3. shop invites: a free month for the inviter
alter table shops add column if not exists referral_invitee_months int check (referral_invitee_months between 0 and 12);

-- DATA (C-05): shops that typed a code before this change and haven't paid yet were promised a free month.
update shops set referral_invitee_months = 1
where referred_by is not null and referral_rewarded_at is null and referral_invitee_months is null;

/** The invited shop's reward the admin set (months, 0 = none). */
create or replace function referral_invitee_months() returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select (value->>'invitee_months')::int from app_settings where key = 'referral'), 0)
$$;
insert into app_settings (key, value) values ('referral', '{"invitee_months": 0}'::jsonb) on conflict (key) do nothing;

-- live version: 20261126000000_shop_growth; blocks a shop of the same owner, a deleted shop and a shop this
-- one invited (no swapping codes), and fixes the invited shop's reward at the admin's current setting
create or replace function shop_apply_referral(p_shop uuid, p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare ref shops; me shops;
begin
  perform require_owner(p_shop);
  select * into me from shops where id = p_shop for update;
  if me.referred_by is not null then raise exception 'إنت ضفت كود دعوة قبل كده.' using errcode = 'P0001'; end if;
  if exists (select 1 from invoices where shop_id = p_shop and status = 'paid') then
    raise exception 'كود الدعوة بيتضاف قبل أول دفعة بس.' using errcode = 'P0001';
  end if;
  select * into ref from shops where upper(substr(replace(id::text, '-', ''), 1, 8)) = upper(trim(coalesce(p_code, ''))) and id <> p_shop
    and deleted_at is null;
  if ref.id is null then raise exception 'الكود ده مش مظبوط.' using errcode = 'P0001'; end if;
  if ref.owner_id = me.owner_id then raise exception 'مينفعش تدعي محلك نفسه.' using errcode = 'P0001'; end if;
  if ref.referred_by = me.id then raise exception 'المحل ده إنت اللي دعيته، مينفعش تستخدم كوده.' using errcode = 'P0001'; end if;
  update shops set referred_by = ref.id, referral_invitee_months = referral_invitee_months() where id = p_shop;
  return ref.name;
end $$;

/** After the invited shop's first real payment: one month for the inviter, the admin's reward for the invited shop. */
create or replace function shop_invite_reward(p_invoice invoices) returns void
language plpgsql security definer set search_path = public as $$
declare me shops;
begin
  if p_invoice.status <> 'paid' or coalesce(p_invoice.egp, 0) <= 0 then return; end if;   -- a free activation is not a payment
  select * into me from shops where id = p_invoice.shop_id for update;
  if me.referred_by is null or me.referral_rewarded_at is not null then return; end if;
  update shops set referral_rewarded_at = now() where id = me.id;
  perform shop_reward_grant(me.referred_by, 'invite', me.id::text, 1, format('دعوت %s', left(me.name, 60)));
  perform shop_reward_grant(me.id, 'invited', me.referred_by::text, coalesce(me.referral_invitee_months, 0), 'اشتركت بكود دعوة');
end $$;

drop trigger if exists invoices_referral_reward on invoices;
drop function if exists referral_reward();

-- live version: 20261116000000_billing; after the plan starts: the invite reward, then any waiting free months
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
  -- A renewal or a paid plan starts after the current paid period; a trial or ended plan starts now.
  frm := case when st in ('active', 'grace') and cur.period_end is not null then greatest(now(), cur.period_end) else now() end;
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

-- ============================================================ 4. promo codes: %, amount or free period, one use
alter table coupons add column if not exists kind text not null default 'pct';
alter table coupons drop constraint if exists coupons_kind_check;
alter table coupons add constraint coupons_kind_check check (kind in ('pct', 'amount', 'period'));
alter table coupons alter column pct drop not null;
alter table coupons add column if not exists amount_egp int check (amount_egp is null or amount_egp between 1 and 1000000);
alter table coupons add column if not exists free_months int check (free_months is null or free_months between 1 and 12);
alter table coupons add column if not exists plans text[];    -- null = every plan
alter table coupons add column if not exists cycles text[];   -- null = monthly and yearly
alter table coupons add column if not exists legacy_max_uses int;   -- the use limit before this migration (history only)
alter table coupons drop constraint if exists coupons_value_check;
alter table coupons add constraint coupons_value_check check (
  (kind = 'pct' and pct between 1 and 100 and amount_egp is null and free_months is null)
  or (kind = 'amount' and amount_egp is not null and pct is null and free_months is null)
  or (kind = 'period' and free_months is not null and pct is null and amount_egp is null));
alter table coupons drop constraint if exists coupons_cycles_check;
alter table coupons add constraint coupons_cycles_check check (cycles is null or (cycles <@ array['month', 'year'] and cardinality(cycles) > 0));

-- DATA (C-05b): one use per code from now on; keep the old limit for the record; every code gets an expiry.
update coupons set legacy_max_uses = max_uses where legacy_max_uses is null and max_uses is distinct from 1;
update coupons set max_uses = 1 where max_uses is distinct from 1;
update coupons set expires_at = now() + interval '30 days' where expires_at is null;
alter table coupons alter column max_uses set default 1;
alter table coupons alter column max_uses set not null;
alter table coupons drop constraint if exists coupons_one_use;
alter table coupons add constraint coupons_one_use check (max_uses = 1);
alter table coupons alter column expires_at set not null;

alter table invoices add column if not exists coupon_amount int check (coupon_amount is null or coupon_amount > 0);
alter table invoices add column if not exists free_months int check (free_months is null or free_months between 1 and 12);

/**
 * The code, if this shop can use it now for this plan and cycle (null = don't check them yet), or an error the
 * screen shows (hint coupon_invalid). One use in total: an open or paid order with the code uses it.
 * p_lock: plan_order locks the row so two orders can't both take the last use.
 */
create or replace function coupon_for(p_code text, p_shop uuid, p_plan text default null, p_cycle text default null,
                                      p_lock boolean default false) returns coupons
language plpgsql volatile security definer set search_path = public as $$
declare c coupons; by_shop uuid;
begin
  if p_lock then
    select * into c from coupons where code = coupon_norm(p_code) for update;
  else
    select * into c from coupons where code = coupon_norm(p_code);
  end if;
  if c.code is null or not c.active or c.expires_at < now() then
    raise exception 'الكوبون ده مش صحيح أو خلص.' using errcode = 'P0001', hint = 'coupon_invalid';
  end if;
  select shop_id into by_shop from invoices where coupon = c.code and status in ('pending', 'paid')
    order by (shop_id = p_shop) desc limit 1;
  if by_shop = p_shop then
    raise exception 'محلك استخدم الكوبون ده قبل كده.' using errcode = 'P0001', hint = 'coupon_invalid';
  elsif by_shop is not null then
    raise exception 'الكوبون ده اتستخدم قبل كده.' using errcode = 'P0001', hint = 'coupon_invalid';
  end if;
  if p_plan is not null and c.plans is not null and not (p_plan = any (c.plans)) then
    raise exception 'الكوبون ده مش للباقة دي.' using errcode = 'P0001', hint = 'coupon_invalid';
  end if;
  if p_cycle is not null and c.cycles is not null and not (p_cycle = any (c.cycles)) then
    raise exception '%', case when c.cycles = array['month'] then 'الكوبون ده للاشتراك الشهري بس.' else 'الكوبون ده للاشتراك السنوي بس.' end
      using errcode = 'P0001', hint = 'coupon_invalid';
  end if;
  return c;
end $$;

drop function if exists coupon_pct_for(text, uuid, boolean);

-- the subscribe screen checks a code (the shop's owner); with the plan and cycle it checks them too
drop function if exists coupon_check(uuid, text);
create or replace function coupon_check(p_shop uuid, p_code text, p_plan text default null, p_cycle text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c coupons;
begin
  perform require_owner(p_shop);
  c := coupon_for(p_code, p_shop, p_plan, p_cycle);
  return jsonb_build_object('code', c.code, 'kind', c.kind, 'pct', c.pct, 'amount', c.amount_egp, 'months', c.free_months,
    'plans', to_jsonb(c.plans), 'cycles', to_jsonb(c.cycles), 'expires_at', c.expires_at);
end $$;

-- live version: 20261212000122_review_fixes; the code can be %, an amount or a free period. The old 10 %
-- referral credits still lower a monthly order (only as many as still lower the price).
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

-- admin: the codes with their use
drop function if exists admin_coupons();
create or replace function admin_coupons() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'kind', c.kind, 'pct', c.pct, 'amount', c.amount_egp,
           'months', c.free_months, 'plans', to_jsonb(c.plans), 'cycles', to_jsonb(c.cycles), 'active', c.active,
           'expires_at', c.expires_at, 'note', c.note, 'legacy_max_uses', c.legacy_max_uses,
           'uses', (select count(*) from invoices i where i.coupon = c.code and i.status in ('pending', 'paid')),
           'used_by', (select s.name from invoices i join shops s on s.id = i.shop_id
                       where i.coupon = c.code and i.status in ('pending', 'paid') order by i.created_at limit 1))
         order by c.created_at desc) from coupons c), '[]'::jsonb);
end $$;

-- admin: make a code, or change one nobody used yet
drop function if exists admin_coupon_save(text, int, boolean, int, timestamptz, text);
create or replace function admin_coupon_save(p_code text, p_kind text, p_value int, p_expires_at timestamptz,
                                             p_plans text[] default null, p_cycles text[] default null,
                                             p_note text default '', p_active boolean default true) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k text := coupon_norm(p_code); pl text[] := nullif(p_plans, '{}'); cy text[] := nullif(p_cycles, '{}');
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if k !~ '^[A-Z0-9_-]{3,20}$' then raise exception 'الكود من ٣ لـ ٢٠ حرف إنجليزي أو رقم.' using errcode = 'P0001'; end if;
  if p_kind not in ('pct', 'amount', 'period') then raise exception 'نوع الكوبون مش مظبوط.' using errcode = 'P0001'; end if;
  if p_kind = 'pct' and (p_value is null or p_value not between 1 and 100) then
    raise exception 'الخصم من ١ لـ ١٠٠٪.' using errcode = 'P0001';
  elsif p_kind = 'amount' and (p_value is null or p_value not between 1 and 1000000) then
    raise exception 'اكتب مبلغ الخصم بالجنيه.' using errcode = 'P0001';
  elsif p_kind = 'period' and (p_value is null or p_value not between 1 and 12) then
    raise exception 'المدة الببلاش من شهر لـ ١٢ شهر.' using errcode = 'P0001';
  end if;
  if p_expires_at is null then raise exception 'لازم تحدد آخر يوم للكوبون.' using errcode = 'P0001'; end if;
  if p_expires_at <= now() then raise exception 'آخر يوم لازم يكون بعد النهارده.' using errcode = 'P0001'; end if;
  if pl is not null and exists (select 1 from unnest(pl) x where not exists (select 1 from plans where key = x)) then
    raise exception 'في باقة مش موجودة.' using errcode = 'P0001';
  end if;
  if cy is not null and not (cy <@ array['month', 'year']) then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  if p_kind = 'period' then cy := array['month']; end if;   -- a free period starts like a monthly plan
  if exists (select 1 from invoices where coupon = k and status in ('pending', 'paid')) then
    raise exception 'الكوبون ده اتستخدم. تقدر توقفه بس.' using errcode = 'P0001';
  end if;
  insert into coupons (code, kind, pct, amount_egp, free_months, plans, cycles, active, max_uses, expires_at, note)
  values (k, p_kind, case when p_kind = 'pct' then p_value end, case when p_kind = 'amount' then p_value end,
          case when p_kind = 'period' then p_value end, pl, cy, coalesce(p_active, true), 1, p_expires_at,
          left(trim(coalesce(p_note, '')), 80))
  on conflict (code) do update set kind = excluded.kind, pct = excluded.pct, amount_egp = excluded.amount_egp,
    free_months = excluded.free_months, plans = excluded.plans, cycles = excluded.cycles, active = excluded.active,
    expires_at = excluded.expires_at, note = excluded.note;
  return (select x from jsonb_array_elements(admin_coupons()) x where x->>'code' = k);
end $$;

-- admin: switch a code on or off (also a used or expired one)
create or replace function admin_coupon_set_active(p_code text, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  update coupons set active = coalesce(p_active, false) where code = coupon_norm(p_code);
  if not found then raise exception 'الكوبون ده مش موجود.' using errcode = 'P0001'; end if;
end $$;

-- ============================================================ what the screens read
-- live version: 20261212000112_qr_referrals; counts new customers first, then the numbers and the rewards log
drop function if exists shop_referrals(uuid);
create or replace function shop_referrals(p_shop uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare avail int; fresh int;
begin
  perform require_owner(p_shop);
  perform referral_milestones(p_shop);
  avail := referral_available(p_shop);
  fresh := (select count(*) from referrals where shop_id = p_shop and counted_at is not null and not legacy);
  return jsonb_build_object(
    'code', (select ref_code from shops where id = p_shop),
    'rewards_on', (shop_plan(p_shop)).referral_rewards,
    'joined', (select count(*) from referrals where shop_id = p_shop),
    'qualified', referral_qualified(p_shop),
    'counted', fresh,
    'toward', fresh % 10,
    'months', (select count(*) from shop_rewards where shop_id = p_shop and kind = 'customers' and status <> 'refused'),
    'used', coalesce((select sum(ref_credits) from invoices where shop_id = p_shop and status in ('pending', 'paid')), 0),
    'available', avail,
    'next_pct', least(avail, 10) * 10,
    'rewards', coalesce((select jsonb_agg(jsonb_build_object('kind', r.kind, 'months', r.months, 'status', r.status,
                 'note', r.note, 'at', r.created_at, 'applied_at', r.applied_at) order by r.created_at desc)
               from (select * from shop_rewards where shop_id = p_shop order by created_at desc limit 20) r), '[]'::jsonb));
end $$;

/** The owner's shop-invite card: its code, what the invited shop gets now, and the shops it invited. */
create or replace function shop_invite_info(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me shops;
begin
  perform require_owner(p_shop);
  select * into me from shops where id = p_shop;
  return jsonb_build_object(
    'code', upper(substr(replace(me.id::text, '-', ''), 1, 8)),
    'rewards_on', (shop_plan(p_shop)).referral_rewards,
    'invitee_months', referral_invitee_months(),
    'referred_by', (select name from shops where id = me.referred_by),
    'my_months', me.referral_invitee_months,
    'rewarded', me.referral_rewarded_at is not null,
    'invited', (select count(*) from shops where referred_by = p_shop),
    'invited_paid', (select count(*) from shops where referred_by = p_shop and referral_rewarded_at is not null));
end $$;

-- admin: what an invited shop gets (0–3 months; 0 = nothing), and the rewards log to review
create or replace function admin_referral_settings() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return jsonb_build_object('invitee_months', referral_invitee_months(),
    'rewards', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'shop', s.name, 'kind', r.kind, 'months', r.months,
                 'status', r.status, 'note', r.note, 'at', r.created_at) order by r.created_at desc)
               from (select * from shop_rewards order by created_at desc limit 100) r join shops s on s.id = r.shop_id), '[]'::jsonb));
end $$;

create or replace function admin_set_invitee_reward(p_months int) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_months is null or p_months not between 0 and 3 then raise exception 'مكافأة المحل المدعو من ٠ لـ ٣ شهور.' using errcode = 'P0001'; end if;
  insert into app_settings (key, value, updated_by) values ('referral', jsonb_build_object('invitee_months', p_months), auth.uid())
  on conflict (key) do update set value = app_settings.value || excluded.value, updated_at = now(), updated_by = auth.uid();
end $$;

/** Admin: refuse a waiting reward that looks fake (an applied one is never taken back). */
create or replace function admin_reward_refuse(p_id uuid, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  update shop_rewards set status = 'refused', note = left(note || ' · ' || coalesce(nullif(trim(p_note), ''), 'رفض من الإدارة'), 120)
    where id = p_id and status = 'pending';
  if not found then raise exception 'المكافأة دي مش مستنية.' using errcode = 'P0001'; end if;
end $$;

-- ============================================================ grants
do $$
declare f text;
begin
  -- internal: helpers and triggers
  foreach f in array array['months_label(int)', 'shop_rewards_apply(uuid)', 'shop_reward_grant(uuid, text, text, int, text)',
      'referral_milestones(uuid)', 'referral_qualified(uuid)', 'referral_available(uuid)', 'tickets_referral_count()',
      'profiles_referral_count()', 'referral_invitee_months()', 'shop_invite_reward(invoices)',
      'settle_invoice(uuid, boolean, text)', 'coupon_for(text, uuid, text, text, boolean)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  -- signed-in callers (each checks the owner or the admin inside)
  foreach f in array array['coupon_check(uuid, text, text, text)', 'plan_order(uuid, text, text, text, text)', 'admin_coupons()',
      'admin_coupon_save(text, text, int, timestamptz, text[], text[], text, boolean)', 'admin_coupon_set_active(text, boolean)',
      'shop_referrals(uuid)', 'shop_invite_info(uuid)', 'shop_apply_referral(uuid, text)', 'admin_referral_settings()',
      'admin_set_invitee_reward(int)', 'admin_reward_refuse(uuid, text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
