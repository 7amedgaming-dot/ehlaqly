-- Ehlaqly 2.0 integrations: barbers pay their plan online through Paymob (cards, wallets, Apple Pay), next to the
-- manual Vodafone Cash / InstaPay transfer. The server routes (/api/paymob/*) hold the keys; the browser never does.
-- * plan_order_with_provider: the live plan_order (20261212000233_prorated_plan_changes) with one more method,
--   'paymob', allowed only from the server (p_online). plan_order keeps working the same for the browser.
-- * paymob_create_order (service role): the plan order for the owner, marked 'paymob-…'.
-- * paymob_bind_order (service role): ties the Paymob order id to the invoice.
-- * paymob_confirm_order (service role): called by the signed webhook. Settles the invoice once when the amount
--   matches. Every transaction is logged once in paymob_events (a repeat is a no-op). A payment for an invoice
--   that is no longer pending (replaced, voided) is logged as 'unmatched' and the admins are told, so the money
--   is refunded or applied by hand; it never silently disappears.

alter table invoices add column if not exists paymob_order bigint unique;
alter table invoices drop constraint if exists invoices_paymob_order_check;
alter table invoices add constraint invoices_paymob_order_check
  check (paymob_order is null or (paymob_order > 0 and provider = 'paymob' and idempotency_key like 'paymob-%'));

create table if not exists paymob_events (
  transaction_id bigint primary key check (transaction_id > 0),
  order_id bigint not null,
  amount_cents bigint not null,
  invoice_id uuid references invoices (id) on delete set null,
  outcome text not null check (outcome in ('settled', 'repeat', 'unmatched')),
  at timestamptz not null default now()
);
create index if not exists paymob_events_invoice on paymob_events (invoice_id);
alter table paymob_events enable row level security;
revoke all on table paymob_events from public;

-- live version: 20261212000233_prorated_plan_changes (plan_order); adds the server-only 'paymob' method
create or replace function plan_order_with_provider(p_shop uuid, p_plan text, p_cycle text, p_method text, p_coupon text, p_online boolean) returns jsonb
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
    if p_method not in ('vodafone_cash', 'instapay') and not (p_online and p_method = 'paymob') then raise exception 'اختار فودافون كاش أو إنستاباي.' using errcode = 'P0001'; end if;
    if (p_method = 'vodafone_cash' and t->>'vodafone' is null) or (p_method = 'instapay' and t->>'instapay' is null and t->>'instapay_link' is null) then
      raise exception 'طريقة الدفع دي لسه مش متاحة. اختار التانية أو كلّم الدعم.' using errcode = 'P0001';
    end if;
  end if;
  insert into invoices (shop_id, plan, cycle, usd, usd_full, discount_pct, egp_per_usd, rate_date, egp, provider, idempotency_key,
                        coupon, coupon_pct, coupon_amount, free_months, ref_credits,
                        plan_change, change_from_plan, change_from_end)
  values (p_shop, p_plan, p_cycle, usd, (q->>'usd_full')::int, (q->>'discount_pct')::int, (q->>'egp_per_usd')::numeric,
          (q->>'rate_date')::timestamptz, egp, method, (case when p_online and method = 'paymob' then 'paymob-' else 'manual-' end) || gen_random_uuid(), code, nullif(pct, 0), nullif(amount, 0),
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

/** The browser's plan order: the same as before (Vodafone Cash / InstaPay, or a free code). */
create or replace function plan_order(p_shop uuid, p_plan text, p_cycle text, p_method text, p_coupon text default null) returns jsonb
language sql security definer set search_path = public as $$
  select plan_order_with_provider(p_shop, p_plan, p_cycle, p_method, p_coupon, false);
$$;

/** Server: a Paymob plan order for p_user, who must own the shop. Runs the same checks as the owner would. */
create or replace function paymob_create_order(p_user uuid, p_shop uuid, p_plan text, p_cycle text, p_coupon text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare prev_sub text := current_setting('request.jwt.claim.sub', true);
        prev_claims text := current_setting('request.jwt.claims', true);
        inv jsonb;
begin
  if not exists (select 1 from shops where id = p_shop and owner_id = p_user and deleted_at is null) then
    raise exception 'المحل ده مش متاح.' using errcode = 'P0001';
  end if;
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  inv := plan_order_with_provider(p_shop, p_plan, p_cycle, 'paymob', p_coupon, true);
  perform set_config('request.jwt.claim.sub', coalesce(prev_sub, ''), true);
  perform set_config('request.jwt.claims', coalesce(prev_claims, ''), true);
  return inv;
end $$;

/** Server: tie the Paymob order to the pending invoice. */
create or replace function paymob_bind_order(p_invoice uuid, p_shop uuid, p_order bigint) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  update invoices set paymob_order = p_order
  where id = p_invoice and shop_id = p_shop and status = 'pending'
    and provider = 'paymob' and idempotency_key like 'paymob-%' and paymob_order is null;
  return found;
end $$;

/** Server (signed webhook): a successful Paymob transaction. Returns the outcome. */
create or replace function paymob_confirm_order(p_order bigint, p_amount bigint, p_transaction bigint) returns text
language plpgsql security definer set search_path = public as $$
declare inv invoices; ev paymob_events; a record;
begin
  if p_order is null or p_order <= 0 or p_transaction is null or p_transaction <= 0 or p_amount is null or p_amount <= 0 then
    raise exception 'bad paymob callback' using errcode = 'P0001';
  end if;
  select * into ev from paymob_events where transaction_id = p_transaction;
  if ev.transaction_id is not null then return 'repeat'; end if;
  select * into inv from invoices where paymob_order = p_order;
  if inv.id is not null then
    perform 1 from shops where id = inv.shop_id for update;   -- the same lock order as checkout
    select * into inv from invoices where id = inv.id for update;
  end if;
  if inv.id is not null and inv.status = 'pending' and inv.egp::bigint * 100 = p_amount then
    perform settle_invoice(inv.id, true, 'paymob:' || p_transaction);
    insert into paymob_events (transaction_id, order_id, amount_cents, invoice_id, outcome)
    values (p_transaction, p_order, p_amount, inv.id, 'settled');
    return 'settled';
  end if;
  insert into paymob_events (transaction_id, order_id, amount_cents, invoice_id, outcome)
  values (p_transaction, p_order, p_amount, inv.id, 'unmatched');
  for a in select id from profiles where role = 'admin' and deleted_at is null loop
    perform notify_user(a.id, inv.shop_id, 'bell', 'دفعة Paymob محتاجة مراجعة',
      format('دفعة %s جنيه (عملية %s) ملهاش فاتورة مستنية. راجعها وارجعها أو طبّقها بإيدك.', p_amount / 100, p_transaction));
  end loop;
  return 'unmatched';
end $$;

do $$
begin
  revoke all on function plan_order_with_provider(uuid, text, text, text, text, boolean) from public;
  revoke all on function plan_order(uuid, text, text, text, text) from public;
  revoke all on function paymob_create_order(uuid, uuid, text, text, text), paymob_bind_order(uuid, uuid, bigint),
    paymob_confirm_order(bigint, bigint, bigint) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table paymob_events from anon;
    revoke all on function plan_order_with_provider(uuid, text, text, text, text, boolean), plan_order(uuid, text, text, text, text),
      paymob_create_order(uuid, uuid, text, text, text), paymob_bind_order(uuid, uuid, bigint), paymob_confirm_order(bigint, bigint, bigint) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on table paymob_events from authenticated;
    revoke all on function plan_order_with_provider(uuid, text, text, text, text, boolean),
      paymob_create_order(uuid, uuid, text, text, text), paymob_bind_order(uuid, uuid, bigint), paymob_confirm_order(bigint, bigint, bigint) from authenticated;
    grant execute on function plan_order(uuid, text, text, text, text) to authenticated;
  end if;
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function paymob_create_order(uuid, uuid, text, text, text), paymob_bind_order(uuid, uuid, bigint),
      paymob_confirm_order(bigint, bigint, bigint) to service_role;
  end if;
end $$;
