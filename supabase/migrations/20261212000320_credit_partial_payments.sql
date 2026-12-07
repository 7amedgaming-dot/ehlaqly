-- Ehlaqly 2.0 decision 37 (R14.8 / R16.3): a credit (آجل) invoice can be paid in parts.
-- * receipt_credit_payments: every payment on a credit invoice (amount, method, when, who). Private: read only
--   through shop_debts. Old full collections are copied in, so the history is complete.
-- * receipts.credit_paid: the sum paid so far. What is still owed = total - credit_paid. The invoice is closed
--   (credit_paid_at, credit_paid_method) only when the last part is paid.
-- * pos_collect(p_receipt, p_pay, p_amount): p_amount null = everything left. Each part enters the money account of
--   its method as a ledger row of the invoice (voiding the invoice voids them, as before). A payment is not a new
--   sale: the sale was counted once, on the invoice's day.
-- * Every place that summed open credit now sums what is still owed: shop_debts, shop_customer_get, acc_report,
--   home_period_numbers (owed at the end of the period), pos_sell (the credit limit).
-- * pos_edit refuses a credit invoice that has any payment (editing voids it, and the payments with it).
-- Functions copied from their live versions: pos_sell (314), shop_customer_get (252), acc_report (253),
-- home_period_numbers (232), pos_edit and shop_debts (154 / 153).

alter table receipts add column if not exists credit_paid int not null default 0 check (credit_paid >= 0);

create table if not exists receipt_credit_payments (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  receipt_id uuid not null references receipts (id) on delete cascade,
  amount int not null check (amount > 0),
  method text not null check (method in ('cash', 'card', 'wallet', 'vodafone_cash', 'instapay', 'other')),
  at timestamptz not null default now(),
  created_by uuid references profiles (id)
);
create index if not exists receipt_credit_payments_receipt on receipt_credit_payments (receipt_id, at);
create index if not exists receipt_credit_payments_shop on receipt_credit_payments (shop_id);
create index if not exists receipt_credit_payments_by on receipt_credit_payments (created_by);
alter table receipt_credit_payments enable row level security;
revoke all on table receipt_credit_payments from public;

-- the full collections made before this migration
insert into receipt_credit_payments (shop_id, receipt_id, amount, method, at, created_by)
select r.shop_id, r.id, r.total, coalesce(r.credit_paid_method, 'cash'), r.credit_paid_at, r.credit_paid_by
from receipts r
where r.pay_method = 'credit' and r.credit_paid_at is not null and r.total > 0
  and not exists (select 1 from receipt_credit_payments p where p.receipt_id = r.id);
update receipts set credit_paid = total where pay_method = 'credit' and credit_paid_at is not null and credit_paid <> total;

drop function if exists pos_collect(uuid, text);

/** Pay a credit invoice, all of what is left (p_amount null) or a part of it. */
create or replace function pos_collect(p_receipt uuid, p_pay text default 'cash', p_amount int default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r receipts; left_ int; amt int;
begin
  select * into r from receipts where id = p_receipt;
  if r.id is null then raise exception 'الفاتورة دي مش موجودة.' using errcode = 'P0001'; end if;
  perform require_shop_perm(r.shop_id, 'pos');
  if coalesce(p_pay, '') not in ('cash', 'card', 'wallet', 'vodafone_cash', 'instapay', 'other') then
    raise exception 'طريقة دفع مش مظبوطة.' using errcode = 'P0001';
  end if;
  select * into r from receipts where id = p_receipt for update;
  if r.pay_method <> 'credit' then raise exception 'الفاتورة دي مش آجل.' using errcode = 'P0001'; end if;
  if r.voided_at is not null then raise exception 'الفاتورة دي اتلغت.' using errcode = 'P0001'; end if;
  if r.credit_paid_at is not null then return to_jsonb(r); end if;   -- a second tap does nothing
  left_ := r.total - r.credit_paid;
  amt := coalesce(p_amount, left_);
  if amt < 1 or amt > left_ then
    raise exception 'المبلغ من 1 لـ % جنيه.', left_ using errcode = 'P0001', hint = 'bad_amount';
  end if;
  insert into receipt_credit_payments (shop_id, receipt_id, amount, method, created_by)
  values (r.shop_id, r.id, amt, p_pay, auth.uid());
  update receipts set credit_paid = credit_paid + amt,
    credit_paid_at = case when credit_paid + amt >= total then now() end,
    credit_paid_method = case when credit_paid + amt >= total then p_pay end,
    credit_paid_by = case when credit_paid + amt >= total then auth.uid() end
  where id = r.id returning * into r;
  insert into acc_ledger (shop_id, at, kind, amount, to_account, receipt_id, note, created_by)
  values (r.shop_id, now(), 'sale', amt, acc_account_for(r.shop_id, p_pay), r.id,
          case when r.credit_paid_at is not null and amt = r.total then 'تحصيل آجل فاتورة #' || r.no
               else 'دفعة من آجل فاتورة #' || r.no end, auth.uid());
  return to_jsonb(r);
end $$;

/** Who owes the shop (R7.3, R13.2, decision 37): what is still owed per customer, each open invoice with its payments. */
create or replace function shop_debts(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_shop_perm(p_shop, 'pos');
  return jsonb_build_object(
    'total', (select coalesce(sum(total - credit_paid), 0) from receipts where shop_id = p_shop and pay_method = 'credit' and credit_paid_at is null and voided_at is null),
    'limit', coalesce((select credit_limit from acc_settings where shop_id = p_shop), 0),
    'customers', coalesce((select jsonb_agg(x order by (x->>'owed')::int desc) from (
      select jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'owed', sum(r.total - r.credit_paid),
        'invoices', jsonb_agg(jsonb_build_object('id', r.id, 'no', r.no, 'total', r.total, 'paid', r.credit_paid,
          'left', r.total - r.credit_paid, 'at', r.created_at,
          'payments', (select coalesce(jsonb_agg(jsonb_build_object('amount', p.amount, 'method', p.method, 'at', p.at) order by p.at), '[]'::jsonb)
                       from receipt_credit_payments p where p.receipt_id = r.id)) order by r.created_at)) x
      from receipts r join shop_customers c on c.id = r.customer_id
      where r.shop_id = p_shop and r.pay_method = 'credit' and r.credit_paid_at is null and r.voided_at is null
      group by c.id) y), '[]'::jsonb));
end $$;

-- live version: 20261212000314_service_bundles_options; the credit limit counts what is still owed
create or replace function pos_sell(p_shop uuid, p_key text, p_lines jsonb, p_discount int default 0, p_pay text default 'cash',
                                    p_customer uuid default null, p_name text default '', p_phone text default null,
                                    p_source text default null, p_ticket uuid default null, p_barber text default '', p_note text default '',
                                    p_payments jsonb default null, p_tip int default 0, p_account uuid default null,
                                    p_promo text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops; r receipts; t tickets; it jsonb; ln jsonb; clean jsonb := '[]'::jsonb; sub int := 0; no_ int; ph text;
        q int; pr int; nm text; k_ text; i shop_items; c shop_customers; src text; cust uuid; tkt_keys text[] := '{}';
        left_keys text[] := '{}'; left_amt int := 0; cur_sum int := 0; bp int; pos_ int; gift int;
        pays jsonb := null; pp jsonb; psum int := 0; lim int; owed int;
        st acc_settings; free_hand boolean; wch uuid; tch uuid;
        opt shop_service_options; bd shop_bundles; bsum int; brest int; bi int; bk text; bpr int; pr2 int; ld int; ldsum int := 0; wk text; overrides jsonb := '[]'::jsonb;
        pm shop_promos; pdisc int := 0; acct acc_accounts;
begin
  perform require_shop_perm(p_shop, 'pos');   -- R26: roles without «pos» (the accountant) don't sell
  if p_key is null or p_key !~ '^[A-Za-z0-9_-]{8,64}$' then raise exception 'مفتاح البيع مش مظبوط.' using errcode = 'P0001'; end if;
  select * into r from receipts where shop_id = p_shop and idem_key = p_key;
  if r.id is not null then return to_jsonb(r) || jsonb_build_object('shop_name', (select name from shops where id = p_shop), 'repeat', true); end if;
  select * into s from shops where id = p_shop for update;   -- one sale at a time per shop
  select * into r from receipts where shop_id = p_shop and idem_key = p_key;
  if r.id is not null then return to_jsonb(r) || jsonb_build_object('shop_name', s.name, 'shop_area', s.area, 'repeat', true); end if;

  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'السلة فاضية.' using errcode = 'P0001';
  end if;
  if jsonb_array_length(p_lines) > 40 then raise exception 'الفاتورة فيها حاجات كتير.' using errcode = 'P0001'; end if;
  select * into st from acc_settings where shop_id = p_shop;
  free_hand := shop_role(p_shop) in ('owner', 'admin', 'manager');
  if coalesce(p_tip, 0) not between 0 and 100000 then raise exception 'البقشيش مش مظبوط.' using errcode = 'P0001'; end if;
  if coalesce(p_pay, 'cash') not in ('cash', 'card', 'wallet', 'vodafone_cash', 'instapay', 'other', 'split', 'credit') then
    raise exception 'طريقة دفع مش مظبوطة.' using errcode = 'P0001';
  end if;

  if p_ticket is not null then
    select * into t from tickets where id = p_ticket and shop_id = p_shop for update;
    if t.id is null then raise exception 'الحجز ده مش في محلك.' using errcode = 'P0001'; end if;
    if exists (select 1 from receipts where ticket_id = p_ticket and voided_at is null) then
      raise exception 'الحجز ده اتعمله فاتورة قبل كده.' using errcode = 'P0001';
    end if;
    if t.status not in ('queued', 'called', 'serving', 'done', 'paid') then
      raise exception 'الحجز ده مش جاهز للحساب.' using errcode = 'P0001';
    end if;
    tkt_keys := t.services;
    left_keys := coalesce(t.services, '{}');
    left_amt := greatest(coalesce(t.price, 0), 0);
    tch := coalesce(t.chair_id, t.preferred_chair_id);
    select coalesce(sum(svc_price_for(s, k, tch)), 0) into cur_sum from unnest(left_keys) k;
  end if;

  for it in select * from jsonb_array_elements(p_lines) loop
    k_ := coalesce(it->>'kind', 'service');
    if it->>'qty' is not null and (it->>'qty') !~ '^[0-9]{1,2}$' then raise exception 'الكمية من 1 لـ 99.' using errcode = 'P0001'; end if;
    q := coalesce((it->>'qty')::int, 1);
    if q not between 1 and 99 then raise exception 'الكمية من 1 لـ 99.' using errcode = 'P0001'; end if;
    if k_ = 'service' then
      if not exists (select 1 from service_catalog where key = it->>'key' and (shop_id is null or shop_id = p_shop)) then
        raise exception 'خدمة مش معروفة.' using errcode = 'P0001';
      end if;
      if not svc_offered(p_shop, it->>'key') and not ((it->>'key') = any (tkt_keys)) then
        raise exception 'الخدمة دي مش متاحة في المحل.' using errcode = 'P0001';
      end if;
      nm := (select name from service_catalog where key = it->>'key');
      -- R13.5: the price of the one worker named on the line (a shared line «أ + ب» keeps the shop price),
      -- else of the booking's barber for a booked service
      wch := case when position(' + ' in coalesce(it->>'worker', '')) = 0 then
               (select id from chairs where shop_id = p_shop and barber_name = nullif(trim(coalesce(it->>'worker', '')), '') order by position limit 1) end;
      pr := svc_price_for(s, it->>'key', coalesce(wch, case when (it->>'key') = any (tkt_keys) then tch end));
      pos_ := array_position(left_keys, it->>'key');
      if pos_ is not null then
        -- one unit from the booking, at its share of the booked price
        bp := case when cardinality(left_keys) = 1 then left_amt
                   when cur_sum > 0 then least(left_amt, round(pr::numeric * t.price / cur_sum)::int)
                   else 0 end;
        left_amt := left_amt - bp;
        left_keys := left_keys[1:pos_ - 1] || left_keys[pos_ + 1:];
        clean := clean || jsonb_build_array(jsonb_build_object('kind', 'service', 'key', it->>'key', 'name', nm, 'price', bp, 'qty', 1, 'total', bp, 'booked', true));
        sub := sub + bp;
        q := q - 1;
        continue when q = 0;
      end if;
      ln := jsonb_build_object('kind', 'service', 'key', it->>'key', 'name', nm, 'price', pr, 'qty', q, 'total', pr * q);
    elsif k_ in ('product', 'drink') then
      if coalesce(it->>'item_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'صنف مش معروف.' using errcode = 'P0001'; end if;
      select * into i from shop_items where id = (it->>'item_id')::uuid and shop_id = p_shop and kind = k_ for update;
      if i.id is null then raise exception 'صنف مش معروف.' using errcode = 'P0001'; end if;
      if not i.active then raise exception '«%» مش متاح دلوقتي.', i.name using errcode = 'P0001'; end if;
      if i.track_stock then
        if i.stock < q then raise exception 'المخزون مش مكفي: «%» فاضل منه %.', i.name, i.stock using errcode = 'P0001'; end if;
        update shop_items set stock = stock - q where id = i.id returning * into i;
      end if;
      pr := i.price;
      ln := jsonb_build_object('kind', i.kind, 'item_id', i.id, 'name', i.name, 'price', pr, 'qty', q, 'total', pr * q,
                               'stock_after', case when i.track_stock then i.stock end);
    elsif k_ = 'custom' then
      nm := left(nullif(trim(coalesce(it->>'name', '')), ''), 40);
      if nm is null then raise exception 'اكتب اسم الحاجة.' using errcode = 'P0001'; end if;
      if coalesce(it->>'price', '') !~ '^[0-9]{1,6}$' then raise exception 'السعر مش مظبوط.' using errcode = 'P0001'; end if;
      pr := (it->>'price')::int;
      if pr is null or pr not between 0 and 100000 then raise exception 'السعر مش مظبوط.' using errcode = 'P0001'; end if;
      ln := jsonb_build_object('kind', 'custom', 'name', nm, 'price', pr, 'qty', q, 'total', pr * q);
    elsif k_ = 'option' then
      -- R13.5 an add-on to a service (e.g. long hair), sold as its own line at the owner's price
      if coalesce(it->>'option_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'إضافة مش معروفة.' using errcode = 'P0001'; end if;
      select * into opt from shop_service_options where id = (it->>'option_id')::uuid and shop_id = p_shop and active;
      if opt.id is null or not svc_offered(p_shop, opt.key) then raise exception 'الإضافة دي مش متاحة.' using errcode = 'P0001'; end if;
      nm := left((select name from service_catalog where key = opt.key) || ' · ' || opt.name, 60);
      pr := opt.price;
      ln := jsonb_build_object('kind', 'custom', 'name', nm, 'price', pr, 'qty', q, 'total', pr * q, 'option_id', opt.id);
    elsif k_ = 'bundle' then
      -- R13.5 a bundle: its services, each at its share of the bundle price (by the shop prices, the last takes the rest)
      if coalesce(it->>'bundle_id', '') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then raise exception 'باقة مش معروفة.' using errcode = 'P0001'; end if;
      select * into bd from shop_bundles where id = (it->>'bundle_id')::uuid and shop_id = p_shop and active;
      if bd.id is null or exists (select 1 from unnest(bd.services) x where not svc_offered(p_shop, x)) then
        raise exception 'الباقة دي مش متاحة.' using errcode = 'P0001';
      end if;
      wk := nullif(trim(coalesce(it->>'worker', '')), '');
      if wk is not null and (cardinality(string_to_array(wk, ' + ')) > 3
         or exists (select 1 from unnest(string_to_array(wk, ' + ')) w where not exists (select 1 from chairs where shop_id = p_shop and barber_name = w))) then
        raise exception 'الحلاق ده مش في المحل.' using errcode = 'P0001';
      end if;
      select coalesce(sum(svc_price(s, x)), 0) into bsum from unnest(bd.services) x;
      brest := bd.price; bi := 0;
      foreach bk in array bd.services loop
        bi := bi + 1;
        bpr := case when bi = cardinality(bd.services) then brest
                    when bsum > 0 then least(brest, round(svc_price(s, bk)::numeric * bd.price / bsum)::int) else 0 end;
        brest := brest - bpr;
        clean := clean || jsonb_build_array(jsonb_build_object('kind', 'service', 'key', bk, 'name', (select name from service_catalog where key = bk),
          'price', bpr, 'qty', q, 'total', bpr * q, 'bundle', bd.name)
          || case when wk is not null then jsonb_build_object('worker', left(wk, 60)) else '{}'::jsonb end);
      end loop;
      sub := sub + bd.price * q;
      continue;
    else
      raise exception 'نوع مش معروف.' using errcode = 'P0001';
    end if;
    -- R14.4 its own price (owner / manager), logged
    if k_ <> 'custom' and it ? 'price' and (it->>'price') is not null then
      if (it->>'price') !~ '^[0-9]{1,6}$' or (it->>'price')::int > 100000 then raise exception 'السعر مش مظبوط.' using errcode = 'P0001'; end if;
      pr2 := (it->>'price')::int;
      if pr2 <> pr then
        if not free_hand then raise exception 'تغيير السعر لصاحب المحل أو المدير بس.' using errcode = 'P0001', hint = 'role_denied'; end if;
        overrides := overrides || jsonb_build_array(jsonb_build_object('name', ln->>'name', 'list_price', pr, 'price', pr2, 'qty', q));
        ln := ln || jsonb_build_object('price', pr2, 'total', pr2 * q, 'list_price', pr);
        pr := pr2;
      end if;
    end if;
    -- R14.5 a discount on the line; a line given away needs a reason
    if it ? 'disc' and (it->>'disc') is not null then
      if (it->>'disc') !~ '^[0-9]{1,6}$' or (it->>'disc')::int > pr * q then raise exception 'خصم السطر أكبر من سعره.' using errcode = 'P0001'; end if;
      ld := (it->>'disc')::int;
      if ld > 0 and ld = pr * q and length(trim(coalesce(it->>'free_reason', ''))) < 2 then
        raise exception '«%» ببلاش؟ اكتب السبب.', ln->>'name' using errcode = 'P0001';
      end if;
      if ld > 0 then
        ln := ln || jsonb_build_object('disc', ld) || case when ld = pr * q then jsonb_build_object('free_reason', left(trim(it->>'free_reason'), 80)) else '{}'::jsonb end;
        ldsum := ldsum + ld;
      end if;
    end if;
    -- R14.3 the worker who did this line
    wk := nullif(trim(coalesce(it->>'worker', '')), '');
    if wk is not null then
      -- «أحمد + علي»: the line is shared, and so is its commission (R17.4)
      if cardinality(string_to_array(wk, ' + ')) > 3
         or exists (select 1 from unnest(string_to_array(wk, ' + ')) w where not exists (select 1 from chairs where shop_id = p_shop and barber_name = w)) then
        raise exception 'الحلاق ده مش في المحل.' using errcode = 'P0001';
      end if;
      ln := ln || jsonb_build_object('worker', left(wk, 60));
    end if;
    clean := clean || jsonb_build_array(ln);
    sub := sub + pr * q;
  end loop;
  if sub > 1000000 then raise exception 'الحساب كبير أوي.' using errcode = 'P0001'; end if;
  if coalesce(p_discount, 0) < 0 then raise exception 'الخصم مش مظبوط.' using errcode = 'P0001'; end if;
  -- R14.5 a shop promo code
  if nullif(trim(coalesce(p_promo, '')), '') is not null then
    select * into pm from shop_promos where shop_id = p_shop and code = upper(trim(p_promo)) for update;
    if pm.id is null or not pm.active or pm.expires_at <= now() or (pm.max_uses is not null and pm.used >= pm.max_uses) then
      raise exception 'الكود ده مش شغال.' using errcode = 'P0001';
    end if;
    pdisc := case when pm.kind = 'pct' then floor((sub - ldsum - coalesce(p_discount, 0)) * pm.value / 100.0)::int
                  else least(pm.value, sub - ldsum - coalesce(p_discount, 0)) end;
    update shop_promos set used = used + 1 where id = pm.id;
  end if;
  p_discount := coalesce(p_discount, 0) + ldsum + greatest(pdisc, 0);
  if p_discount > sub then raise exception 'الخصم أكبر من الحساب.' using errcode = 'P0001'; end if;
  -- R14.5 the staff cap (owner / manager are not capped; a promo code is the owner's own offer)
  if not free_hand and (p_discount - greatest(pdisc, 0)) * 100 > sub * coalesce(st.max_discount_pct, 100) then
    raise exception 'أقصى خصم مسموح لك % في المية. كلّم صاحب المحل.', coalesce(st.max_discount_pct, 100) using errcode = 'P0001', hint = 'role_denied';
  end if;

  -- Apply the first service only once, using its line price from the booking.
  if t.id is not null and (t.loyalty_reward or (t.status in ('queued', 'called', 'serving') and loyalty_free_next(t.shop_id, t.customer_id))) then
    select (line->>'price')::int into gift from jsonb_array_elements(clean) with ordinality items(line, ord)
    where line->>'kind' = 'service' and (coalesce(cardinality(t.services), 0) = 0
      or (line->>'key' = t.services[1] and line->>'booked' = 'true')) order by ord limit 1;
    p_discount := greatest(coalesce(p_discount, 0), case when t.checkout_managed
      then least(coalesce(t.pay_discount, 0), coalesce(gift, 0))
      else coalesce(loyalty_gift(t.shop_id, gift), 0) end);
  end if;

  -- the customer: picked from the book, or found / added by phone
  ph := clean_phone(p_phone);
  if p_customer is not null then
    select * into c from shop_customers where id = p_customer and shop_id = p_shop;
    if c.id is null then raise exception 'الزبون ده مش في دفترك.' using errcode = 'P0001'; end if;
  elsif ph is not null then
    select * into c from shop_customers where shop_id = p_shop and phone = ph;
    if c.id is null then
      insert into shop_customers (shop_id, name, phone) values (p_shop, left(trim(coalesce(p_name, '')), 60), ph) returning * into c;
    end if;
  elsif t.id is not null and coalesce(t.phone, (select phone from profiles where id = t.customer_id)) is not null then
    ph := clean_phone(coalesce(t.phone, (select phone from profiles where id = t.customer_id)));
    select * into c from shop_customers where shop_id = p_shop and phone = ph;
    if c.id is null then insert into shop_customers (shop_id, name, phone) values (p_shop, left(t.name, 60), ph) returning * into c; end if;
  end if;
  cust := c.id;

  -- R14.7 split: the full total across two to four methods (no credit inside a split)
  if p_pay = 'split' then
    if p_payments is null or jsonb_typeof(p_payments) <> 'array' or jsonb_array_length(p_payments) not between 2 and 4 then
      raise exception 'قسّم الحساب على طريقتين لحد ٤.' using errcode = 'P0001';
    end if;
    pays := '[]'::jsonb;
    for pp in select * from jsonb_array_elements(p_payments) loop
      if coalesce(pp->>'method', '') not in ('cash', 'card', 'wallet', 'vodafone_cash', 'instapay', 'other') then
        raise exception 'طريقة دفع مش مظبوطة.' using errcode = 'P0001';
      end if;
      if coalesce(pp->>'amount', '') !~ '^[0-9]{1,7}$' or (pp->>'amount')::int <= 0 then
        raise exception 'كل جزء لازم يبقى مبلغ أكبر من صفر.' using errcode = 'P0001';
      end if;
      pays := pays || jsonb_build_array(jsonb_build_object('method', pp->>'method', 'amount', (pp->>'amount')::int));
      psum := psum + (pp->>'amount')::int;
    end loop;
    if psum <> sub - coalesce(p_discount, 0) then
      raise exception 'مجموع الأجزاء (%) لازم يساوي الحساب (%).', psum, sub - coalesce(p_discount, 0) using errcode = 'P0001';
    end if;
  end if;

  -- R14.6 one of the shop's own accounts (bank, custom)
  if p_account is not null then
    if p_pay in ('split', 'credit') then raise exception 'الحساب بيتختار مع طريقة دفع واحدة.' using errcode = 'P0001'; end if;
    select * into acct from acc_accounts where id = p_account and shop_id = p_shop and active;
    if acct.id is null then raise exception 'الحساب ده مش في محلك.' using errcode = 'P0001'; end if;
  end if;

  -- R14.8 credit (آجل): the whole invoice, for a customer in the book, within the owner's limit per customer
  if p_pay = 'credit' then
    if cust is null then raise exception 'الآجل لزبون متسجل بس: اختار الزبون أو اكتب رقمه.' using errcode = 'P0001'; end if;
    select credit_limit into lim from acc_settings where shop_id = p_shop;
    if coalesce(lim, 0) <= 0 then raise exception 'الآجل مقفول في المحل. صاحب المحل يفتحه من «الحسابات».' using errcode = 'P0001'; end if;
    select coalesce(sum(total - credit_paid), 0) into owed from receipts
      where customer_id = cust and pay_method = 'credit' and credit_paid_at is null and voided_at is null;
    if owed + sub - coalesce(p_discount, 0) > lim then
      raise exception 'الزبون ده عليه % جنيه، والحد % جنيه.', owed, lim using errcode = 'P0001', hint = 'credit_limit';
    end if;
  end if;

  src := coalesce(p_source, case when t.id is not null then 'app' when cust is not null then 'regular' else 'street' end);
  if src not in ('street', 'regular', 'app', 'phone', 'home') then raise exception 'اختار الزبون جه منين.' using errcode = 'P0001'; end if;

  update shops set next_receipt_no = next_receipt_no + 1 where id = p_shop returning next_receipt_no - 1 into no_;
  insert into receipts (shop_id, no, ticket_id, barber, customer_name, customer_phone, source, items, discount, total, pay_method,
                        note, created_by, customer_id, idem_key, payments, tip, account_id, pay_label, promo)
  values (p_shop, no_, t.id, left(trim(coalesce(p_barber, '')), 60),
          left(coalesce(nullif(trim(coalesce(p_name, '')), ''), c.name, t.name, ''), 60), coalesce(ph, c.phone),
          src, clean, coalesce(p_discount, 0), sub - coalesce(p_discount, 0), coalesce(p_pay, 'cash'),
          left(trim(coalesce(p_note, '')), 200), auth.uid(), cust, p_key, pays, coalesce(p_tip, 0), acct.id, coalesce(left(acct.name, 40), ''), pm.code)
  returning * into r;

  insert into stock_moves (shop_id, item_id, delta, reason, receipt_id, stock_after, created_by)
  select p_shop, (l->>'item_id')::uuid, -(l->>'qty')::int, 'sale', r.id, (l->>'stock_after')::int, auth.uid()
  from jsonb_array_elements(clean) l where l->>'stock_after' is not null;

  if jsonb_array_length(overrides) > 0 then
    perform audit_write(p_shop, 'receipt.price', 'receipts', r.id::text, null, jsonb_build_object('no', r.no, 'lines', overrides), 'سعر غير سعر القائمة');
  end if;

  -- the booking: finished and paid with this invoice
  if t.id is not null then
    if t.status in ('queued', 'called', 'serving') then
      perform shop_close_ticket(t.id, 'done');
    end if;
    update tickets set status = 'paid', finished_at = coalesce(finished_at, now()), paid_total = r.total,
      pay_method = r.pay_method, pay_discount = r.discount
    where id = t.id;
  end if;
  return to_jsonb(r) || jsonb_build_object('shop_name', s.name, 'shop_area', s.area);
end $$;

-- live version: 20261212000252_customer_file_debts; the debt is what is still owed
create or replace function shop_customer_get(p_customer uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c shop_customers;
begin
  select * into c from shop_customers where id = p_customer;
  if c.id is null then raise exception 'الزبون ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_shop_perm(c.shop_id, 'crm');
  return to_jsonb(c) || jsonb_build_object(
    'visits', (select count(*) from receipts r where r.customer_id = c.id and r.voided_at is null),
    'auto_tag', customer_auto_tag(customer_visits(c.id)),
    'spent', (select coalesce(sum(r.total), 0) from receipts r where r.customer_id = c.id and r.voided_at is null),
    'top', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'kind', kind, 'n', n) order by n desc) from (
        select l->>'name' as name, coalesce(l->>'kind', 'service') as kind, sum(coalesce((l->>'qty')::int, 1)) n
        from receipts r, jsonb_array_elements(r.items) l
        where r.customer_id = c.id and r.voided_at is null group by 1, 2 order by 3 desc limit 8) x), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from (
        select * from receipts r where r.customer_id = c.id order by r.created_at desc limit 50) r), '[]'::jsonb),
    'bookings', case when c.phone is null then null else (
        select jsonb_build_object('done', count(*) filter (where t.status in ('done', 'paid')),
                                  'no_show', count(*) filter (where t.status = 'no_show'),
                                  'last_at', max(coalesce(t.finished_at, t.created_at)))
        from tickets t left join profiles p on p.id = t.customer_id
        where t.shop_id = c.shop_id and (t.phone = c.phone or p.phone = c.phone)) end,
    'reviews', case when c.phone is null then '[]'::jsonb else coalesce((
        select jsonb_agg(jsonb_build_object('stars', rv.stars, 'comment', rv.comment, 'created_at', rv.created_at) order by rv.created_at desc)
        from (select rv.* from reviews rv join profiles p on p.id = rv.customer_id
              where rv.shop_id = c.shop_id and p.phone = c.phone order by rv.created_at desc limit 10) rv), '[]'::jsonb) end,
    'debt', (select jsonb_build_object('owed', coalesce(sum(r.total - r.credit_paid), 0),
               'invoices', coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'no', r.no, 'total', r.total, 'left', r.total - r.credit_paid, 'at', r.created_at)
                                              order by r.created_at) filter (where r.id is not null), '[]'::jsonb))
             from receipts r
             where r.customer_id = c.id and r.pay_method = 'credit' and r.credit_paid_at is null and r.voided_at is null));
end $$;

-- live version: 20261212000253_service_manual_cost; debts = what is still owed
create or replace function acc_report(p_shop uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t0 timestamptz := (p_from::timestamp at time zone 'Africa/Cairo'); t1 timestamptz := ((p_to + 1)::timestamp at time zone 'Africa/Cairo');
begin
  perform require_owner(p_shop);
  perform require_tier(p_shop, 2);
  if p_to < p_from or p_to - p_from > 366 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'from', p_from, 'to', p_to,
    'pnl', (with days as (
        select d::date as day from generate_series(p_from, p_to, interval '1 day') d
      ), inc as (
        select (created_at at time zone 'Africa/Cairo')::date as day, sum(total) a from receipts
        where shop_id = p_shop and voided_at is null and created_at >= t0 and created_at < t1 group by 1
      ), exp as (
        select day, sum(amount) a from shop_expenses where shop_id = p_shop and voided_at is null and day between p_from and p_to group by 1
      ), stf as (
        select (created_at at time zone 'Africa/Cairo')::date as day, sum(amount) a from acc_staff_moves
        where shop_id = p_shop and voided_at is null and kind in ('advance', 'payout') and created_at >= t0 and created_at < t1 group by 1
      ), pur as (
        select day, sum(total) a from acc_purchases where shop_id = p_shop and voided_at is null and day between p_from and p_to group by 1
      ), rows_ as (
        select days.day, coalesce(inc.a, 0) income, coalesce(exp.a, 0) expenses, coalesce(stf.a, 0) staff, coalesce(pur.a, 0) purchases
        from days left join inc using (day) left join exp using (day) left join stf using (day) left join pur using (day)
      )
      select jsonb_build_object(
        'income', coalesce(sum(income), 0), 'expenses', coalesce(sum(expenses), 0), 'staff', coalesce(sum(staff), 0),
        'purchases', coalesce(sum(purchases), 0), 'profit', coalesce(sum(income - expenses - staff - purchases), 0),
        'by_day', coalesce(jsonb_agg(jsonb_build_object('day', day, 'income', income, 'expenses', expenses, 'staff', staff,
                                                        'purchases', purchases, 'profit', income - expenses - staff - purchases) order by day), '[]'::jsonb),
        'by_month', (select coalesce(jsonb_agg(m order by m->>'month'), '[]'::jsonb) from (
            select jsonb_build_object('month', to_char(day, 'YYYY-MM'), 'income', sum(income), 'expenses', sum(expenses), 'staff', sum(staff),
                                      'purchases', sum(purchases), 'profit', sum(income - expenses - staff - purchases)) m
            from rows_ group by to_char(day, 'YYYY-MM')) mm))
      from rows_),
    'cashflow', coalesce((select jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'kind', a.kind,
        'opening', acc_balance(a.id, t0),
        'in', (select coalesce(sum(amount), 0) from acc_ledger where to_account = a.id and voided_at is null and at >= t0 and at < t1),
        'out', (select coalesce(sum(amount), 0) from acc_ledger where from_account = a.id and voided_at is null and at >= t0 and at < t1),
        'closing', acc_balance(a.id, t1)) order by a.sort) from acc_accounts a where a.shop_id = p_shop), '[]'::jsonb),
    'expenses_by_category', coalesce((select jsonb_agg(jsonb_build_object('category', e.category, 'name', coalesce(c.name, e.category), 'amount', e.a) order by e.a desc)
        from (select category, sum(amount) a from shop_expenses where shop_id = p_shop and voided_at is null and day between p_from and p_to group by 1) e
        left join acc_categories c on c.shop_id = p_shop and c.key = e.category), '[]'::jsonb),
    'top_customers', coalesce((select jsonb_agg(x order by (x->>'spent')::numeric desc) from (
        select jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'visits', count(*), 'spent', sum(r.total)) x
        from receipts r join shop_customers c on c.id = r.customer_id
        where r.shop_id = p_shop and r.voided_at is null and r.created_at >= t0 and r.created_at < t1
        group by c.id order by sum(r.total) desc limit 10) y), '[]'::jsonb),
    'by_barber', coalesce((select jsonb_agg(jsonb_build_object('barber', b, 'invoices', n, 'total', a) order by a desc) from (
        select coalesce(nullif(barber, ''), 'من غير اسم') b, count(*) n, sum(total) a from receipts
        where shop_id = p_shop and voided_at is null and created_at >= t0 and created_at < t1 group by 1) x), '[]'::jsonb),
    'sales', shop_sales_report(p_shop, p_from, p_to),
    -- R16.3: profit after the cost of goods, expenses and staff; profit vs money received vs debts
    'summary', (with s as (
        select coalesce(sum(total), 0) sales from receipts where shop_id = p_shop and voided_at is null and created_at >= t0 and created_at < t1
      ), g as (
        select coalesce(sum(coalesce(i.cost, 0) * (l->>'qty')::int), 0) cogs
        from receipts r, jsonb_array_elements(r.items) l join shop_items i on i.id = (l->>'item_id')::uuid
        where r.shop_id = p_shop and r.voided_at is null and r.created_at >= t0 and r.created_at < t1 and l->>'item_id' is not null
      ), sc as (   -- R13.6: the owner's optional manual cost per service
        select coalesce(sum(c.cost * coalesce((l->>'qty')::int, 1)), 0) cost
        from receipts r, jsonb_array_elements(r.items) l join shop_service_costs c on c.shop_id = p_shop and c.key = l->>'key'
        where r.shop_id = p_shop and r.voided_at is null and r.created_at >= t0 and r.created_at < t1 and l->>'kind' = 'service'
      ), e as (
        select coalesce(sum(amount) filter (where not review_pending), 0) confirmed, coalesce(sum(amount) filter (where review_pending), 0) pending
        from shop_expenses where shop_id = p_shop and voided_at is null and day between p_from and p_to
      ), st as (
        select coalesce(sum(amount), 0) staff from acc_staff_moves
        where shop_id = p_shop and voided_at is null and kind in ('advance', 'payout') and created_at >= t0 and created_at < t1
      ), m as (
        select coalesce(sum(case when kind = 'refund' then -amount else amount end) filter (where kind in ('sale', 'refund')), 0) received,
               coalesce(sum(amount) filter (where kind = 'tip'), 0) tips
        from acc_ledger where shop_id = p_shop and voided_at is null and at >= t0 and at < t1
      )
      select jsonb_build_object('sales', s.sales, 'cogs', g.cogs + sc.cost, 'goods_cost', g.cogs, 'services_cost', sc.cost,
        'gross', s.sales - g.cogs - sc.cost, 'expenses', e.confirmed,
        'expenses_pending', e.pending, 'staff', st.staff, 'net', s.sales - g.cogs - sc.cost - e.confirmed - e.pending - st.staff,
        'received', m.received, 'tips', m.tips,
        'debts', (select coalesce(sum(total - credit_paid), 0) from receipts where shop_id = p_shop and pay_method = 'credit' and credit_paid_at is null and voided_at is null))
      from s, g, sc, e, st, m));
end $$;

-- live version: 20261212000232_desk_booking_and_home; debts = what was still owed at the end of the period
create or replace function home_period_numbers(p_shop uuid, p_from date, p_to date, p_owner boolean) returns jsonb
language sql stable security definer set search_path = public as $$
  with inv as (
    select r.total, r.pay_method, r.items from receipts r
    where r.shop_id = p_shop and r.voided_at is null and (r.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
  ), lines as (
    select line_kind(l) as kind, line_total(l) as amount from inv, jsonb_array_elements(inv.items) l
  ), costs as (
    select (select coalesce(sum(amount), 0) from shop_expenses
             where shop_id = p_shop and voided_at is null and day between p_from and p_to)
         + (select coalesce(sum(amount), 0) from acc_staff_moves
             where shop_id = p_shop and voided_at is null and kind in ('advance', 'payout')
               and (created_at at time zone 'Africa/Cairo')::date between p_from and p_to)
         + (select coalesce(sum(total), 0) from acc_purchases
             where shop_id = p_shop and voided_at is null and day between p_from and p_to) as amount
  )
  select jsonb_build_object(
    'sales', (select coalesce(sum(total), 0) from inv),
    'invoices', (select count(*) from inv),
    'services', (select coalesce(sum(amount), 0) from lines where kind = 'service'),
    'products', (select coalesce(sum(amount), 0) from lines where kind = 'product'),
    'drinks', (select coalesce(sum(amount), 0) from lines where kind = 'drink'),
    'cash', (select coalesce(sum(total), 0) from inv where pay_method = 'cash'),
    'customers', (select count(*) from inv)
               + (select count(*) from tickets t where t.shop_id = p_shop and t.status in ('done', 'paid') and t.finished_at is not null
                    and (t.finished_at at time zone 'Africa/Cairo')::date between p_from and p_to
                    and not exists (select 1 from receipts r where r.ticket_id = t.id and r.voided_at is null)),
    'debts', (select coalesce(sum(r.total - (select coalesce(sum(p.amount), 0) from receipt_credit_payments p
                                               where p.receipt_id = r.id and (p.at at time zone 'Africa/Cairo')::date <= p_to)), 0)
              from receipts r
              where r.shop_id = p_shop and r.pay_method = 'credit' and r.voided_at is null
                and (r.created_at at time zone 'Africa/Cairo')::date <= p_to
                and (r.credit_paid_at is null or (r.credit_paid_at at time zone 'Africa/Cairo')::date > p_to)),
    'expenses', case when p_owner then (select amount from costs) end,
    'profit', case when p_owner then (select coalesce(sum(total), 0) from inv) - (select amount from costs) end)
$$;

-- live version: 20261212000154_pos_returns_and_edits; a credit invoice with a payment is not edited
create or replace function pos_edit(p_receipt uuid, p_key text, p_lines jsonb, p_discount int default 0, p_pay text default 'cash',
                                    p_reason text default '', p_payments jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r receipts; res jsonb;
begin
  select * into r from receipts where id = p_receipt;
  if r.id is null then raise exception 'الفاتورة دي مش موجودة.' using errcode = 'P0001'; end if;
  perform pos_may_change(r);
  if r.kind <> 'sale' then raise exception 'فاتورة المرتجع مبتتعدلش. الغيها واعمل مرتجع جديد.' using errcode = 'P0001'; end if;
  if r.voided_at is not null then raise exception 'الفاتورة دي اتلغت.' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_reason, ''))) < 2 then raise exception 'اكتب سبب التعديل.' using errcode = 'P0001'; end if;
  if r.pay_method = 'credit' and r.credit_paid_at is not null then
    raise exception 'الآجل ده اتحصّل خلاص. لو فيه حاجة اترجعت، اعمل مرتجع.' using errcode = 'P0001';
  end if;
  if r.pay_method = 'credit' and r.credit_paid > 0 then
    raise exception 'الآجل ده اندفع منه جزء، فمبيتعدلش. كمّل تحصيله واعمل مرتجع لو لازم.' using errcode = 'P0001';
  end if;
  if exists (select 1 from receipts x where x.return_of = r.id and x.voided_at is null) then
    raise exception 'الفاتورة دي عليها مرتجع، فمبتتعدلش.' using errcode = 'P0001';
  end if;
  perform pos_void(r.id, left('تعديل: ' || trim(p_reason), 100));
  res := pos_sell(r.shop_id, p_key, p_lines, p_discount, p_pay, r.customer_id, r.customer_name, r.customer_phone,
                  r.source, r.ticket_id, r.barber, left('بدل فاتورة #' || r.no, 200), p_payments);
  update receipts set replaces = r.id where id = (res->>'id')::uuid;
  return res || jsonb_build_object('replaces', r.id, 'replaces_no', r.no);
end $$;

do $$
begin
  revoke all on function pos_collect(uuid, text, int) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on table receipt_credit_payments from anon;
    revoke all on function pos_collect(uuid, text, int) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on table receipt_credit_payments from authenticated;
    grant execute on function pos_collect(uuid, text, int) to authenticated;
  end if;
end $$;
