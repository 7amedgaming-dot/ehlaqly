-- POS review fixes (PR #8). 20261204000000_pos.sql is already applied, so the fixes come as new versions here.
--  1. Customer search by name no longer returns every customer who has a phone.
--  2. A voided invoice of a booking no longer comes back as income through the booking in shop_report.
--  3. A booking is billed at the price the customer booked at, not today's price list.

-- ============================================================ 1. customer search
create or replace function shop_customer_search(p_shop uuid, p_q text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := trim(coalesce(p_q, '')); qd text := regexp_replace(trim(coalesce(p_q, '')), '[^0-9+]', '', 'g');
begin
  perform require_staff(p_shop);
  return coalesce((select jsonb_agg(x order by x->>'last_at' desc nulls last) from (
    select jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone,
      'visits', (select count(*) from receipts r where r.customer_id = c.id and r.voided_at is null),
      'spent', (select coalesce(sum(r.total), 0) from receipts r where r.customer_id = c.id and r.voided_at is null),
      'last_at', (select max(r.created_at) from receipts r where r.customer_id = c.id and r.voided_at is null)) x
    from shop_customers c
    where c.shop_id = p_shop
      -- a name search has no digits: then the phone must not match everything ('%%')
      and (q = '' or c.name ilike '%' || q || '%' or (qd <> '' and c.phone like '%' || qd || '%'))
    order by c.created_at desc limit 50) y), '[]'::jsonb);
end $$;

-- ============================================================ 2. report: a booking with an invoice is counted only through its live invoice
create or replace function shop_report(p_shop uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare res jsonb; owner_ boolean := is_shop_owner(p_shop);
begin
  perform require_staff(p_shop);
  if p_to < p_from or p_to - p_from > 366 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  with sales as (
    select (r.created_at at time zone 'Africa/Cairo')::date as day, r.source, r.total as amount, r.items, nullif(r.barber, '') as barber
    from receipts r
    where r.shop_id = p_shop and r.voided_at is null and (r.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
    union all
    select (t.finished_at at time zone 'Africa/Cairo')::date, case when t.source = 'app' then 'app' else 'street' end,
           coalesce(t.paid_total, t.price),
           (select coalesce(jsonb_agg(jsonb_build_object('key', k, 'name', c.name)), '[]'::jsonb)
              from unnest(t.services) k join service_catalog c on c.key = k),
           (select ch.barber_name from chairs ch where ch.id = coalesce(t.chair_id, t.preferred_chair_id))
    from tickets t
    where t.shop_id = p_shop and t.status in ('done', 'paid') and t.finished_at is not null
      and (t.finished_at at time zone 'Africa/Cairo')::date between p_from and p_to
      -- any invoice, live or voided: the money is the live invoice's, or none if it was voided and not billed again
      and not exists (select 1 from receipts r where r.ticket_id = t.id)
  ), exp as (
    select category, sum(amount)::int a from shop_expenses where shop_id = p_shop and day between p_from and p_to group by category
  )
  select jsonb_build_object(
    'customers', (select count(*) from sales),
    'income', (select coalesce(sum(amount), 0) from sales),
    'expenses', case when owner_ then (select coalesce(sum(a), 0) from exp) end,
    'profit', case when owner_ then (select coalesce(sum(amount), 0) from sales) - (select coalesce(sum(a), 0) from exp) end,
    'expense_by_category', case when owner_ then coalesce((select jsonb_object_agg(category, a) from exp), '{}'::jsonb) end,
    'no_shows', (select count(*) from tickets t where t.shop_id = p_shop and t.status = 'no_show'
                   and (coalesce(t.called_at, t.created_at) at time zone 'Africa/Cairo')::date between p_from and p_to),
    'app_bookings', (select count(*) from tickets t where t.shop_id = p_shop and t.source = 'app'
                       and t.status in ('booked', 'queued', 'called', 'serving', 'done', 'paid', 'no_show')
                       and (t.created_at at time zone 'Africa/Cairo')::date between p_from and p_to),
    'by_source', coalesce((select jsonb_object_agg(source, jsonb_build_object('n', n, 'amount', a))
                           from (select source, count(*) n, sum(amount) a from sales group by source) x), '{}'::jsonb),
    'by_day', coalesce((select jsonb_agg(jsonb_build_object('day', day, 'n', n, 'amount', a) order by day)
                        from (select day, count(*) n, sum(amount) a from sales group by day) x), '[]'::jsonb),
    'by_barber', coalesce((select jsonb_agg(jsonb_build_object('barber', b, 'n', n, 'amount', a) order by a desc)
                           from (select coalesce(barber, 'من غير اسم') b, count(*) n, sum(amount) a from sales group by 1) x), '[]'::jsonb),
    'top', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'n', n) order by n desc)
                     from (select i->>'name' as name, count(*) n from sales, jsonb_array_elements(items) i
                           group by i->>'name' order by count(*) desc limit 5) x), '[]'::jsonb)
  ) into res;
  return res;
end $$;

-- ============================================================ 3. the sale: a booking's services at the booked price
/**
 * Same as before, except for a booking (p_ticket): one unit of each of the booking's services is priced so that
 * together they cost what the customer booked (tickets.price), split by today's prices and the last one taking
 * the remainder. With unchanged prices that is exactly today's price list. Anything added is at today's price.
 */
create or replace function pos_sell(p_shop uuid, p_key text, p_lines jsonb, p_discount int default 0, p_pay text default 'cash',
                                    p_customer uuid default null, p_name text default '', p_phone text default null,
                                    p_source text default null, p_ticket uuid default null, p_barber text default '', p_note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops; r receipts; t tickets; it jsonb; ln jsonb; clean jsonb := '[]'::jsonb; sub int := 0; no_ int; ph text;
        q int; pr int; nm text; k_ text; i shop_items; c shop_customers; src text; cust uuid; tkt_keys text[] := '{}';
        left_keys text[] := '{}'; left_amt int := 0; cur_sum int := 0; bp int; pos_ int;
begin
  perform require_staff(p_shop);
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
  if coalesce(p_pay, 'cash') not in ('cash', 'card', 'wallet', 'vodafone_cash', 'instapay', 'other') then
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

  src := coalesce(p_source, case when t.id is not null then 'app' when cust is not null then 'regular' else 'street' end);
  if src not in ('street', 'regular', 'app', 'phone', 'home') then raise exception 'اختار الزبون جه منين.' using errcode = 'P0001'; end if;

  update shops set next_receipt_no = next_receipt_no + 1 where id = p_shop returning next_receipt_no - 1 into no_;
  insert into receipts (shop_id, no, ticket_id, barber, customer_name, customer_phone, source, items, discount, total, pay_method,
                        note, created_by, customer_id, idem_key)
  values (p_shop, no_, t.id, left(trim(coalesce(p_barber, '')), 60),
          left(coalesce(nullif(trim(coalesce(p_name, '')), ''), c.name, t.name, ''), 60), coalesce(ph, c.phone),
          src, clean, coalesce(p_discount, 0), sub - coalesce(p_discount, 0), coalesce(p_pay, 'cash'),
          left(trim(coalesce(p_note, '')), 200), auth.uid(), cust, p_key)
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
