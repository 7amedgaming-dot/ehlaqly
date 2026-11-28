-- Existing open and suspended shops participate by default; owners can still opt out.
alter table shops alter column loyalty10 set default true;
update shops set loyalty10 = true where deleted_at is null and not loyalty10;

alter table tickets add column loyalty_reward boolean not null default false;

create or replace function visits_at(p_shop uuid, p_customer uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from tickets where shop_id = p_shop and customer_id = p_customer and status in ('done', 'paid')
$$;

create or replace function my_loyalty() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('shop', s.name, 'slug', s.slug, 'visits', v.n, 'stamps', v.n % 10,
                                               'free_next', v.n % 10 = 9) order by v.last desc), '[]'::jsonb)
  from (select shop_id, count(*)::int n, max(finished_at) last from tickets
        where customer_id = auth.uid() and status in ('done', 'paid') group by shop_id) v
  join shops s on s.id = v.shop_id
  where s.loyalty10
$$;

create or replace function shop_finish(p_chair uuid) returns void
language plpgsql security definer set search_path = public as $$
declare c chairs := staff_chair(p_chair); t tickets; reward boolean; disc int;
begin
  if c.status <> 'busy' then return; end if;
  select * into t from tickets where id = c.ticket_id;
  update chairs set status = 'free', ticket_id = null, ends_at = null where id = c.id;
  if t.customer_id is null then
    update tickets set status = 'paid', finished_at = now(), pay_method = 'cash', paid_total = t.price where id = t.id;
  else
    reward := loyalty_free_next(t.shop_id, t.customer_id);
    disc := case when reward and cardinality(t.services) > 0 then
      least(t.price, coalesce(svc_price((select s from shops s where id = t.shop_id), t.services[1]), 0)) else 0 end;
    update tickets set status = 'done', finished_at = now(), loyalty_reward = reward, pay_discount = disc where id = t.id;
    perform notify_user(t.customer_id, t.shop_id, 'ok', 'نعيمًا!', 'خلصت الحلاقة. ادفع وقيّم الحلاق من الأبليكيشن.');
  end if;
  perform settle_shop(c.shop_id, now());
end $$;

create or replace function shop_close_ticket(p_ticket uuid, p_outcome text) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets; s shops; disc int := 0; reward boolean;
begin
  select * into t from tickets where id = p_ticket;
  if t.id is null then raise exception 'الحجز ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_staff(t.shop_id);
  if p_outcome not in ('done', 'no_show', 'cancel') then raise exception 'طلب مش مظبوط.' using errcode = 'P0001'; end if;
  s := lock_shop(t.shop_id);
  select * into t from tickets where id = p_ticket;
  if p_outcome = 'cancel' then
    if t.status <> 'booked' then return; end if;
    update tickets set status = 'cancelled' where id = t.id;
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'المحل لغى ميعادك', 'كلّم المحل أو احجز ميعاد تاني.');
    return;
  end if;
  if t.status not in ('queued', 'called', 'serving') then return; end if;
  update chairs set status = 'free', ticket_id = null, ends_at = null, grace_until = null where ticket_id = t.id;
  if p_outcome = 'done' then
    reward := loyalty_free_next(t.shop_id, t.customer_id);
    if reward and cardinality(t.services) > 0 then disc := least(t.price, coalesce(svc_price(s, t.services[1]), 0)); end if;
    update tickets set status = 'paid', finished_at = now(), loyalty_reward = reward, pay_method = 'cash', pay_discount = disc, paid_total = t.price - disc, chair_id = null
      where id = t.id;
    perform notify_user(t.customer_id, t.shop_id, 'ok', 'نعيمًا!',
      case when disc > 0 then 'الحلاقة دي كانت ببلاش من كارت الولاء. قيّم المحل من الأبليكيشن.' else 'خلصت الحلاقة. قيّم المحل من الأبليكيشن.' end);
  else
    update tickets set status = 'no_show', chair_id = null where id = t.id;
    update profiles set no_shows = no_shows + 1 where id = t.customer_id;
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'المحل سجلك غياب', 'الحجز اتلغى عشان مجتش.');
  end if;
  perform settle_shop(t.shop_id, now());
end $$;

create or replace function pay(p_ticket uuid, p_method text, p_tip int default 0, p_stars int default 0,
                               p_tags text[] default '{}', p_comment text default '')
returns void language plpgsql security definer set search_path = public as $$
declare t tickets := my_ticket_locked(p_ticket); ps shop_pay_settings; s shops; disc int := 0; total int;
begin
  if t.status <> 'done' then raise exception 'الحلاقة لسه ما خلصتش.' using errcode = 'P0001'; end if;
  select * into ps from shop_pay_settings where shop_id = t.shop_id;
  -- The money goes straight to the shop: cash, or the shop's own numbers / card machine.
  if not (p_method = 'cash'
          or (p_method = 'vodafone_cash' and ps.vodafone is not null)
          or (p_method = 'instapay' and ps.instapay is not null)
          or (p_method = 'card' and (ps.card_pos or ps.gateway_ready))) then
    raise exception 'المحل ده مش بيقبل الطريقة دي. اختار طريقة تانية.' using errcode = 'P0001';
  end if;
  if p_tip not between 0 and 1000 then raise exception 'البقشيش مش مظبوط.' using errcode = 'P0001'; end if;
  if p_stars not between 0 and 5 then raise exception 'التقييم من 1 لـ 5.' using errcode = 'P0001'; end if;
  select * into s from shops where id = t.shop_id;
  -- Preserve the discount earned when the visit finished.
  disc := coalesce(t.pay_discount, 0);
  total := t.price - disc + p_tip;
  -- The customer says they paid; the shop confirms receiving it (shop_confirm_payment).
  update tickets set status = 'paid', pay_method = p_method, tip = p_tip, paid_total = total, pay_discount = disc, pay_confirmed = false
    where id = t.id;
  update profiles set points = points + round(total / 10.0)::int, visits = visits + 1 where id = t.customer_id;
  if p_stars > 0 then
    insert into reviews (ticket_id, shop_id, chair_id, customer_id, stars, tags, comment)
    values (t.id, t.shop_id, t.chair_id, t.customer_id, p_stars, coalesce(p_tags, '{}'), left(coalesce(p_comment, ''), 500));
    update shops set rating_avg = round(((rating_avg * rating_count) + p_stars) / (rating_count + 1), 2), rating_count = rating_count + 1
      where id = t.shop_id;
  end if;
  perform notify_user(s.owner_id, t.shop_id, 'info', format('%s بيقول دفع %s ج.م', t.name, total), 'أكّد إنك استلمت الفلوس من «المبيعات».');
end $$;

create or replace function pos_sell(p_shop uuid, p_key text, p_lines jsonb, p_discount int default 0, p_pay text default 'cash',
                                    p_customer uuid default null, p_name text default '', p_phone text default null,
                                    p_source text default null, p_ticket uuid default null, p_barber text default '', p_note text default '')
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops; r receipts; t tickets; it jsonb; ln jsonb; clean jsonb := '[]'::jsonb; sub int := 0; no_ int; ph text;
        q int; pr int; nm text; k_ text; i shop_items; c shop_customers; src text; cust uuid; tkt_keys text[] := '{}';
        left_keys text[] := '{}'; left_amt int := 0; cur_sum int := 0; bp int; pos_ int; gift int;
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
