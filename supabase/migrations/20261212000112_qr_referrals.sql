-- Customers a barber brings with his QR (or his shop link) earn him plan discounts.
-- A customer counts for the shop whose page brought them, once, when they (1) made an account on احلقلي
-- (2) confirmed their phone number and (3) finished one visit at that shop. Each counted customer =
-- 10% off the shop's next monthly payment, up to 100% (10 customers = a free month); the rest wait for
-- the month after. Credits are spent when an order uses them (pending or paid orders hold them).

create table if not exists referrals (
  customer_id uuid primary key references profiles (id) on delete cascade,   -- one shop per customer, ever
  shop_id uuid not null references shops (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists referrals_shop on referrals (shop_id);
alter table referrals enable row level security;   -- through the functions below only

alter table invoices add column if not exists ref_credits int not null default 0 check (ref_credits between 0 and 10);

-- After sign-in the app tells which shop's page brought this person (remembered on the device).
-- Only a new account (made in the last 30 days), only once, never for the shop's own staff.
create or replace function referral_claim(p_shop uuid) returns boolean
language plpgsql security definer set search_path = public, auth as $$
declare me uuid := require_user(); made timestamptz;
begin
  if p_shop is null or not exists (select 1 from shops where id = p_shop and deleted_at is null) then return false; end if;
  if exists (select 1 from referrals where customer_id = me) then return false; end if;
  if exists (select 1 from profiles where id = me and role <> 'customer') then return false; end if;
  if is_shop_staff(p_shop) then return false; end if;
  select (to_jsonb(u) ->> 'created_at')::timestamptz into made from auth.users u where u.id = me;
  if made is null or made < now() - interval '30 days' then return false; end if;
  insert into referrals (customer_id, shop_id) values (me, p_shop) on conflict do nothing;
  return true;
end $$;

-- Every shop has an invite code («كود الدعوة») the customer can type instead of scanning the QR.
-- 6 letters/digits without look-alikes (no 0/O, 1/I). Browser roles can't read the column; the owner
-- gets it from shop_referrals.
create or replace function gen_ref_code() returns text language plpgsql volatile as $$
declare chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; c text;
begin
  loop
    c := '';
    for i in 1..6 loop c := c || substr(chars, 1 + floor(random() * length(chars))::int, 1); end loop;
    exit when not exists (select 1 from shops where ref_code = c);
  end loop;
  return c;
end $$;
alter table shops add column if not exists ref_code text unique;
update shops set ref_code = gen_ref_code() where ref_code is null;
create or replace function shops_ref_code() returns trigger language plpgsql as $$
begin
  if new.ref_code is null then new.ref_code := gen_ref_code(); end if;
  return new;
end $$;
drop trigger if exists shops_ref_code on shops;
create trigger shops_ref_code before insert on shops for each row execute function shops_ref_code();

-- «عندك كود دعوة؟» in «حسابي»: the same rules as the QR, by code
create or replace function referral_claim_code(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s shops;
begin
  perform require_user();
  select * into s from shops where ref_code = upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g')) and deleted_at is null;
  if s.id is null then raise exception 'الكود ده مش صحيح.' using errcode = 'P0001', hint = 'ref_invalid'; end if;
  if not referral_claim(s.id) then
    raise exception 'الكود ده ينفع لحساب جديد بس، ومرة واحدة.' using errcode = 'P0001', hint = 'ref_used';
  end if;
  return jsonb_build_object('shop', s.name);
end $$;

-- customers this shop brought who now count: phone confirmed + one finished visit at the shop
create or replace function referral_qualified(p_shop uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from referrals r
  join profiles p on p.id = r.customer_id and p.phone_verified and p.deleted_at is null
  where r.shop_id = p_shop
    and exists (select 1 from tickets t where t.shop_id = p_shop and t.customer_id = r.customer_id and t.status in ('done', 'paid'))
$$;

create or replace function referral_available(p_shop uuid) returns int
language sql stable security definer set search_path = public as $$
  select greatest(0, referral_qualified(p_shop)
    - coalesce((select sum(ref_credits) from invoices where shop_id = p_shop and status in ('pending', 'paid')), 0))::int
$$;

-- the owner's numbers for the desk card and the subscribe screen
create or replace function shop_referrals(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare avail int;
begin
  perform require_owner(p_shop);
  avail := referral_available(p_shop);
  return jsonb_build_object(
    'code', (select ref_code from shops where id = p_shop),
    'joined', (select count(*) from referrals where shop_id = p_shop),
    'qualified', referral_qualified(p_shop),
    'used', coalesce((select sum(ref_credits) from invoices where shop_id = p_shop and status in ('pending', 'paid')), 0),
    'available', avail,
    'next_pct', least(avail, 10) * 10);
end $$;

-- plan_order: the coupon (plan_coupons) plus the shop's referral credits on a monthly order
drop function if exists plan_order(uuid, text, text, text, text);
create or replace function plan_order(p_shop uuid, p_plan text, p_cycle text, p_method text, p_coupon text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q jsonb; inv invoices; t jsonb := pay_targets(); pct int; code text; egp int; usd int; method text := p_method; refs int := 0; total int;
begin
  perform require_owner(p_shop);
  q := plan_quote_for(p_shop, p_plan, p_cycle);
  if q->>'egp' is null then raise exception 'سعر الاشتراك بالجنيه لسه ما اتحددش. كلّم الدعم.' using errcode = 'P0001'; end if;
  if nullif(coupon_norm(p_coupon), '') is not null then
    pct := coupon_pct_of(p_coupon);
    code := coupon_norm(p_coupon);
  end if;
  perform 1 from shops where id = p_shop for update;
  if exists (select 1 from invoices where shop_id = p_shop and status = 'pending' and submitted_at is not null) then
    raise exception 'عندك دفعة بتتراجع دلوقتي. استنى التأكيد الأول.' using errcode = 'P0001';
  end if;
  update invoices set status = 'void' where shop_id = p_shop and status = 'pending';   -- frees credits an old order held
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

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function referral_qualified(uuid) from public, anon, authenticated;
    revoke all on function referral_available(uuid) from public, anon, authenticated;
    revoke all on function referral_claim(uuid) from public, anon;
    grant execute on function referral_claim(uuid) to authenticated;
    revoke all on function referral_claim_code(text) from public, anon;
    grant execute on function referral_claim_code(text) to authenticated;
    revoke all on function gen_ref_code() from public, anon, authenticated;
    revoke all on function shop_referrals(uuid) from public, anon;
    grant execute on function shop_referrals(uuid) to authenticated;
    revoke all on function plan_order(uuid, text, text, text, text) from public, anon;
    grant execute on function plan_order(uuid, text, text, text, text) to authenticated;
  end if;
end $$;
