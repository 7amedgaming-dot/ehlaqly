-- Each plan tier gets its own desk, and the server keeps the tier-only features to their tier:
--   tier 3 «محل بسيط» (start): requests, simple numbers, profile. No POS / products / customer book.
--   tier 2 «محل بسيستم» (pro): the full system (POS, products, drinks, customer book, reports...).
--   tier 1 «محل كبير» (chain): everything + customisation (sections shown, invoice note) and per-barber sales.
-- Admin shop list shows each shop's monthly usage against its plan limit.

/** The shop's tier from its plan: 1 (chain), 2 (pro), 3 (start, or no plan). */
create or replace function shop_tier(p_shop uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select pl.tier from subscriptions su join plans pl on pl.key = su.plan where su.shop_id = p_shop), 3)
$$;

/** Refuses unless the shop's tier is p_tier or higher (1 is the highest). The team (admin) may always. */
create or replace function require_tier(p_shop uuid, p_tier int) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if is_admin() or shop_tier(p_shop) <= p_tier then return; end if;
  raise exception '%', case when p_tier = 1 then 'الميزة دي في باقة «محل كبير». رقّي باقتك من «الاشتراك».'
                            else 'الميزة دي في باقة «محل بسيستم» وأعلى. رقّي باقتك من «الاشتراك».' end
    using errcode = 'P0001';
end $$;

-- POS sales, products / drinks and the customer book are the system tiers' (2 and 1).
-- Guarded where rows are created, so every path (RPC or not) is covered without copying the RPCs.
create or replace function tier2_guard() returns trigger language plpgsql as $$
begin
  perform require_tier(new.shop_id, 2);
  return new;
end $$;
drop trigger if exists shop_items_tier on shop_items;
create trigger shop_items_tier before insert on shop_items for each row execute function tier2_guard();
drop trigger if exists shop_customers_tier on shop_customers;
create trigger shop_customers_tier before insert on shop_customers for each row execute function tier2_guard();
-- a POS sale is a receipt with a sale key; the plain receipt (shop_receipt_create) stays for every tier
drop trigger if exists receipts_pos_tier on receipts;
create trigger receipts_pos_tier before insert on receipts for each row when (new.idem_key is not null) execute function tier2_guard();

-- ============================================================ tier 1: customisation
alter table shops add column if not exists desk_hide text[] not null default '{}';
alter table shops add column if not exists receipt_note text not null default '' check (length(receipt_note) <= 120);

/** What the desk needs to know about the shop's look (staff). */
create or replace function shop_custom_get(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s shops;
begin
  perform require_staff(p_shop);
  select * into s from shops where id = p_shop;
  return jsonb_build_object('tier', shop_tier(p_shop), 'hide', to_jsonb(s.desk_hide), 'receipt_note', s.receipt_note);
end $$;

/** Owner of a «محل كبير» chooses the desk sections to hide and a line printed at the bottom of every invoice. */
create or replace function shop_custom_set(p_shop uuid, p_hide text[], p_receipt_note text) returns void
language plpgsql security definer set search_path = public as $$
declare k text;
begin
  perform require_owner(p_shop);
  perform require_tier(p_shop, 1);
  foreach k in array coalesce(p_hide, '{}') loop
    if k not in ('products', 'drinks', 'customers', 'invoices', 'services', 'home', 'queue', 'report') then
      raise exception 'قسم مش معروف.' using errcode = 'P0001';
    end if;
  end loop;
  if length(trim(coalesce(p_receipt_note, ''))) > 120 then raise exception 'السطر أقصاه 120 حرف.' using errcode = 'P0001'; end if;
  update shops set desk_hide = (select coalesce(array_agg(distinct x), '{}') from unnest(coalesce(p_hide, '{}')) x),
    receipt_note = trim(coalesce(p_receipt_note, '')) where id = p_shop;
end $$;

/**
 * «محل كبير»: sales per barber from live invoices between two Cairo days, with each barber's commission
 * (owner only: commissions are private).
 */
create or replace function shop_barber_report(p_shop uuid, p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  perform require_tier(p_shop, 1);
  if p_to < p_from or p_to - p_from > 366 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x order by (x->>'total')::int desc) from (
    select jsonb_build_object('barber', coalesce(nullif(r.barber, ''), 'من غير اسم'), 'invoices', count(*), 'total', sum(r.total),
             'commission_pct', ch.commission_pct,
             'commission', case when ch.commission_pct is null then null else round(sum(r.total) * ch.commission_pct / 100.0)::int end) x
    from receipts r
    left join lateral (select c.commission_pct from chairs c where c.shop_id = p_shop and c.barber_name = r.barber limit 1) ch on true
    where r.shop_id = p_shop and r.voided_at is null and (r.created_at at time zone 'Africa/Cairo')::date between p_from and p_to
    group by coalesce(nullif(r.barber, ''), 'من غير اسم'), ch.commission_pct) y), '[]'::jsonb);
end $$;

-- ============================================================ admin: usage per shop
create or replace function admin_shops(p_q text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := '%' || trim(coalesce(p_q, '')) || '%';
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x order by (x->>'deleted_at') is not null, (x->>'created_at') desc) from (
    select jsonb_build_object('id', s.id, 'name', s.name, 'slug', s.slug, 'area', s.area, 'is_verified', s.is_verified,
             'everywhere', s.everywhere, 'badge', s.badge, 'is_open', s.is_open, 'state', sub_state(s.id),
             'plan', pl.name, 'owner', p.full_name, 'phone', p.phone, 'created_at', s.created_at, 'deleted_at', s.deleted_at,
             'rating_avg', s.rating_avg, 'rating_count', s.rating_count,
             'bookings_30d', (select count(*) from tickets t where t.shop_id = s.id and t.source = 'app' and t.created_at > now() - interval '30 days'),
             'used', coalesce(u.tickets, 0), 'limit', pl.monthly_tickets,
             'usage_pct', case when pl.monthly_tickets is null then null else round(coalesce(u.tickets, 0) * 100.0 / pl.monthly_tickets)::int end) as x
    from shops s left join profiles p on p.id = s.owner_id
         left join subscriptions su on su.shop_id = s.id left join plans pl on pl.key = su.plan
         left join shop_usage u on u.shop_id = s.id and u.month = month_key(now())
    where s.name ilike q or s.area ilike q or coalesce(p.phone, '') ilike q or coalesce(p.full_name, '') ilike q
    order by s.deleted_at is not null, s.created_at desc limit 200) y), '[]'::jsonb);
end $$;

do $$
declare f text;
begin
  foreach f in array array['tier2_guard()', 'require_tier(uuid, integer)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;
