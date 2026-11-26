-- Coupon codes for the barber's plan («كوبون كود»). The owner of احلقلي (admin) makes them, e.g.
-- MH50 = 50% off, MH100 = free. The barber types one when subscribing; the order's price drops by
-- that percent. A 100% coupon needs no payment: the plan starts at once.
-- Uses are counted from the orders that carry the code (pending or paid), so a cancelled order frees its use.

create table if not exists coupons (
  code text primary key check (code ~ '^[A-Z0-9_-]{3,20}$'),
  pct int not null check (pct between 1 and 100),
  active boolean not null default true,
  max_uses int check (max_uses is null or max_uses between 1 and 100000),
  expires_at timestamptz,
  note text not null default '' check (length(note) <= 80),
  created_at timestamptz not null default now()
);
alter table coupons enable row level security;   -- read and written only through the functions below

alter table invoices add column if not exists coupon text references coupons (code);
alter table invoices add column if not exists coupon_pct int check (coupon_pct is null or coupon_pct between 1 and 100);
alter table invoices drop constraint if exists invoices_usd_check;
alter table invoices add constraint invoices_usd_check check (usd >= 0);
alter table invoices drop constraint if exists invoices_provider_check;
alter table invoices add constraint invoices_provider_check check (provider in ('paymob', 'vodafone_cash', 'instapay', 'coupon'));

create or replace function coupon_norm(p_code text) returns text language sql immutable as $$
  select upper(regexp_replace(coalesce(p_code, ''), '\s', '', 'g'))
$$;

-- the percent a code gives now, or an error the screen shows (hint coupon_invalid)
create or replace function coupon_pct_of(p_code text) returns int
language plpgsql stable security definer set search_path = public as $$
declare c coupons; used int;
begin
  select * into c from coupons where code = coupon_norm(p_code);
  if c.code is null or not c.active or (c.expires_at is not null and c.expires_at < now()) then
    raise exception 'الكوبون ده مش صحيح أو خلص.' using errcode = 'P0001', hint = 'coupon_invalid';
  end if;
  if c.max_uses is not null then
    select count(*) into used from invoices where coupon = c.code and status in ('pending', 'paid');
    if used >= c.max_uses then raise exception 'الكوبون ده اتستخدم لآخره.' using errcode = 'P0001', hint = 'coupon_invalid'; end if;
  end if;
  return c.pct;
end $$;

-- the subscribe screen checks a code before ordering (the shop's owner)
create or replace function coupon_check(p_shop uuid, p_code text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  return jsonb_build_object('code', coupon_norm(p_code), 'pct', coupon_pct_of(p_code));
end $$;

-- plan_order with an optional coupon (replaces the 4-argument version; no overload)
drop function if exists plan_order(uuid, text, text, text);
create or replace function plan_order(p_shop uuid, p_plan text, p_cycle text, p_method text, p_coupon text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q jsonb; inv invoices; t jsonb := pay_targets(); pct int; code text; egp int; usd int; method text := p_method;
begin
  perform require_owner(p_shop);
  q := plan_quote_for(p_shop, p_plan, p_cycle);
  if q->>'egp' is null then raise exception 'سعر الاشتراك بالجنيه لسه ما اتحددش. كلّم الدعم.' using errcode = 'P0001'; end if;
  if nullif(coupon_norm(p_coupon), '') is not null then
    pct := coupon_pct_of(p_coupon);
    code := coupon_norm(p_coupon);
  end if;
  egp := round((q->>'egp')::int * (100 - coalesce(pct, 0)) / 100.0);
  usd := round((q->>'usd')::int * (100 - coalesce(pct, 0)) / 100.0);
  if egp = 0 then
    method := 'coupon';   -- nothing to pay
  else
    if p_method not in ('vodafone_cash', 'instapay') then raise exception 'اختار فودافون كاش أو إنستاباي.' using errcode = 'P0001'; end if;
    if (p_method = 'vodafone_cash' and t->>'vodafone' is null) or (p_method = 'instapay' and t->>'instapay' is null and t->>'instapay_link' is null) then
      raise exception 'طريقة الدفع دي لسه مش متاحة. اختار التانية أو كلّم الدعم.' using errcode = 'P0001';
    end if;
  end if;
  perform 1 from shops where id = p_shop for update;
  if exists (select 1 from invoices where shop_id = p_shop and status = 'pending' and submitted_at is not null) then
    raise exception 'عندك دفعة بتتراجع دلوقتي. استنى التأكيد الأول.' using errcode = 'P0001';
  end if;
  update invoices set status = 'void' where shop_id = p_shop and status = 'pending';
  insert into invoices (shop_id, plan, cycle, usd, usd_full, discount_pct, egp_per_usd, rate_date, egp, provider, idempotency_key, coupon, coupon_pct)
  values (p_shop, p_plan, p_cycle, usd, (q->>'usd_full')::int, (q->>'discount_pct')::int, (q->>'egp_per_usd')::numeric,
          (q->>'rate_date')::timestamptz, egp, method, 'manual-' || gen_random_uuid(), code, pct)
  returning * into inv;
  if egp = 0 then
    perform settle_invoice(inv.id, true, 'coupon ' || code);   -- free: the plan starts now
    select * into inv from invoices where id = inv.id;
  end if;
  return to_jsonb(inv) || jsonb_build_object('plan_name', q->>'name', 'targets', t, 'free', egp = 0);
end $$;

-- admin: list (with uses) and save
create or replace function admin_coupons() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'pct', c.pct, 'active', c.active, 'max_uses', c.max_uses,
           'expires_at', c.expires_at, 'note', c.note,
           'uses', (select count(*) from invoices i where i.coupon = c.code and i.status in ('pending', 'paid'))) order by c.created_at desc)
         from coupons c), '[]'::jsonb);
end $$;

create or replace function admin_coupon_save(p_code text, p_pct int, p_active boolean default true, p_max_uses int default null,
                                             p_expires_at timestamptz default null, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare k text := coupon_norm(p_code);
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if k !~ '^[A-Z0-9_-]{3,20}$' then raise exception 'الكود من ٣ لـ ٢٠ حرف إنجليزي أو رقم.' using errcode = 'P0001'; end if;
  if p_pct is null or p_pct not between 1 and 100 then raise exception 'الخصم من ١ لـ ١٠٠٪.' using errcode = 'P0001'; end if;
  insert into coupons (code, pct, active, max_uses, expires_at, note)
  values (k, p_pct, coalesce(p_active, true), p_max_uses, p_expires_at, left(trim(coalesce(p_note, '')), 80))
  on conflict (code) do update set pct = excluded.pct, active = excluded.active, max_uses = excluded.max_uses,
    expires_at = excluded.expires_at, note = excluded.note;
end $$;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function coupon_pct_of(text) from public, anon, authenticated;
    revoke all on function coupon_check(uuid, text) from public, anon;
    grant execute on function coupon_check(uuid, text) to authenticated;
    revoke all on function plan_order(uuid, text, text, text, text) from public, anon;
    grant execute on function plan_order(uuid, text, text, text, text) to authenticated;
    revoke all on function admin_coupons() from public, anon;
    grant execute on function admin_coupons() to authenticated;
    revoke all on function admin_coupon_save(text, int, boolean, int, timestamptz, text) from public, anon;
    grant execute on function admin_coupon_save(text, int, boolean, int, timestamptz, text) to authenticated;
  end if;
end $$;
