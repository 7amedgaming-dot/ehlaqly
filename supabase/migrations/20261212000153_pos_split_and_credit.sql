-- Phase 09, first part (master plan R14.7, R14.8, R7.3 debts):
-- * Split payment: one invoice paid with two to four methods (cash + card …). The parts must add up to the full
--   total. Each part lands in its own money account. receipts.pay_method = 'split', receipts.payments = the parts.
-- * Credit (آجل): the whole invoice is owed by a customer in the shop's book. The owner switches it on with a
--   limit per customer (acc_settings.credit_limit, 0 = off). Nothing enters a money account at the sale; the debt
--   is collected in full (pos_collect), and only then the money lands in the account of the collection method.
-- * shop_debts: the customers who owe the shop, and their open invoices.
-- pos_sell below is generated from the live version (20261212000119_loyalty_default_on) with these additions.

alter table acc_settings add column if not exists credit_limit int not null default 0 check (credit_limit between 0 and 1000000);
alter table receipts add column if not exists payments jsonb;                 -- split: [{method, amount}]
alter table receipts add column if not exists credit_paid_at timestamptz;     -- credit: when it was collected
alter table receipts add column if not exists credit_paid_method text check (credit_paid_method is null
  or credit_paid_method in ('cash', 'card', 'wallet', 'vodafone_cash', 'instapay', 'other'));
alter table receipts add column if not exists credit_paid_by uuid references profiles (id);
alter table receipts drop constraint if exists receipts_pay_method_check;
alter table receipts add constraint receipts_pay_method_check
  check (pay_method in ('cash', 'vodafone_cash', 'instapay', 'card', 'wallet', 'other', 'split', 'credit'));
create index if not exists receipts_open_credit on receipts (shop_id, customer_id)
  where pay_method = 'credit' and credit_paid_at is null and voided_at is null;

drop function if exists pos_sell(uuid, text, jsonb, int, text, uuid, text, text, text, uuid, text, text);

-- live version: 20261212000119_loyalty_default_on; adds split payment and credit
create or replace function pos_sell(p_shop uuid, p_key text, p_lines jsonb, p_discount int default 0, p_pay text default 'cash',
                                    p_customer uuid default null, p_name text default '', p_phone text default null,
                                    p_source text default null, p_ticket uuid default null, p_barber text default '', p_note text default '',
                                    p_payments jsonb default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops; r receipts; t tickets; it jsonb; ln jsonb; clean jsonb := '[]'::jsonb; sub int := 0; no_ int; ph text;
        q int; pr int; nm text; k_ text; i shop_items; c shop_customers; src text; cust uuid; tkt_keys text[] := '{}';
        left_keys text[] := '{}'; left_amt int := 0; cur_sum int := 0; bp int; pos_ int; gift int;
        pays jsonb := null; pp jsonb; psum int := 0; lim int; owed int;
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
    select coalesce(sum(svc_price(s, k)), 0) into cur_sum from unnest(left_keys) k;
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
      pr := svc_price(s, it->>'key');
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
    else
      raise exception 'نوع مش معروف.' using errcode = 'P0001';
    end if;
    clean := clean || jsonb_build_array(ln);
    sub := sub + pr * q;
  end loop;
  if sub > 1000000 then raise exception 'الحساب كبير أوي.' using errcode = 'P0001'; end if;
  if coalesce(p_discount, 0) < 0 or coalesce(p_discount, 0) > sub then raise exception 'الخصم أكبر من الحساب.' using errcode = 'P0001'; end if;

  -- Apply the first service only once, using its line price from the booking.
  if t.id is not null and (t.loyalty_reward or (t.status in ('queued', 'called', 'serving') and loyalty_free_next(t.shop_id, t.customer_id))) then
    select (line->>'price')::int into gift from jsonb_array_elements(clean) with ordinality items(line, ord)
    where line->>'kind' = 'service' and (coalesce(cardinality(t.services), 0) = 0
      or (line->>'key' = t.services[1] and line->>'booked' = 'true')) order by ord limit 1;
    p_discount := greatest(coalesce(p_discount, 0), coalesce(gift, 0));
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

  -- R14.8 credit (آجل): the whole invoice, for a customer in the book, within the owner's limit per customer
  if p_pay = 'credit' then
    if cust is null then raise exception 'الآجل لزبون متسجل بس: اختار الزبون أو اكتب رقمه.' using errcode = 'P0001'; end if;
    select credit_limit into lim from acc_settings where shop_id = p_shop;
    if coalesce(lim, 0) <= 0 then raise exception 'الآجل مقفول في المحل. صاحب المحل يفتحه من «الحسابات».' using errcode = 'P0001'; end if;
    select coalesce(sum(total), 0) into owed from receipts
      where customer_id = cust and pay_method = 'credit' and credit_paid_at is null and voided_at is null;
    if owed + sub - coalesce(p_discount, 0) > lim then
      raise exception 'الزبون ده عليه % جنيه، والحد % جنيه.', owed, lim using errcode = 'P0001', hint = 'credit_limit';
    end if;
  end if;

  src := coalesce(p_source, case when t.id is not null then 'app' when cust is not null then 'regular' else 'street' end);
  if src not in ('street', 'regular', 'app', 'phone', 'home') then raise exception 'اختار الزبون جه منين.' using errcode = 'P0001'; end if;

  update shops set next_receipt_no = next_receipt_no + 1 where id = p_shop returning next_receipt_no - 1 into no_;
  insert into receipts (shop_id, no, ticket_id, barber, customer_name, customer_phone, source, items, discount, total, pay_method,
                        note, created_by, customer_id, idem_key, payments)
  values (p_shop, no_, t.id, left(trim(coalesce(p_barber, '')), 60),
          left(coalesce(nullif(trim(coalesce(p_name, '')), ''), c.name, t.name, ''), 60), coalesce(ph, c.phone),
          src, clean, coalesce(p_discount, 0), sub - coalesce(p_discount, 0), coalesce(p_pay, 'cash'),
          left(trim(coalesce(p_note, '')), 200), auth.uid(), cust, p_key, pays)
  returning * into r;

  insert into stock_moves (shop_id, item_id, delta, reason, receipt_id, stock_after, created_by)
  select p_shop, (l->>'item_id')::uuid, -(l->>'qty')::int, 'sale', r.id, (l->>'stock_after')::int, auth.uid()
  from jsonb_array_elements(clean) l where l->>'stock_after' is not null;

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

-- live version: 20261212000000_accounting; split parts each to their account, credit only when collected
create or replace function acc_on_receipt() returns trigger
language plpgsql security definer set search_path = public as $$
declare pp jsonb;
begin
  if tg_op = 'INSERT' then
    perform acc_ensure(new.shop_id);
    if new.total > 0 and new.pay_method = 'split' and new.payments is not null then
      for pp in select * from jsonb_array_elements(new.payments) loop
        insert into acc_ledger (shop_id, at, kind, amount, to_account, receipt_id, note, created_by)
        values (new.shop_id, new.created_at, 'sale', (pp->>'amount')::int, acc_account_for(new.shop_id, pp->>'method'), new.id,
                'فاتورة #' || new.no || ' (جزء)', new.created_by);
      end loop;
    elsif new.total > 0 and new.pay_method <> 'credit' then
      insert into acc_ledger (shop_id, at, kind, amount, to_account, receipt_id, note, created_by)
      values (new.shop_id, new.created_at, 'sale', new.total, acc_account_for(new.shop_id, new.pay_method), new.id, 'فاتورة #' || new.no, new.created_by);
    end if;
  elsif new.voided_at is not null and old.voided_at is null then
    update acc_ledger set voided_at = new.voided_at, voided_by = new.voided_by, void_reason = 'الفاتورة اتلغت'
      where receipt_id = new.id and voided_at is null;
  end if;
  return new;
end $$;

/** Collect a credit invoice in full (R14.8): the money enters the account of the method used now. */
create or replace function pos_collect(p_receipt uuid, p_pay text default 'cash') returns jsonb
language plpgsql security definer set search_path = public as $$
declare r receipts;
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
  update receipts set credit_paid_at = now(), credit_paid_method = p_pay, credit_paid_by = auth.uid() where id = r.id returning * into r;
  insert into acc_ledger (shop_id, at, kind, amount, to_account, receipt_id, note, created_by)
  values (r.shop_id, now(), 'sale', r.total, acc_account_for(r.shop_id, p_pay), r.id, 'تحصيل آجل فاتورة #' || r.no, auth.uid());
  return to_jsonb(r);
end $$;

/** Who owes the shop (R7.3, R13.2): customers with open credit invoices, biggest first, and the total. */
create or replace function shop_debts(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_shop_perm(p_shop, 'pos');
  return jsonb_build_object(
    'total', (select coalesce(sum(total), 0) from receipts where shop_id = p_shop and pay_method = 'credit' and credit_paid_at is null and voided_at is null),
    'limit', coalesce((select credit_limit from acc_settings where shop_id = p_shop), 0),
    'customers', coalesce((select jsonb_agg(x order by (x->>'owed')::int desc) from (
      select jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'owed', sum(r.total),
        'invoices', jsonb_agg(jsonb_build_object('id', r.id, 'no', r.no, 'total', r.total, 'at', r.created_at) order by r.created_at)) x
      from receipts r join shop_customers c on c.id = r.customer_id
      where r.shop_id = p_shop and r.pay_method = 'credit' and r.credit_paid_at is null and r.voided_at is null
      group by c.id) y), '[]'::jsonb));
end $$;

/** Owner: the credit limit per customer (0 = credit off). */
create or replace function acc_set_credit_limit(p_shop uuid, p_limit int) returns int
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  if p_limit is null or p_limit not between 0 and 1000000 then raise exception 'الحد من 0 لـ مليون جنيه.' using errcode = 'P0001'; end if;
  perform acc_ensure(p_shop);
  insert into acc_settings (shop_id, credit_limit, updated_by) values (p_shop, p_limit, auth.uid())
  on conflict (shop_id) do update set credit_limit = excluded.credit_limit, updated_by = excluded.updated_by, updated_at = now();
  return p_limit;
end $$;

do $$
begin
  revoke all on function pos_collect(uuid, text), shop_debts(uuid), acc_set_credit_limit(uuid, int) from public;
  revoke all on function acc_on_receipt() from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function pos_collect(uuid, text), shop_debts(uuid), acc_set_credit_limit(uuid, int) from anon;
    revoke all on function pos_sell(uuid, text, jsonb, int, text, uuid, text, text, text, uuid, text, text, jsonb) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function pos_collect(uuid, text), shop_debts(uuid), acc_set_credit_limit(uuid, int),
      pos_sell(uuid, text, jsonb, int, text, uuid, text, text, text, uuid, text, text, jsonb) to authenticated;
  end if;
end $$;
