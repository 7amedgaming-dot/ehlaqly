-- احلقلي: subscriptions, invoices, monthly ticket limits, the shop's own payment numbers, and
-- paying the shop directly (confirmed by the barber). Same rules as src/lib/billing.ts.
--
--  * Customers never pay احلقلي. Shops pay a plan by how many tickets they get in a calendar month (Cairo).
--  * Every ticket counts once at creation (app, QR, walk-in), one per person, even if cancelled or a no-show.
--    A retried booking (same request id) is not created or counted twice. A group fits whole or not at all.
--  * Warn the owner at 80% and 95%. At the limit: no new tickets; current turns keep working.
--  * New shops: 7-day trial. Auto-renew only after the owner approved the amount and date.
--  * Yearly = 10 months' price for 12 months; the ticket limit still resets every month.
--  * Prices in USD with the EGP amount; every invoice keeps the rate and its date.
--  * An invoice is only marked paid by the payment provider (settle_invoice, server-only).
--  * Customer payments go straight to the shop; the barber confirms receiving them.

-- ============================================================ plans and the dollar rate
create table if not exists plans (
  key text primary key,
  name text not null,
  usd int not null check (usd > 0),
  monthly_tickets int check (monthly_tickets is null or monthly_tickets > 0),  -- null = no limit
  sort int not null default 0
);
insert into plans (key, name, usd, monthly_tickets, sort) values
  ('start', 'بداية', 10, 1000, 1),
  ('pro', 'نمو', 20, 4000, 2),
  ('salon', 'احتراف', 50, 15000, 3),
  ('chain', 'أعمال', 100, null, 4)
on conflict (key) do update set name = excluded.name, usd = excluded.usd, monthly_tickets = excluded.monthly_tickets, sort = excluded.sort;

create table if not exists fx_rates (
  id bigserial primary key,
  egp_per_usd numeric(10, 2) not null check (egp_per_usd > 1 and egp_per_usd < 1000),
  set_at timestamptz not null default now(),
  set_by uuid references profiles (id)
);

-- ============================================================ subscriptions, usage, invoices
create table if not exists subscriptions (
  shop_id uuid primary key references shops (id) on delete cascade,
  plan text not null references plans (key),
  cycle text not null default 'month' check (cycle in ('month', 'year')),
  status text not null check (status in ('trial', 'active', 'canceled')),
  trial_ends_at timestamptz,
  period_end timestamptz,
  auto_renew boolean not null default false,
  renew_approved_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists shop_usage (
  shop_id uuid not null references shops (id) on delete cascade,
  month text not null,              -- 'YYYY-MM' in Cairo time
  tickets int not null default 0 check (tickets >= 0),
  primary key (shop_id, month)
);

create table if not exists invoices (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  plan text not null references plans (key),
  cycle text not null check (cycle in ('month', 'year')),
  usd int not null check (usd > 0),
  egp_per_usd numeric(10, 2) not null,
  rate_date timestamptz not null,
  egp int not null,
  status text not null default 'pending' check (status in ('pending', 'paid', 'failed', 'void')),
  auto_renew boolean not null default false,
  is_renewal boolean not null default false,
  idempotency_key text unique,
  provider text not null default 'paymob',
  provider_ref text unique,
  period_start timestamptz,
  period_end timestamptz,
  created_at timestamptz not null default now(),
  settled_at timestamptz
);
create index if not exists invoices_shop on invoices (shop_id, created_at desc);
create unique index if not exists invoices_one_pending on invoices (shop_id) where status = 'pending';

-- A booking request id per customer, so a retried request returns the first result.
create table if not exists booking_requests (
  request_id text primary key check (length(request_id) between 8 and 64),
  customer_id uuid not null references profiles (id) on delete cascade,
  result jsonb not null,
  created_at timestamptz not null default now()
);

-- ============================================================ the shop's own payment details
create table if not exists shop_pay_settings (
  shop_id uuid primary key references shops (id) on delete cascade,
  vodafone text check (vodafone is null or vodafone ~ '^01[0125][0-9]{8}$'),
  instapay text check (instapay is null or length(instapay) between 3 and 60),
  card_pos boolean not null default false,          -- card machine in the shop
  gateway_ready boolean not null default false,     -- online card payments: set only after the shop links its own merchant account
  updated_at timestamptz not null default now()
);

alter table shops add column if not exists loyalty10 boolean not null default false;

alter table tickets add column if not exists pay_discount int not null default 0 check (pay_discount >= 0);
alter table tickets add column if not exists pay_confirmed boolean not null default false;
alter table tickets add column if not exists pay_received int check (pay_received is null or pay_received between 0 and 100000);
alter table tickets add column if not exists pay_confirmed_at timestamptz;
alter table tickets add column if not exists pay_confirmed_by uuid references profiles (id);

-- Every new shop starts a 7-day trial («بداية» limits) and gets an empty payment-settings row.
create or replace function shops_after_insert() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into subscriptions (shop_id, plan, cycle, status, trial_ends_at) values (new.id, 'start', 'month', 'trial', now() + interval '7 days')
  on conflict (shop_id) do nothing;
  insert into shop_pay_settings (shop_id) values (new.id) on conflict (shop_id) do nothing;
  return new;
end $$;
drop trigger if exists shops_after_insert on shops;
create trigger shops_after_insert after insert on shops for each row execute function shops_after_insert();
-- shops created before this migration
insert into subscriptions (shop_id, plan, cycle, status, trial_ends_at)
  select id, 'start', 'month', 'trial', now() + interval '7 days' from shops on conflict (shop_id) do nothing;
insert into shop_pay_settings (shop_id) select id from shops on conflict (shop_id) do nothing;

-- ============================================================ helpers
create or replace function is_shop_owner(p_shop uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from shops where id = p_shop and owner_id = auth.uid()) or is_admin()
$$;

create or replace function require_owner(p_shop uuid) returns void language plpgsql stable security definer set search_path = public as $$
begin
  if not is_shop_owner(p_shop) then raise exception 'صاحب المحل بس اللي يقدر يعمل ده.' using errcode = 'P0001'; end if;
end $$;

create or replace function month_key(p_at timestamptz) returns text language sql immutable as $$
  select to_char(p_at at time zone 'Africa/Cairo', 'YYYY-MM')
$$;

create or replace function add_period(p_from timestamptz, p_cycle text) returns timestamptz language sql immutable as $$
  select p_from + case when p_cycle = 'year' then interval '12 months' else interval '1 month' end
$$;

-- none | trial | active | grace (renewal failing, 3 days) | ended
create or replace function sub_state(p_shop uuid, p_now timestamptz default now()) returns text
language sql stable security definer set search_path = public as $$
  select case
    when s.shop_id is null then 'none'
    when s.status = 'trial' then case when p_now < s.trial_ends_at then 'trial' else 'ended' end
    when s.status = 'active' and p_now < s.period_end then 'active'
    when s.status = 'active' and s.auto_renew and p_now < s.period_end + interval '3 days' then 'grace'
    else 'ended'
  end
  from (select 1) one left join subscriptions s on s.shop_id = p_shop
$$;

-- Monthly ticket limit: null = no limit, 0 = cannot create tickets.
create or replace function ticket_limit(p_shop uuid, p_now timestamptz default now()) returns int
language sql stable security definer set search_path = public as $$
  select case when sub_state(p_shop, p_now) in ('none', 'ended') then 0
              else (select p.monthly_tickets from subscriptions s join plans p on p.key = s.plan where s.shop_id = p_shop) end
$$;

/**
 * Reserve p_n tickets (a whole group at once) before creating them. Call with the shop row locked.
 * Returns null and counts them, or the reason for the shop. Warns the owner at 80% and 95%.
 */
create or replace function take_tickets(p_shop uuid, p_n int, p_now timestamptz default now()) returns text
language plpgsql security definer set search_path = public as $$
declare lim int := ticket_limit(p_shop, p_now); used int; mk text := month_key(p_now); owner uuid;
begin
  if p_n < 1 then return null; end if;
  if lim = 0 then
    return 'اشتراك المحل في احلقلي خلص. الأدوار الحالية شغالة، بس مينفعش تضيف تذاكر جديدة قبل ما تجدد من «الاشتراك».';
  end if;
  insert into shop_usage (shop_id, month, tickets) values (p_shop, mk, 0) on conflict (shop_id, month) do nothing;
  select tickets into used from shop_usage where shop_id = p_shop and month = mk for update;
  if lim is not null and used + p_n > lim then
    return case when lim - used > 0
      then format('فاضل في باقتك %s تذكرة بس الشهر ده، والطلب محتاج %s. الأدوار الحالية شغالة، وتقدر ترقّي الباقة من «الاشتراك».', lim - used, p_n)
      else format('وصلت لحد باقتك الشهري (%s تذكرة). الأدوار الحالية شغالة، وتقدر ترقّي الباقة من «الاشتراك».', lim) end;
  end if;
  update shop_usage set tickets = tickets + p_n where shop_id = p_shop and month = mk;
  if lim is not null then
    select owner_id into owner from shops where id = p_shop;
    if used < lim * 0.95 and used + p_n >= lim * 0.95 then
      perform notify_user(owner, p_shop, 'warn', 'قرّبت تخلّص باقتك',
        format('استخدمت %s من %s تذكرة الشهر ده. لما توصل للحد مش هتقدر تضيف تذاكر جديدة.', used + p_n, lim));
    elsif used < lim * 0.8 and used + p_n >= lim * 0.8 then
      perform notify_user(owner, p_shop, 'info', 'استخدمت 80% من باقتك', format('%s من %s تذكرة الشهر ده.', used + p_n, lim));
    end if;
  end if;
  return null;
end $$;

-- ============================================================ booking (replaces init versions)
drop function if exists book(uuid, jsonb, uuid, text, int);
create or replace function book(p_shop uuid, p_members jsonb, p_pref_chair uuid default null,
                                p_mode text default 'walk', p_travel_min int default 10, p_request_id text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  u uuid := require_user(); p profiles; s shops; grp uuid := gen_random_uuid();
  m jsonb; k text; keys text[]; dur int; price int; n int; i int := 0; t tickets; out_ids uuid[] := '{}'; first_no int;
  prev jsonb; res jsonb;
begin
  select * into p from profiles where id = u for update;     -- one booking at a time per customer
  if p.id is null then raise exception 'لازم تسجل دخول الأول.' using errcode = 'P0001'; end if;
  -- A retried request (double tap, network retry) returns the first answer and creates nothing.
  if p_request_id is not null then
    select result into prev from booking_requests where request_id = p_request_id and customer_id = u;
    if prev is not null then return prev; end if;
  end if;
  if exists (select 1 from tickets where customer_id = u and status in ('queued', 'called', 'serving', 'done')) then
    raise exception 'عندك حجز شغال بالفعل.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_members) <> 'array' or jsonb_array_length(p_members) not between 1 and 5 then
    raise exception 'عدد الأفراد من 1 لـ 5.' using errcode = 'P0001';
  end if;
  if p_mode not in ('walk', 'car') then raise exception 'طريقة المجي مش مظبوطة.' using errcode = 'P0001'; end if;
  s := lock_shop(p_shop);
  if not s.is_verified then raise exception 'المحل مش موجود.' using errcode = 'P0001'; end if;
  if not s.is_open then raise exception 'المحل مقفول دلوقتي.' using errcode = 'P0001'; end if;
  if p_pref_chair is not null and not exists (select 1 from chairs where id = p_pref_chair and shop_id = p_shop) then
    raise exception 'الحلاق ده مش في المحل.' using errcode = 'P0001';
  end if;
  n := jsonb_array_length(p_members);
  -- Check every member's services before taking anything from the shop's monthly limit.
  for m in select value from jsonb_array_elements(p_members) loop
    if jsonb_typeof(m) <> 'array' or jsonb_array_length(m) = 0 then raise exception 'اختار خدمة لكل فرد.' using errcode = 'P0001'; end if;
    for k in select x from jsonb_array_elements_text(m) x loop
      if not svc_offered(p_shop, k) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
    end loop;
  end loop;
  -- The whole group fits in the shop's monthly limit, or none of it is created.
  if take_tickets(p_shop, n) is not null then
    raise exception 'المحل ده مش بياخد حجوزات جديدة من الأبليكيشن دلوقتي. جرّب محل تاني قريب.' using errcode = 'P0001';
  end if;
  for m in select value from jsonb_array_elements(p_members) loop
    i := i + 1;
    select array_agg(distinct x) into keys from jsonb_array_elements_text(m) x;
    dur := 0; price := 0;
    foreach k in array keys loop
      dur := dur + (select duration_min from service_catalog where key = k);
      price := price + svc_price(s, k);
    end loop;
    update shops set next_ticket_no = next_ticket_no + 1 where id = p_shop returning next_ticket_no - 1 into first_no;
    insert into tickets (shop_id, customer_id, group_id, group_index, group_size, no, name, phone, source, services,
                         duration_min, price, preferred_chair_id, queue_pos, travel_mode, travel_min, checked_in)
    values (p_shop, u, case when n > 1 then grp end, case when n > 1 then i end, case when n > 1 then n end, first_no,
            case when n > 1 then p.full_name || ' · فرد ' || i else p.full_name end, p.phone, 'app', keys,
            dur, price, p_pref_chair,
            (select coalesce(max(queue_pos), 0) + 1 from tickets where shop_id = p_shop),
            p_mode, greatest(0, least(240, p_travel_min)), false)
    returning * into t;
    out_ids := out_ids || t.id;
  end loop;
  update tickets tk set initial_wait_min = greatest(1, ceil(e.start_min))::int
    from shop_estimate(p_shop) e where e.ticket_id = tk.id and tk.id = any (out_ids);
  perform notify_user(u, p_shop, 'ok', case when n > 1 then 'اتحجزت أدوار المجموعة' else 'اتحجز دورك' end,
    'في ' || s.name || '. هنقولك تتحرك امتى.');
  perform settle_shop(p_shop, now());
  res := jsonb_build_object('ticket_ids', to_jsonb(out_ids));
  if p_request_id is not null then
    insert into booking_requests (request_id, customer_id, result) values (p_request_id, u, res);
  end if;
  return res;
end $$;

create or replace function shop_add_walk_in(p_shop uuid, p_services text[], p_pref_chair uuid default null, p_name text default '')
returns uuid language plpgsql security definer set search_path = public as $$
declare s shops; k text; dur int := 0; price int := 0; t tickets; no_ int; full_msg text;
begin
  perform require_staff(p_shop);
  s := lock_shop(p_shop);
  if p_services is null or cardinality(p_services) = 0 then raise exception 'اختار خدمة.' using errcode = 'P0001'; end if;
  foreach k in array p_services loop
    if not svc_offered(p_shop, k) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
    dur := dur + (select duration_min from service_catalog where key = k);
    price := price + svc_price(s, k);
  end loop;
  full_msg := take_tickets(p_shop, 1);
  if full_msg is not null then raise exception '%', full_msg using errcode = 'P0001'; end if;
  update shops set next_ticket_no = next_ticket_no + 1 where id = p_shop returning next_ticket_no - 1 into no_;
  insert into tickets (shop_id, no, name, source, services, duration_min, price, preferred_chair_id, queue_pos, checked_in)
  values (p_shop, no_, coalesce(nullif(trim(p_name), ''), 'زبون'), 'walk_in', p_services, dur, price, p_pref_chair,
          (select coalesce(max(queue_pos), 0) + 1 from tickets where shop_id = p_shop), true)
  returning * into t;
  perform settle_shop(p_shop, now());
  return t.id;
end $$;

/** Join the queue from the QR poster at the shop door, with or without an account. */
create or replace function join_qr(p_shop uuid, p_name text, p_phone text default null, p_service text default 'hair')
returns jsonb language plpgsql security definer set search_path = public as $$
declare s shops; t tickets; no_ int; u uuid := auth.uid();
begin
  if length(trim(coalesce(p_name, ''))) < 2 then raise exception 'اكتب اسمك عشان الحلاق يناديك بيه.' using errcode = 'P0001'; end if;
  if p_phone is not null and p_phone <> '' and p_phone !~ '^01[0125][0-9]{8}$' then raise exception 'رقم الموبايل مش مظبوط.' using errcode = 'P0001'; end if;
  s := lock_shop(p_shop);
  if not s.is_verified or not s.is_open then raise exception 'المحل مش بياخد دور دلوقتي.' using errcode = 'P0001'; end if;
  if not svc_offered(p_shop, p_service) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
  if take_tickets(p_shop, 1) is not null then
    raise exception 'المحل ده مش بياخد دور جديد من الـ QR دلوقتي. كلّم الحلاق.' using errcode = 'P0001';
  end if;
  update shops set next_ticket_no = next_ticket_no + 1 where id = p_shop returning next_ticket_no - 1 into no_;
  insert into tickets (shop_id, customer_id, no, name, phone, source, services, duration_min, price, queue_pos, checked_in)
  values (p_shop, u, no_, left(trim(p_name), 40), nullif(p_phone, ''), 'qr', array[p_service],
          (select duration_min from service_catalog where key = p_service), svc_price(s, p_service),
          (select coalesce(max(queue_pos), 0) + 1 from tickets where shop_id = p_shop), true)
  returning * into t;
  perform settle_shop(p_shop, now());
  return jsonb_build_object('ticket_id', t.id, 'no', t.no,
    'wait_min', coalesce((select ceil(start_min)::int from shop_estimate(p_shop) where ticket_id = t.id), 0));
end $$;

-- ============================================================ paying the shop (replaces init pay)
create or replace function pay(p_ticket uuid, p_method text, p_tip int default 0, p_stars int default 0,
                               p_tags text[] default '{}', p_comment text default '')
returns void language plpgsql security definer set search_path = public as $$
declare t tickets := my_ticket_locked(p_ticket); ps shop_pay_settings; s shops; prior int; disc int := 0; total int;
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
  -- Shops that turned it on give every 10th haircut free (the first service), from the shop's side.
  if s.loyalty10 and t.customer_id is not null then
    select count(*) into prior from tickets where shop_id = t.shop_id and customer_id = t.customer_id and status = 'paid';
    if prior % 10 = 9 then disc := least(t.price, svc_price(s, t.services[1])); end if;
  end if;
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

/** The shop confirms it received the money (cash, transfer or card machine). Confirming twice does nothing. */
create or replace function shop_confirm_payment(p_ticket uuid, p_method text, p_amount int) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets;
begin
  select * into t from tickets where id = p_ticket for update;
  if t.id is null then raise exception 'العملية دي مش موجودة.' using errcode = 'P0001'; end if;
  perform require_staff(t.shop_id);
  if t.pay_confirmed then return; end if;
  if t.status not in ('done', 'paid') then raise exception 'الحلاقة لسه ما خلصتش.' using errcode = 'P0001'; end if;
  if p_method not in ('cash', 'vodafone_cash', 'instapay', 'card') then raise exception 'اختار طريقة الدفع.' using errcode = 'P0001'; end if;
  if p_amount is null or p_amount not between 0 and 100000 then raise exception 'اكتب المبلغ صح.' using errcode = 'P0001'; end if;
  update tickets set status = 'paid', pay_method = p_method, pay_received = p_amount, pay_confirmed = true,
                     paid_total = coalesce(paid_total, p_amount), pay_confirmed_at = now(), pay_confirmed_by = auth.uid()
    where id = t.id;
end $$;

/** Owner: the shop's payment numbers. Online card payment is turned on separately, only with the shop's own gateway. */
create or replace function shop_set_pay(p_shop uuid, p_vodafone text, p_instapay text, p_card_pos boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  if p_vodafone is not null and p_vodafone <> '' and p_vodafone !~ '^01[0125][0-9]{8}$' then
    raise exception 'الرقم لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.' using errcode = 'P0001';
  end if;
  insert into shop_pay_settings (shop_id, vodafone, instapay, card_pos, updated_at)
  values (p_shop, nullif(trim(p_vodafone), ''), nullif(trim(p_instapay), ''), coalesce(p_card_pos, false), now())
  on conflict (shop_id) do update set vodafone = excluded.vodafone, instapay = excluded.instapay, card_pos = excluded.card_pos, updated_at = now();
end $$;

create or replace function shop_set_loyalty(p_shop uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  update shops set loyalty10 = coalesce(p_on, false) where id = p_shop;
end $$;

-- ============================================================ subscription actions
/** Everything the owner sees before approving: USD, EGP, rate and its date, and the end of the period. */
create or replace function plan_quote(p_plan text, p_cycle text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pl plans; fx fx_rates; usd int;
begin
  select * into pl from plans where key = p_plan;
  if pl.key is null then raise exception 'الباقة دي مش موجودة.' using errcode = 'P0001'; end if;
  if p_cycle not in ('month', 'year') then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  select * into fx from fx_rates order by set_at desc limit 1;
  usd := case when p_cycle = 'year' then pl.usd * 10 else pl.usd end;
  return jsonb_build_object('plan', pl.key, 'name', pl.name, 'cycle', p_cycle, 'usd', usd,
    'egp_per_usd', fx.egp_per_usd, 'rate_date', fx.set_at, 'egp', case when fx.id is null then null else round(usd * fx.egp_per_usd)::int end,
    'period_end', add_period(now(), p_cycle));
end $$;

/**
 * Owner approves a plan: creates one pending invoice with the rate used. Nothing changes until the
 * payment provider confirms it (settle_invoice). The same idempotency key returns the same invoice.
 */
create or replace function plan_checkout(p_shop uuid, p_plan text, p_cycle text, p_auto_renew boolean, p_approved boolean, p_key text)
returns uuid language plpgsql security definer set search_path = public as $$
declare q jsonb; inv uuid;
begin
  perform require_owner(p_shop);
  if not coalesce(p_approved, false) then raise exception 'لازم توافق على المبلغ وموعد التجديد الأول.' using errcode = 'P0001'; end if;
  if p_key is null or length(p_key) not between 8 and 64 then raise exception 'طلب مش مظبوط.' using errcode = 'P0001'; end if;
  select id into inv from invoices where idempotency_key = p_key and shop_id = p_shop;
  if inv is not null then return inv; end if;
  q := plan_quote(p_plan, p_cycle);
  if q->>'egp' is null then raise exception 'سعر الدولار لسه ما اتحددش. كلّم الدعم.' using errcode = 'P0001'; end if;
  perform 1 from shops where id = p_shop for update;
  update invoices set status = 'void' where shop_id = p_shop and status = 'pending';
  insert into invoices (shop_id, plan, cycle, usd, egp_per_usd, rate_date, egp, auto_renew, idempotency_key)
  values (p_shop, p_plan, p_cycle, (q->>'usd')::int, (q->>'egp_per_usd')::numeric, (q->>'rate_date')::timestamptz, (q->>'egp')::int,
          coalesce(p_auto_renew, false), p_key)
  returning id into inv;
  return inv;
end $$;

/**
 * The payment provider's answer (Paymob webhook, verified on the server). The only way an invoice is paid.
 * A repeated call for the same invoice does nothing.
 */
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
    where id = inv.id;
  insert into subscriptions (shop_id, plan, cycle, status, period_end, auto_renew, renew_approved_at, updated_at)
  values (inv.shop_id, inv.plan, inv.cycle, 'active', add_period(frm, inv.cycle), inv.auto_renew, case when inv.auto_renew then now() end, now())
  on conflict (shop_id) do update set plan = excluded.plan, cycle = excluded.cycle, status = 'active', trial_ends_at = null,
    period_end = excluded.period_end, auto_renew = excluded.auto_renew, renew_approved_at = excluded.renew_approved_at, updated_at = now();
  perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'ok', 'اتدفع الاشتراك', 'باقتك اتفعلت.');
end $$;

/** Cancel the trial before the first charge: nothing is charged, and no new tickets after this. */
create or replace function plan_cancel_trial(p_shop uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  update subscriptions set status = 'canceled', trial_ends_at = now(), auto_renew = false, updated_at = now()
    where shop_id = p_shop and status = 'trial';
  if not found then raise exception 'مفيش تجربة شغالة.' using errcode = 'P0001'; end if;
end $$;

/** Stop auto-renew (the plan keeps working to the end of the paid period), or turn it back on with approval. */
create or replace function plan_set_auto_renew(p_shop uuid, p_on boolean, p_approved boolean default false) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  if p_on and not coalesce(p_approved, false) then raise exception 'لازم توافق على مبلغ التجديد وموعده.' using errcode = 'P0001'; end if;
  update subscriptions set auto_renew = p_on, renew_approved_at = case when p_on then now() end, updated_at = now()
    where shop_id = p_shop and status = 'active';
  if not found then raise exception 'مفيش اشتراك مدفوع.' using errcode = 'P0001'; end if;
end $$;

/** Admin sets the USD→EGP rate used for new invoices. */
create or replace function admin_set_fx(p_rate numeric) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  insert into fx_rates (egp_per_usd, set_by) values (round(p_rate, 2), auth.uid());
end $$;

/** The owner's view of the subscription: status, usage this month, invoices. */
create or replace function shop_billing(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare lim int;
begin
  perform require_owner(p_shop);
  lim := ticket_limit(p_shop);
  return jsonb_build_object(
    'state', sub_state(p_shop),
    'sub', (select to_jsonb(s) from subscriptions s where shop_id = p_shop),
    'limit', lim,
    'used', coalesce((select tickets from shop_usage where shop_id = p_shop and month = month_key(now())), 0),
    'invoices', coalesce((select jsonb_agg(to_jsonb(i) order by i.created_at desc) from invoices i where i.shop_id = p_shop), '[]'::jsonb));
end $$;

/**
 * Hourly: a paid period that ends with auto-renew on gets one pending renewal invoice (the provider
 * charges the saved payment token and answers through settle_invoice). Never charges without approval.
 */
create or replace function billing_tick() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; q jsonb;
begin
  for r in
    select s.* from subscriptions s
    where s.status = 'active' and s.auto_renew and s.renew_approved_at is not null and s.period_end <= now() + interval '1 day'
      and not exists (select 1 from invoices i where i.shop_id = s.shop_id and i.status = 'pending')
  loop
    q := plan_quote(r.plan, r.cycle);
    if q->>'egp' is null then continue; end if;
    insert into invoices (shop_id, plan, cycle, usd, egp_per_usd, rate_date, egp, auto_renew, is_renewal, idempotency_key)
    values (r.shop_id, r.plan, r.cycle, (q->>'usd')::int, (q->>'egp_per_usd')::numeric, (q->>'rate_date')::timestamptz, (q->>'egp')::int,
            true, true, 'renew-' || r.shop_id || '-' || to_char(r.period_end, 'YYYYMMDD'));
    n := n + 1;
  end loop;
  return n;
end $$;

-- ============================================================ access rules
alter table plans enable row level security;
alter table fx_rates enable row level security;
alter table subscriptions enable row level security;
alter table shop_usage enable row level security;
alter table invoices enable row level security;
alter table booking_requests enable row level security;
alter table shop_pay_settings enable row level security;

drop policy if exists plans_read on plans;
create policy plans_read on plans for select using (true);
drop policy if exists fx_read on fx_rates;
create policy fx_read on fx_rates for select using (true);
drop policy if exists subs_read on subscriptions;
create policy subs_read on subscriptions for select using (is_shop_owner(shop_id) or is_shop_staff(shop_id));
drop policy if exists usage_read on shop_usage;
create policy usage_read on shop_usage for select using (is_shop_owner(shop_id) or is_shop_staff(shop_id));
drop policy if exists invoices_read on invoices;
create policy invoices_read on invoices for select using (is_shop_owner(shop_id));
drop policy if exists pay_read on shop_pay_settings;
create policy pay_read on shop_pay_settings for select using (true);   -- the numbers customers transfer to
-- booking_requests: no policy = no direct access.

-- Internal: only other database functions (or the server with the service key) may call these.
do $$
declare f text;
begin
  foreach f in array array['take_tickets(uuid,int,timestamptz)', 'settle_invoice(uuid,boolean,text)', 'billing_tick()', 'shops_after_insert()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;

-- Renewals are checked every hour.
do $$
begin
  -- two steps: cron.job only exists when pg_cron is installed
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    execute $q$
      select cron.schedule('ehlaqly-billing', '17 * * * *', 'select public.billing_tick()')
      where not exists (select 1 from cron.job where jobname = 'ehlaqly-billing')
    $q$;
  end if;
end $$;
