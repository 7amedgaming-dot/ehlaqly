-- The barber's home (owner's master plan §7, phase 03):
--  R7.2 / R7.3  numbers for any period (day / week / month / year / custom) next to the period before it:
--               sales of services, products and drinks, customers, cash, and for the owner expenses and profit;
--  R7.5         each person hides the cards they don't want, per shop (not one setting for the whole shop);
--  R7.8 / R7.9  why the shop is hidden from customers (each reason on its own, the subscription only one of them),
--               and the days left in the subscription for the small banner 7 / 3 / 1 days before it ends.
-- New functions only; nothing existing is redefined.

-- ============================================================ each person's hidden cards
create table if not exists shop_home_prefs (
  shop_id uuid not null references shops (id) on delete cascade,
  profile_id uuid not null references profiles (id) on delete cascade,
  hide text[] not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (shop_id, profile_id)
);
-- no policy: read and written only through shop_home_status / shop_home_cards_set
alter table shop_home_prefs enable row level security;
do $$ begin
  revoke all on shop_home_prefs from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on shop_home_prefs from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then revoke all on shop_home_prefs from authenticated; end if;
end $$;

/** The cards on the home that a person may hide. Keep in sync with HOME_CARDS in src/components/barber/home-lib.ts. */
create or replace function home_card_keys() returns text[] language sql immutable as $$
  select array['sales', 'services', 'products', 'drinks', 'customers', 'cash', 'expenses', 'profit']
$$;

-- ============================================================ the period before
/**
 * The period to compare with, the same length just before. A month from its first day compares with the same days
 * of the month before (a whole month with the whole month before); a year from 1 January with the same days a year
 * earlier; anything else (one day, a week, custom dates) with the same number of days right before it.
 */
create or replace function home_prev_period(p_from date, p_to date, out prev_from date, out prev_to date)
language plpgsql immutable as $$
declare len int := p_to - p_from + 1;
begin
  if len > 1 and p_from = date_trunc('month', p_from)::date and p_to < (p_from + interval '1 month')::date then
    prev_from := (p_from - interval '1 month')::date;
    prev_to := case when p_to = (p_from + interval '1 month' - interval '1 day')::date then p_from - 1
                    else (p_to - interval '1 month')::date end;
  elsif len > 1 and p_from = date_trunc('year', p_from)::date and p_to < (p_from + interval '1 year')::date then
    prev_from := (p_from - interval '1 year')::date;
    prev_to := (p_to - interval '1 year')::date;
  else
    prev_to := p_from - 1;
    prev_from := p_from - len;
  end if;
end $$;

-- ============================================================ the numbers of one period
/**
 * One period's numbers, from the live (not voided) invoices, the same as «التقارير»:
 * sales and what they came from, invoices, customers (invoices + finished bookings without one), cash taken.
 * Expenses (expenses + staff pay and advances + purchases) and profit (sales − expenses, as in «الربح والخسارة»)
 * only for the owner: null for anyone else.
 */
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
    'expenses', case when p_owner then (select amount from costs) end,
    'profit', case when p_owner then (select coalesce(sum(total), 0) from inv) - (select amount from costs) end)
$$;

/** «الرئيسية»: the chosen period and the one before it, for the shop's staff. */
create or replace function shop_home_numbers(p_shop uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare owner_ boolean; pv record;
begin
  perform require_staff(p_shop);
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 366 then
    raise exception 'المدة مش مظبوطة.' using errcode = 'P0001';
  end if;
  owner_ := is_shop_owner(p_shop) or is_admin();
  select * into pv from home_prev_period(p_from, p_to);
  return jsonb_build_object('from', p_from, 'to', p_to, 'prev_from', pv.prev_from, 'prev_to', pv.prev_to, 'owner', owner_,
    'cur', home_period_numbers(p_shop, p_from, p_to, owner_),
    'prev', home_period_numbers(p_shop, pv.prev_from, pv.prev_to, owner_));
end $$;

-- ============================================================ visibility, subscription end, my cards
/**
 * What the home shows above the numbers, for the shop's staff:
 *  hidden_reasons: why customers can't find the shop, each on its own (empty = shown):
 *    deleted · held / name / location / phone (the approval check) · review (waiting for the team) ·
 *    subscription (ended) · plan (a plan that isn't listed for customers);
 *  sub (owner only): the state, when it ends and the days left, for the banner 7 / 3 / 1 days before;
 *  hide: the cards this person hid.
 */
create or replace function shop_home_status(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s shops; su subscriptions; st text; ends timestamptz; why text[] := '{}'; owner_ boolean;
begin
  perform require_staff(p_shop);
  select * into s from shops where id = p_shop;
  owner_ := is_shop_owner(p_shop) or is_admin();
  st := sub_state(p_shop);
  if s.deleted_at is not null then why := why || 'deleted'::text; end if;
  if not s.is_verified then why := why || coalesce(shop_approval_issue(s), 'review'); end if;
  if st not in ('trial', 'active', 'grace') then why := why || 'subscription'::text; end if;
  if not shop_listed(p_shop) then why := why || 'plan'::text; end if;
  select * into su from subscriptions where shop_id = p_shop;
  ends := case st when 'trial' then su.trial_ends_at when 'active' then su.period_end
                  when 'grace' then su.period_end + interval '3 days' end;
  return jsonb_build_object(
    'visible', cardinality(why) = 0,
    'hidden_reasons', to_jsonb(why),
    'sub', case when owner_ then jsonb_build_object('state', st, 'ends_at', ends, 'auto_renew', coalesce(su.auto_renew, false),
             'days_left', case when ends is not null then greatest(0, ceil(extract(epoch from ends - now()) / 86400))::int end) end,
    'hide', to_jsonb(coalesce((select hide from shop_home_prefs where shop_id = p_shop and profile_id = auth.uid()), '{}'::text[])));
end $$;

/** Hide cards on the home, for this person in this shop only. Returns the saved list. */
create or replace function shop_home_cards_set(p_shop uuid, p_hide text[]) returns text[]
language plpgsql security definer set search_path = public as $$
declare k text; clean text[] := '{}';
begin
  perform require_staff(p_shop);
  if cardinality(coalesce(p_hide, '{}')) > 20 then raise exception 'الكارت ده مش موجود.' using errcode = 'P0001'; end if;
  foreach k in array coalesce(p_hide, '{}') loop
    if not (k = any (home_card_keys())) then raise exception 'الكارت ده مش موجود.' using errcode = 'P0001'; end if;
    if not (k = any (clean)) then clean := clean || k; end if;
  end loop;
  insert into shop_home_prefs (shop_id, profile_id, hide, updated_at) values (p_shop, auth.uid(), clean, now())
  on conflict (shop_id, profile_id) do update set hide = excluded.hide, updated_at = now();
  return clean;
end $$;

-- internal helpers: not callable from the browser; the three RPCs only for signed-in users
do $$
declare f text;
begin
  foreach f in array array['home_card_keys()', 'home_prev_period(date, date)', 'home_period_numbers(uuid, date, date, boolean)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  foreach f in array array['shop_home_numbers(uuid, date, date)', 'shop_home_status(uuid)', 'shop_home_cards_set(uuid, text[])'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
