-- Phase 08, part 2 (owner's master plan R12.2, R12.4, R13.2, R13.3). Builds on shop_roles_audit_log.
--   * CRM tags: shop_customers.tags (vip or the shop's own words, at most 8); «new» and «regular» are worked out
--     from the visits (customer_auto_tag), never stored. Search can filter by a tag.
--   * Merge two customer cards: shop_customer_merge_preview shows the result first; shop_customer_merge needs
--     p_confirm = true and the owner («crm_merge»). The invoices move to the kept card, the other card goes,
--     and the audit log keeps both cards as they were.
--   * Customer file: tags, bookings (done / no-show) and reviews of the same phone at this shop.
--   * Shift re-open: the owner («shift_reopen») re-opens the shop's latest closed shift with a reason. The cash
--     difference posted at its close is voided; closing it again counts again. The log keeps the change.
--   * End-of-day report (acc_day_report): sales, payments, shifts, bookings, per barber, what is still open.
--     Expenses only with «money».
--   * Global search (shop_search) over customers, services, products, invoices and live bookings, each part only
--     when the role may open it; favourites (desk_favorites) are each person's own shortcuts in the desk.
-- No money rule changes: POS, invoices, payroll and stock work as before.

-- ============================================================ CRM tags
alter table shop_customers add column if not exists tags text[] not null default '{}';
alter table shop_customers drop constraint if exists shop_customers_tags_check;
alter table shop_customers add constraint shop_customers_tags_check check (cardinality(tags) <= 8);

drop trigger if exists shop_customers_audit on shop_customers;
create trigger shop_customers_audit after delete or update of name, phone, notes, tags on shop_customers
  for each row execute function audit_row();

/** «new» up to 1 visit, «regular» from 3 visits; null in between. */
create or replace function customer_auto_tag(p_visits bigint) returns text language sql immutable as $$
  select case when p_visits <= 1 then 'new' when p_visits >= 3 then 'regular' end
$$;

/** Internal: live invoices of a customer card. */
create or replace function customer_visits(p_customer uuid) returns bigint
language sql stable security definer set search_path = public as $$
  select count(*) from receipts r where r.customer_id = p_customer and r.voided_at is null
$$;

/** Internal: cleans a tag list (trimmed, 2–20 letters, no repeats, at most 8). vip is kept as the key «vip». */
create or replace function clean_tags(p text[]) returns text[] language plpgsql immutable as $$
declare t text; out_ text[] := '{}';
begin
  foreach t in array coalesce(p, '{}') loop
    t := regexp_replace(trim(t), '\s+', ' ', 'g');
    if lower(t) = 'vip' then t := 'vip'; end if;
    if t in ('new', 'regular') then continue; end if;   -- worked out from the visits, never stored
    if length(t) < 2 or length(t) > 20 then raise exception 'كل تاج من 2 لـ 20 حرف.' using errcode = 'P0001'; end if;
    if not t = any (out_) then out_ := out_ || t; end if;
  end loop;
  if cardinality(out_) > 8 then raise exception 'أقصى عدد 8 تاجات للزبون.' using errcode = 'P0001'; end if;
  return out_;
end $$;

/** Staff with «crm»: set a customer's tags. */
create or replace function shop_customer_tags_set(p_customer uuid, p_tags text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c shop_customers;
begin
  select * into c from shop_customers where id = p_customer;
  if c.id is null then raise exception 'الزبون ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_shop_perm(c.shop_id, 'crm');
  update shop_customers set tags = clean_tags(p_tags) where id = c.id returning * into c;
  return to_jsonb(c);
end $$;

-- the till and the customer book search, now with tags and an optional tag filter (copy of the live version)
drop function if exists shop_customer_search(uuid, text);
create or replace function shop_customer_search(p_shop uuid, p_q text default '', p_tag text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := trim(coalesce(p_q, '')); qd text := regexp_replace(trim(coalesce(p_q, '')), '[^0-9+]', '', 'g');
        tg text := nullif(trim(coalesce(p_tag, '')), '');
begin
  if not shop_can(p_shop, 'pos') then perform require_shop_perm(p_shop, 'crm'); end if;   -- the till picks a customer too
  return coalesce((select jsonb_agg(x order by x->>'last_at' desc nulls last) from (
    select jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'tags', to_jsonb(c.tags),
      'auto_tag', customer_auto_tag(v.visits), 'visits', v.visits,
      'spent', (select coalesce(sum(r.total), 0) from receipts r where r.customer_id = c.id and r.voided_at is null),
      'last_at', (select max(r.created_at) from receipts r where r.customer_id = c.id and r.voided_at is null)) x
    from shop_customers c cross join lateral (select customer_visits(c.id) as visits) v
    where c.shop_id = p_shop
      -- a name search has no digits: then the phone must not match everything ('%%')
      and (q = '' or c.name ilike '%' || q || '%' or (qd <> '' and c.phone like '%' || qd || '%'))
      and (tg is null or (tg in ('new', 'regular') and customer_auto_tag(v.visits) = tg) or tg = any (c.tags))
    order by c.created_at desc limit 50) y), '[]'::jsonb);
end $$;

-- the customer file: tags, bookings and reviews too (R13.2; debts come with phase 09) — copy of the live version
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
              where rv.shop_id = c.shop_id and p.phone = c.phone order by rv.created_at desc limit 10) rv), '[]'::jsonb) end);
end $$;

-- ============================================================ merging duplicate customers
/** Internal: what a merge would make (the kept card wins; the other fills what it lacks). */
create or replace function customer_merged(k shop_customers, d shop_customers) returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'name', case when k.name <> '' then k.name else d.name end,
    'phone', coalesce(k.phone, d.phone),
    'notes', left(trim(both E'\n' from concat_ws(E'\n', nullif(k.notes, ''), nullif(d.notes, ''))), 500),
    'tags', to_jsonb((select coalesce(array_agg(t order by o), '{}') from (
               select t, min(o) o from unnest(k.tags || d.tags) with ordinality u(t, o) group by t order by min(o) limit 8) x)))
$$;

/** Internal: a customer card as the merge screen shows it. */
create or replace function customer_card(c shop_customers) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone, 'notes', c.notes, 'tags', to_jsonb(c.tags),
    'visits', customer_visits(c.id), 'created_at', c.created_at)
$$;

/** Internal: both cards, checked: they exist, they differ, same shop, and the caller may merge there. */
create or replace function customer_merge_check(p_keep uuid, p_drop uuid) returns void
language plpgsql stable security definer set search_path = public as $$
declare k shop_customers; d shop_customers;
begin
  select * into k from shop_customers where id = p_keep;
  select * into d from shop_customers where id = p_drop;
  if k.id is null or d.id is null then raise exception 'الزبون ده مش موجود.' using errcode = 'P0001'; end if;
  if k.id = d.id then raise exception 'اختار زبونين مختلفين.' using errcode = 'P0001'; end if;
  if k.shop_id <> d.shop_id then raise exception 'الزبونين لازم يكونوا في نفس المحل.' using errcode = 'P0001'; end if;
  perform require_shop_perm(k.shop_id, 'crm_merge');
end $$;

/** Owner: what merging would do, before anything changes. */
create or replace function shop_customer_merge_preview(p_keep uuid, p_drop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare k shop_customers; d shop_customers;
begin
  perform customer_merge_check(p_keep, p_drop);
  select * into k from shop_customers where id = p_keep;
  select * into d from shop_customers where id = p_drop;
  return jsonb_build_object('keep', customer_card(k), 'drop', customer_card(d), 'result', customer_merged(k, d),
    'invoices_moving', (select count(*) from receipts where customer_id = d.id));
end $$;

/** Owner, after the preview: one card is left with both histories. Nothing happens without p_confirm. */
create or replace function shop_customer_merge(p_keep uuid, p_drop uuid, p_confirm boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k shop_customers; d shop_customers; k0 jsonb; m jsonb; moved int;
begin
  perform customer_merge_check(p_keep, p_drop);
  if not coalesce(p_confirm, false) then raise exception 'شوف شكل الدمج وأكده الأول.' using errcode = 'P0001'; end if;
  select * into k from shop_customers where id = p_keep for update;
  select * into d from shop_customers where id = p_drop for update;
  k0 := to_jsonb(k);
  m := customer_merged(k, d);
  update receipts set customer_id = k.id where customer_id = d.id;
  get diagnostics moved = row_count;
  delete from shop_customers where id = d.id;   -- first: the kept card may take its phone
  update shop_customers set name = m->>'name', phone = m->>'phone', notes = m->>'notes',
    tags = array(select jsonb_array_elements_text(m->'tags')) where id = k.id returning * into k;
  perform audit_write(k.shop_id, 'customer.merge', 'shop_customers', k.id::text,
    jsonb_build_object('keep', k0, 'drop', to_jsonb(d)), to_jsonb(k) || jsonb_build_object('invoices_moved', moved), 'دمج زبونين');
  return customer_card(k);
end $$;

/** Staff with «crm»: cards that look like the same person (the same name written the same way). */
create or replace function shop_customer_duplicates(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_shop_perm(p_shop, 'crm');
  return coalesce((select jsonb_agg(g order by g->>'name') from (
    select jsonb_build_object('name', min(c.name), 'cards', jsonb_agg(customer_card(c) order by c.created_at)) g
    from shop_customers c where c.shop_id = p_shop and trim(c.name) <> ''
    group by lower(regexp_replace(trim(c.name), '\s+', ' ', 'g')) having count(*) > 1
    limit 20) x), '[]'::jsonb);
end $$;

-- ============================================================ shift re-open (R12.4)
alter table acc_shifts add column if not exists reopened_at timestamptz;
alter table acc_shifts add column if not exists reopened_by uuid references profiles (id);
alter table acc_shifts add column if not exists reopen_reason text not null default '';
alter table acc_shifts drop constraint if exists acc_shifts_reopen_reason_check;
alter table acc_shifts add constraint acc_shifts_reopen_reason_check check (length(reopen_reason) <= 200);
alter table acc_shifts add column if not exists reopen_count int not null default 0;

/**
 * Owner: re-open the shop's latest closed shift, with a reason. The cash difference posted when it closed is
 * voided (closing again posts the new one). The audit log keeps the shift as it was.
 */
create or replace function acc_shift_reopen(p_shift uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare s acc_shifts; why text := left(trim(coalesce(p_reason, '')), 200);
begin
  select * into s from acc_shifts where id = p_shift;
  if s.id is null then raise exception 'الوردية دي مش موجودة.' using errcode = 'P0001'; end if;
  perform require_shop_perm(s.shop_id, 'shift_reopen');
  perform require_tier(s.shop_id, 2);
  if length(why) < 3 then raise exception 'اكتب سبب إعادة فتح الوردية.' using errcode = 'P0001'; end if;
  perform 1 from shops where id = s.shop_id for update;
  select * into s from acc_shifts where id = p_shift for update;
  if s.closed_at is null then raise exception 'الوردية دي لسه مفتوحة.' using errcode = 'P0001'; end if;
  if exists (select 1 from acc_shifts where shop_id = s.shop_id and closed_at is null) then
    raise exception 'فيه وردية مفتوحة. اقفلها الأول.' using errcode = 'P0001';
  end if;
  if exists (select 1 from acc_shifts where shop_id = s.shop_id and opened_at > s.opened_at) then
    raise exception 'تقدر تفتح آخر وردية بس.' using errcode = 'P0001';
  end if;
  update acc_ledger set voided_at = now(), voided_by = auth.uid(), void_reason = left('إعادة فتح الوردية: ' || why, 100)
    where shop_id = s.shop_id and kind = 'adjust' and ref_id = s.id and voided_at is null;
  update acc_shifts set closed_at = null, closed_by = null, expected_cash = null, counted_cash = null, diff = null,
    reopened_at = now(), reopened_by = auth.uid(), reopen_reason = why, reopen_count = reopen_count + 1
    where id = s.id;
  return acc_shift_report(s.id);
end $$;

-- ============================================================ end-of-day report (R12.4)
/** Staff with «reports» or «shift»: one Cairo day of the shop, to read, print or share. */
create or replace function acc_day_report(p_shop uuid, p_day date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare d date := coalesce(p_day, (now() at time zone 'Africa/Cairo')::date); money_ boolean := shop_can(p_shop, 'money');
begin
  if not shop_can(p_shop, 'shift') then perform require_shop_perm(p_shop, 'reports'); end if;
  perform require_tier(p_shop, 2);
  if d > (now() at time zone 'Africa/Cairo')::date or d < (now() at time zone 'Africa/Cairo')::date - 366 then
    raise exception 'اختار يوم من السنة اللي فاتت.' using errcode = 'P0001';
  end if;
  return (with inv as (
      select * from receipts r where r.shop_id = p_shop and (r.created_at at time zone 'Africa/Cairo')::date = d
    ), live as (select * from inv where voided_at is null)
    select jsonb_build_object(
      'day', d, 'shop', (select name from shops where id = p_shop),
      'invoices', (select count(*) from live),
      'sales', (select coalesce(sum(total), 0) from live),
      'discounts', (select coalesce(sum(discount), 0) from live),
      'voided', (select count(*) from inv where voided_at is not null),
      'by_pay', coalesce((select jsonb_object_agg(pay_method, a) from (select pay_method, sum(total) a from live group by 1) x), '{}'::jsonb),
      'by_barber', coalesce((select jsonb_agg(jsonb_build_object('barber', b, 'n', n, 'amount', a) order by a desc)
                             from (select coalesce(nullif(barber, ''), 'من غير اسم') b, count(*) n, sum(total) a from live group by 1) x), '[]'::jsonb),
      'expenses', case when money_ then (select coalesce(sum(amount), 0) from shop_expenses where shop_id = p_shop and voided_at is null and day = d) end,
      'shifts', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'opened_at', s.opened_at, 'closed_at', s.closed_at,
                    'opening_cash', s.opening_cash, 'expected_cash', s.expected_cash, 'counted_cash', s.counted_cash, 'diff', s.diff,
                    'note', s.note, 'reopen_count', s.reopen_count, 'reopen_reason', s.reopen_reason,
                    'closed_by_name', (select full_name from profiles where id = s.closed_by)) order by s.opened_at)
                  from acc_shifts s where s.shop_id = p_shop and (s.opened_at at time zone 'Africa/Cairo')::date = d), '[]'::jsonb),
      'bookings', (select jsonb_build_object(
                    'done', count(*) filter (where t.status in ('done', 'paid') and (t.finished_at at time zone 'Africa/Cairo')::date = d),
                    'no_show', count(*) filter (where t.status = 'no_show' and (coalesce(t.called_at, t.created_at) at time zone 'Africa/Cairo')::date = d),
                    'cancelled', count(*) filter (where t.status = 'cancelled' and (t.created_at at time zone 'Africa/Cairo')::date = d))
                  from tickets t where t.shop_id = p_shop
                    and coalesce(t.finished_at, t.called_at, t.created_at) >= (d - 1)::timestamp at time zone 'Africa/Cairo'),
      -- carried over: still live now, or finished that day and not billed yet
      'open_items', jsonb_build_object(
          'live', (select count(*) from tickets t where t.shop_id = p_shop and t.status in ('requested', 'booked', 'queued', 'called', 'serving')),
          'unbilled', (select count(*) from tickets t where t.shop_id = p_shop and t.status = 'done'
                         and (t.finished_at at time zone 'Africa/Cairo')::date = d
                         and not exists (select 1 from receipts r where r.ticket_id = t.id and r.voided_at is null)),
          'open_shift', exists (select 1 from acc_shifts s where s.shop_id = p_shop and s.closed_at is null))));
end $$;

-- ============================================================ global search and favourites (R12.2)
/** Internal: a search text safe inside ilike (its % and _ are plain letters). */
create or replace function like_text(p text) returns text language sql immutable as $$
  select '%' || replace(replace(replace(p, '\', '\\'), '%', '\%'), '_', '\_') || '%'
$$;

/** Staff: one box for the whole desk. Each part only when the role may open it; 5 of each at most. */
create or replace function shop_search(p_shop uuid, p_q text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := left(trim(coalesce(p_q, '')), 60); qd text := regexp_replace(coalesce(p_q, ''), '[^0-9]', '', 'g'); lk text;
begin
  perform require_shop_perm(p_shop, 'search');
  if length(q) < 2 then
    return jsonb_build_object('customers', '[]'::jsonb, 'services', '[]'::jsonb, 'items', '[]'::jsonb, 'invoices', '[]'::jsonb, 'bookings', '[]'::jsonb);
  end if;
  lk := like_text(q);
  return jsonb_build_object(
    'customers', case when shop_can(p_shop, 'crm') or shop_can(p_shop, 'pos') then coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('id', c.id, 'name', c.name, 'phone', c.phone) x from shop_customers c
        where c.shop_id = p_shop and (c.name ilike lk or (length(qd) >= 3 and c.phone like '%' || qd || '%'))
        order by c.created_at desc limit 5) y), '[]'::jsonb) else '[]'::jsonb end,
    'services', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('key', c.key, 'name', coalesce(ss.display_name, c.name)) x
        from service_catalog c left join shop_services ss on ss.shop_id = p_shop and ss.key = c.key
        where (c.shop_id is null or c.shop_id = p_shop) and coalesce(ss.display_name, c.name) ilike lk
        order by c.sort limit 5) y), '[]'::jsonb),
    'items', coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('id', i.id, 'name', i.name, 'kind', i.kind, 'price', i.price) x from shop_items i
        where i.shop_id = p_shop and i.active and i.name ilike lk order by i.name limit 5) y), '[]'::jsonb),
    'invoices', case when shop_can(p_shop, 'pos') then coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('id', r.id, 'no', r.no, 'total', r.total, 'created_at', r.created_at, 'customer_name', r.customer_name,
                                  'voided', r.voided_at is not null) x from receipts r
        where r.shop_id = p_shop and ((q ~ '^#?[0-9]{1,9}$' and r.no = ltrim(q, '#')::int) or r.customer_name ilike lk)
        order by r.created_at desc limit 5) y), '[]'::jsonb) else '[]'::jsonb end,
    'bookings', case when shop_can(p_shop, 'queue') then coalesce((select jsonb_agg(x) from (
        select jsonb_build_object('id', t.id, 'no', t.no, 'name', t.name, 'status', t.status, 'scheduled_at', t.scheduled_at) x
        from tickets t
        where t.shop_id = p_shop and t.status in ('requested', 'booked', 'queued', 'called', 'serving')
          and (t.name ilike lk or (length(qd) >= 3 and t.phone like '%' || qd || '%'))
        order by t.created_at desc limit 5) y), '[]'::jsonb) else '[]'::jsonb end);
end $$;

create table if not exists desk_favorites (
  shop_id uuid not null references shops (id) on delete cascade,
  user_id uuid not null references profiles (id) on delete cascade,
  keys text[] not null default '{}' check (cardinality(keys) <= 8),
  updated_at timestamptz not null default now(),
  primary key (shop_id, user_id)
);
alter table desk_favorites enable row level security;   -- through the functions below only
revoke all on desk_favorites from public, anon, authenticated;

/** Staff: my shortcuts in this shop's desk (section keys, in my order). */
create or replace function desk_favorites_get(p_shop uuid) returns text[]
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((select keys from desk_favorites where shop_id = p_shop and user_id = auth.uid()), '{}');
end $$;

create or replace function desk_favorites_set(p_shop uuid, p_keys text[]) returns text[]
language plpgsql security definer set search_path = public as $$
declare k text; out_ text[] := '{}';
begin
  perform require_staff(p_shop);
  foreach k in array coalesce(p_keys, '{}') loop
    if k !~ '^[a-z_]{2,20}$' then raise exception 'اختصار مش مظبوط.' using errcode = 'P0001'; end if;
    if not k = any (out_) then out_ := out_ || k; end if;
  end loop;
  if cardinality(out_) > 8 then raise exception 'أقصى عدد 8 اختصارات.' using errcode = 'P0001'; end if;
  insert into desk_favorites (shop_id, user_id, keys) values (p_shop, auth.uid(), out_)
  on conflict (shop_id, user_id) do update set keys = excluded.keys, updated_at = now();
  return out_;
end $$;

-- ============================================================ grants
do $$
declare f text;
begin
  foreach f in array array['customer_visits(uuid)', 'clean_tags(text[])', 'customer_merged(shop_customers, shop_customers)',
                           'customer_card(shop_customers)', 'customer_merge_check(uuid, uuid)', 'like_text(text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  foreach f in array array['shop_customer_tags_set(uuid, text[])', 'shop_customer_search(uuid, text, text)', 'shop_customer_get(uuid)',
                           'shop_customer_merge_preview(uuid, uuid)', 'shop_customer_merge(uuid, uuid, boolean)', 'shop_customer_duplicates(uuid)',
                           'acc_shift_reopen(uuid, text)', 'acc_day_report(uuid, date)', 'shop_search(uuid, text)',
                           'desk_favorites_get(uuid)', 'desk_favorites_set(uuid, text[])'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
