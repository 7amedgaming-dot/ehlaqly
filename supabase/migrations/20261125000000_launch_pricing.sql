-- Launch offer (replaces the flat 50% discount):
--   month 1: free (the trial is now one month from admin activation),
--   month 2: the shop's FIRST paid monthly invoice is 50% off,
--   month 3 on: normal price. Yearly = 10 months at the normal price (no extra discount).
-- plans.discount_pct now means "first paid month discount".

update plans set discount_pct = 50 where active;

/** Activation starts a one-month free trial (was 7 days). */
create or replace function admin_set_verified(p_shop uuid, p_verified boolean) returns void
language plpgsql security definer set search_path = public as $$
declare was boolean;
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select is_verified into was from shops where id = p_shop for update;
  update shops set is_verified = p_verified where id = p_shop;
  if p_verified and not coalesce(was, false) then
    update subscriptions set trial_ends_at = greatest(coalesce(trial_ends_at, now()), now() + interval '1 month'), updated_at = now()
    where shop_id = p_shop and status = 'trial';
  end if;
end $$;

-- shops already on the 7-day trial get the rest of their free month
update subscriptions set trial_ends_at = trial_ends_at + interval '23 days', updated_at = now()
where status = 'trial' and trial_ends_at > now();

/** Normal price of a plan (no discount), with the first-month discount shown separately. */
create or replace function plan_quote(p_plan text, p_cycle text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pl plans; fx fx_rates; full_ int; intro numeric;
begin
  select * into pl from plans where key = p_plan and active;
  if pl.key is null then raise exception 'الباقة دي مش موجودة.' using errcode = 'P0001'; end if;
  if p_cycle not in ('month', 'year') then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  select * into fx from fx_rates order by set_at desc limit 1;
  full_ := case when p_cycle = 'year' then pl.usd * 10 else pl.usd end;
  intro := round(pl.usd * (100 - pl.discount_pct) / 100.0, 2);
  return jsonb_build_object('plan', pl.key, 'name', pl.name, 'cycle', p_cycle, 'usd', full_, 'usd_full', full_, 'discount_pct', 0,
    'intro_pct', case when p_cycle = 'month' then pl.discount_pct else 0 end,
    'intro_usd', case when p_cycle = 'month' then intro end,
    'egp_per_usd', fx.egp_per_usd, 'rate_date', fx.set_at,
    'egp', case when fx.id is null then null else (ceil(full_ * fx.egp_per_usd / 5) * 5)::int end,
    'egp_full', case when fx.id is null then null else (ceil(full_ * fx.egp_per_usd / 5) * 5)::int end,
    'intro_egp', case when fx.id is null or p_cycle <> 'month' then null else (ceil(intro * fx.egp_per_usd / 5) * 5)::int end,
    'period_end', add_period(now(), p_cycle));
end $$;

/** The price THIS shop pays now: its first paid month is discounted, everything after is normal. */
create or replace function plan_quote_for(p_shop uuid, p_plan text, p_cycle text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q jsonb := plan_quote(p_plan, p_cycle); first_ boolean;
begin
  first_ := p_cycle = 'month' and not exists (select 1 from invoices where shop_id = p_shop and status = 'paid');
  if first_ and (q->>'intro_pct')::int > 0 then
    q := q || jsonb_build_object('usd', ceil((q->>'intro_usd')::numeric)::int, 'egp', (q->>'intro_egp')::int,
                                 'discount_pct', (q->>'intro_pct')::int, 'first_month', true);
  else
    q := q || jsonb_build_object('first_month', false);
  end if;
  return q;
end $$;

drop function if exists plans_public();
/** Plans with prices for the plans screen; with p_shop the owner's own price (first month discount or not). */
create or replace function plans_public(p_shop uuid default null) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', p.key, 'name', p.name, 'tier', p.tier, 'mode', p.mode,
           'monthly_tickets', p.monthly_tickets,
           'month', case when p_shop is not null and is_shop_owner(p_shop) then plan_quote_for(p_shop, p.key, 'month') else plan_quote(p.key, 'month') end,
           'year', plan_quote(p.key, 'year')) order by p.sort), '[]'::jsonb)
  from plans p where p.active
$$;

create or replace function plan_order(p_shop uuid, p_plan text, p_cycle text, p_method text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q jsonb; inv invoices; t jsonb := pay_targets();
begin
  perform require_owner(p_shop);
  if p_method not in ('vodafone_cash', 'instapay') then raise exception 'اختار فودافون كاش أو إنستاباي.' using errcode = 'P0001'; end if;
  if (p_method = 'vodafone_cash' and t->>'vodafone' is null) or (p_method = 'instapay' and t->>'instapay' is null and t->>'instapay_link' is null) then
    raise exception 'طريقة الدفع دي لسه مش متاحة. اختار التانية أو كلّم الدعم.' using errcode = 'P0001';
  end if;
  q := plan_quote_for(p_shop, p_plan, p_cycle);
  if q->>'egp' is null then raise exception 'سعر الاشتراك بالجنيه لسه ما اتحددش. كلّم الدعم.' using errcode = 'P0001'; end if;
  perform 1 from shops where id = p_shop for update;
  if exists (select 1 from invoices where shop_id = p_shop and status = 'pending' and submitted_at is not null) then
    raise exception 'عندك دفعة بتتراجع دلوقتي. استنى التأكيد الأول.' using errcode = 'P0001';
  end if;
  update invoices set status = 'void' where shop_id = p_shop and status = 'pending';
  insert into invoices (shop_id, plan, cycle, usd, usd_full, discount_pct, egp_per_usd, rate_date, egp, provider, idempotency_key)
  values (p_shop, p_plan, p_cycle, (q->>'usd')::int, (q->>'usd_full')::int, (q->>'discount_pct')::int, (q->>'egp_per_usd')::numeric,
          (q->>'rate_date')::timestamptz, (q->>'egp')::int, p_method, 'manual-' || gen_random_uuid())
  returning * into inv;
  return to_jsonb(inv) || jsonb_build_object('plan_name', q->>'name', 'targets', t);
end $$;
