-- Phase 10, part 2 (master plan R17.3, R17.4):
-- Pay settings are versions (acc_staff_pay): each takes effect from a month, so a raise never changes a month
-- already worked. Without a version, the old acc_staff.salary_monthly + rates still apply.
--   pay_type: monthly (salary), daily (rate × days worked), weekly (rate × weeks worked), pct (commission only),
--             fixed_pct (salary + commission), per_service (a fixed amount for every service done).
--   cycle: month or week (how often the shop pays; the statement shows the month).
--   Days worked: attendance days of a linked worker, else days with an invoice of theirs.
-- Commissions (R17.4): % per service (rates, else the version's service %, else the chair's %), % on products and
-- on drinks; before or after the invoice discount; tiers by the month's sales (the highest tier reached sets the
-- service %); a line done by two workers («أحمد + علي») is split equally. Only paid invoices count: an unpaid
-- credit invoice earns nothing until it is collected. Returns take their share back.

create table if not exists acc_staff_pay (
  id uuid primary key default gen_random_uuid(),
  chair_id uuid not null references chairs (id) on delete cascade,
  shop_id uuid not null references shops (id) on delete cascade,
  from_month text not null check (from_month ~ '^\d{4}-\d{2}$'),
  pay_type text not null default 'fixed_pct' check (pay_type in ('monthly', 'daily', 'weekly', 'pct', 'fixed_pct', 'per_service')),
  cycle text not null default 'month' check (cycle in ('month', 'week')),
  salary numeric(12, 2) not null default 0 check (salary between 0 and 10000000),
  daily numeric(12, 2) not null default 0 check (daily between 0 and 1000000),
  weekly numeric(12, 2) not null default 0 check (weekly between 0 and 1000000),
  per_service numeric(12, 2) not null default 0 check (per_service between 0 and 100000),
  service_pct numeric(5, 2) check (service_pct is null or service_pct between 0 and 100),
  product_pct numeric(5, 2) not null default 0 check (product_pct between 0 and 100),
  drink_pct numeric(5, 2) not null default 0 check (drink_pct between 0 and 100),
  after_discount boolean not null default true,
  tiers jsonb not null default '[]'::jsonb,       -- [{from: sales EGP, pct}], ascending
  created_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  unique (chair_id, from_month)
);
alter table acc_staff_pay enable row level security;

/** Internal: the pay version in force for a month. */
create or replace function acc_staff_pay_for(p_chair uuid, p_month text) returns acc_staff_pay
language sql stable security definer set search_path = public as $$
  select * from acc_staff_pay where chair_id = p_chair and from_month <= p_month order by from_month desc limit 1
$$;

/** Owner: set the pay from a month on (this month or later). */
create or replace function acc_staff_pay_set(p_chair uuid, p_from_month text, p_pay jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c chairs; t jsonb; prev numeric := -1; x acc_staff_pay;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الحلاق ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(c.shop_id);
  perform require_tier(c.shop_id, 2);
  if coalesce(p_from_month, '') !~ '^\d{4}-\d{2}$' then raise exception 'اختار الشهر اللي يبدأ منه.' using errcode = 'P0001'; end if;
  if p_from_month < month_key(now()) then raise exception 'التغيير يبدأ من الشهر ده أو بعده، مش شهر فات.' using errcode = 'P0001'; end if;
  if jsonb_typeof(coalesce(p_pay->'tiers', '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_pay->'tiers', '[]'::jsonb)) > 6 then
    raise exception 'الشرايح لحد ٦.' using errcode = 'P0001';
  end if;
  for t in select * from jsonb_array_elements(coalesce(p_pay->'tiers', '[]'::jsonb)) loop
    if coalesce(t->>'from', '') !~ '^[0-9]{1,8}$' or coalesce(t->>'pct', '') !~ '^[0-9]{1,3}(\.[0-9]{1,2})?$' or (t->>'pct')::numeric > 100
       or (t->>'from')::numeric <= prev then
      raise exception 'الشرايح لازم تبقى من الأقل للأكبر، والنسبة لحد ١٠٠.' using errcode = 'P0001';
    end if;
    prev := (t->>'from')::numeric;
  end loop;
  begin
    insert into acc_staff_pay (chair_id, shop_id, from_month, pay_type, cycle, salary, daily, weekly, per_service, service_pct,
                               product_pct, drink_pct, after_discount, tiers, created_by)
    values (c.id, c.shop_id, p_from_month, coalesce(p_pay->>'pay_type', 'fixed_pct'), coalesce(p_pay->>'cycle', 'month'),
            coalesce((p_pay->>'salary')::numeric, 0), coalesce((p_pay->>'daily')::numeric, 0), coalesce((p_pay->>'weekly')::numeric, 0),
            coalesce((p_pay->>'per_service')::numeric, 0), (p_pay->>'service_pct')::numeric,
            coalesce((p_pay->>'product_pct')::numeric, 0), coalesce((p_pay->>'drink_pct')::numeric, 0),
            coalesce((p_pay->>'after_discount')::boolean, true), coalesce(p_pay->'tiers', '[]'::jsonb), auth.uid())
    on conflict (chair_id, from_month) do update set pay_type = excluded.pay_type, cycle = excluded.cycle, salary = excluded.salary,
      daily = excluded.daily, weekly = excluded.weekly, per_service = excluded.per_service, service_pct = excluded.service_pct,
      product_pct = excluded.product_pct, drink_pct = excluded.drink_pct, after_discount = excluded.after_discount, tiers = excluded.tiers,
      created_by = excluded.created_by, created_at = now()
    returning * into x;
  exception when check_violation or invalid_text_representation then
    raise exception 'فيه رقم مش مظبوط في المرتب أو النسب.' using errcode = 'P0001';
  end;
  return to_jsonb(x);
end $$;

/** Internal: the worker's share of every paid invoice line in [m0, m1): its key, kind, amount and share (split lines). */
create or replace function acc_staff_lines(p_chair uuid, m0 date, m1 date, p_after_discount boolean)
returns table (k text, kind text, amount numeric, share numeric)
language sql stable security definer set search_path = public as $$
  select l->>'key', line_kind(l),
         (line_total(l) - coalesce((l->>'disc')::numeric, 0))
           * case when p_after_discount and r.kind = 'sale' and (r.total + r.discount) > 0
                  then r.total::numeric / (r.total + r.discount) else 1 end,
         1.0 / greatest(cardinality(string_to_array(coalesce(nullif(l->>'worker', ''), r.barber), ' + ')), 1)
  from chairs c join receipts r on r.shop_id = c.shop_id, jsonb_array_elements(r.items) l
  where c.id = p_chair and r.voided_at is null
    and not (r.pay_method = 'credit' and r.credit_paid_at is null)
    and c.barber_name = any (string_to_array(coalesce(nullif(l->>'worker', ''), r.barber), ' + '))
    and (r.created_at at time zone 'Africa/Cairo')::date >= m0 and (r.created_at at time zone 'Africa/Cairo')::date < m1
$$;

-- live version: 20261212000000_accounting; pay types, cycles, commissions by kind, tiers, splits, paid invoices only
create or replace function acc_staff_statement(p_chair uuid, p_month text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c chairs; st acc_staff; v acc_staff_pay; mk text := coalesce(p_month, month_key(now())); m0 date; m1 date;
        sales numeric; svc_sales numeric; svc_n numeric; comm numeric; adv numeric; ded numeric; bon numeric; paid numeric;
        days int; weeks int; base numeric; tier_pct numeric; svc_pct numeric; ptype text;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الحلاق ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(c.shop_id);
  perform require_tier(c.shop_id, 2);
  if mk !~ '^\d{4}-\d{2}$' then raise exception 'الشهر مش مظبوط.' using errcode = 'P0001'; end if;
  select * into st from acc_staff where chair_id = c.id;
  v := acc_staff_pay_for(c.id, mk);
  ptype := coalesce(v.pay_type, 'fixed_pct');
  m0 := (mk || '-01')::date; m1 := (m0 + interval '1 month')::date;

  select coalesce(sum(amount * share), 0), coalesce(sum(amount * share) filter (where kind = 'service'), 0),
         coalesce(sum(share * sign(amount)) filter (where kind = 'service'), 0)
  into sales, svc_sales, svc_n from acc_staff_lines(c.id, m0, m1, coalesce(v.after_discount, true));

  -- tiers: the highest tier reached by the month's sales sets the service %
  select (t->>'pct')::numeric into tier_pct from jsonb_array_elements(coalesce(v.tiers, '[]'::jsonb)) t
  where (t->>'from')::numeric <= sales order by (t->>'from')::numeric desc limit 1;

  if ptype in ('pct', 'fixed_pct') then
    select coalesce(sum(case kind
             when 'service' then amount * share * coalesce(tier_pct, (st.rates->>k)::numeric, v.service_pct, c.commission_pct) / 100
             when 'product' then amount * share * coalesce(v.product_pct, 0) / 100
             when 'drink' then amount * share * coalesce(v.drink_pct, 0) / 100
             else 0 end), 0)
    into comm from acc_staff_lines(c.id, m0, m1, coalesce(v.after_discount, true));
  elsif ptype = 'per_service' then
    comm := svc_n * coalesce(v.per_service, 0);
  else
    comm := 0;
  end if;
  comm := round(comm, 2);

  -- days and weeks worked: attendance of a linked worker, else days with an invoice of theirs
  select count(distinct (a.in_at at time zone 'Africa/Cairo')::date), count(distinct date_trunc('week', a.in_at at time zone 'Africa/Cairo'))
  into days, weeks from attendance a
  where a.shop_id = c.shop_id and c.profile_id is not null and a.profile_id = c.profile_id
    and (a.in_at at time zone 'Africa/Cairo')::date >= m0 and (a.in_at at time zone 'Africa/Cairo')::date < m1;
  if coalesce(days, 0) = 0 then
    select count(distinct (r.created_at at time zone 'Africa/Cairo')::date), count(distinct date_trunc('week', r.created_at at time zone 'Africa/Cairo'))
    into days, weeks from receipts r
    where r.shop_id = c.shop_id and r.voided_at is null and r.kind = 'sale' and r.barber = c.barber_name
      and (r.created_at at time zone 'Africa/Cairo')::date >= m0 and (r.created_at at time zone 'Africa/Cairo')::date < m1;
  end if;

  base := case
    when v.id is null then coalesce(st.salary_monthly, 0)
    when ptype in ('monthly', 'fixed_pct') then v.salary
    when ptype = 'daily' then v.daily * days
    when ptype = 'weekly' then v.weekly * weeks
    else 0 end;

  select coalesce(sum(amount) filter (where kind = 'advance'), 0), coalesce(sum(amount) filter (where kind = 'deduction'), 0),
         coalesce(sum(amount) filter (where kind = 'bonus'), 0), coalesce(sum(amount) filter (where kind = 'payout'), 0)
  into adv, ded, bon, paid from acc_staff_moves where chair_id = c.id and month = mk and voided_at is null;
  svc_pct := coalesce(tier_pct, v.service_pct, c.commission_pct);
  return jsonb_build_object('chair_id', c.id, 'barber', c.barber_name, 'month', mk, 'sales', round(sales, 2), 'commission', comm,
    'commission_pct', c.commission_pct, 'rates', coalesce(st.rates, '{}'::jsonb),
    'salary', base, 'bonus', bon, 'advances', adv, 'deductions', ded, 'paid', paid,
    'due', base + comm + bon - adv - ded - paid,
    'pay', case when v.id is null then null else to_jsonb(v) - 'created_by' end,
    'pay_type', ptype, 'days_worked', coalesce(days, 0), 'weeks_worked', coalesce(weeks, 0), 'services_done', svc_n,
    'service_pct_now', svc_pct, 'tier_pct', tier_pct,
    'moves', coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at desc) from acc_staff_moves m where m.chair_id = c.id and m.month = mk), '[]'::jsonb));
end $$;

-- live version: 20261212000155_pos_lines_print_periods; a line may be shared by 2 – 3 workers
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
        st acc_settings; free_hand boolean; pr2 int; ld int; ldsum int := 0; wk text; overrides jsonb := '[]'::jsonb;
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

do $$
declare f text;
begin
  foreach f in array array['acc_staff_pay_for(uuid, text)', 'acc_staff_lines(uuid, date, date, boolean)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  foreach f in array array['acc_staff_pay_set(uuid, text, jsonb)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
