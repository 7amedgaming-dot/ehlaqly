-- Commercial V2 phases 6 + 9 (docs/EHLAQLY_COMMERCIAL_V2.md): marketing orders kept on the server.
-- The marketing package prices move from the TS preview into marketing_offers (one source for the app);
-- an order copies the offer's price and duration at creation, so a later price edit never changes it.
-- Payment for marketing is arranged with the team on WhatsApp (owner 2026-12-14); the admin records it here.
-- Prices seeded = the owner-approved prices (docs/EHLAQLY_COMMERCIAL_RULES.md §2, §3): no price change.

create table marketing_offers (
  key text primary key check (key ~ '^(social|bundle):[A-Z]+$'),
  kind text not null check (kind in ('social', 'bundle')),
  tier text not null check (tier in ('START', 'GROWTH', 'PRO')),
  price_egp int not null check (price_egp between 1 and 1000000),
  duration_days int not null default 30 check (duration_days between 1 and 365),
  orderable boolean not null default true,
  sort int not null default 0,
  updated_at timestamptz not null default now(),
  unique (kind, tier)
);
alter table marketing_offers enable row level security;
revoke all on table marketing_offers from public, anon, authenticated;
insert into marketing_offers (key, kind, tier, price_egp, sort) values
  ('social:START', 'social', 'START', 1500, 1), ('social:GROWTH', 'social', 'GROWTH', 3000, 2), ('social:PRO', 'social', 'PRO', 5000, 3),
  ('bundle:START', 'bundle', 'START', 3000, 4), ('bundle:GROWTH', 'bundle', 'GROWTH', 6000, 5), ('bundle:PRO', 'bundle', 'PRO', 15000, 6);

create table marketing_orders (
  id uuid primary key default gen_random_uuid(),
  ref bigint generated always as identity unique,
  shop_id uuid not null references shops (id) on delete cascade,
  created_by uuid not null references profiles (id),
  request_key uuid not null,
  offer_key text not null references marketing_offers (key),
  kind text not null,
  tier text not null,
  price_egp int not null,
  duration_days int not null,
  note text check (note is null or char_length(note) <= 500),
  status text not null default 'new' check (status in ('new', 'awaiting_payment', 'in_progress', 'done', 'cancelled')),
  payment_status text not null default 'unpaid' check (payment_status in ('unpaid', 'paid', 'refunded')),
  admin_note text check (admin_note is null or char_length(admin_note) <= 1000),
  starts_on date,
  ends_on date check (ends_on is null or starts_on is null or ends_on >= starts_on),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (shop_id, request_key)
);
create index marketing_orders_shop_recent on marketing_orders (shop_id, created_at desc);
create index marketing_orders_status_recent on marketing_orders (status, created_at desc);
alter table marketing_orders enable row level security;
revoke all on table marketing_orders from public, anon, authenticated;

create trigger platform_audit after insert or update or delete on marketing_offers
  for each row execute function platform_audit_row('always', 'key');
create trigger platform_audit after insert or update or delete on marketing_orders
  for each row execute function platform_audit_row('always', 'id');

create function marketing_order_json(o marketing_orders) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_build_object('id', o.id, 'ref', 'MZ-' || o.ref, 'shop_id', o.shop_id, 'offer_key', o.offer_key, 'kind', o.kind,
    'tier', o.tier, 'price_egp', o.price_egp, 'duration_days', o.duration_days, 'note', o.note, 'status', o.status,
    'payment_status', o.payment_status, 'starts_on', o.starts_on, 'ends_on', o.ends_on, 'created_at', o.created_at,
    'updated_at', o.updated_at)
$$;

/** The marketing packages a shop owner can order, priced by the server. */
create function marketing_offers_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_user();
  return (select coalesce(jsonb_agg(jsonb_build_object('key', key, 'kind', kind, 'tier', tier, 'price_egp', price_egp,
            'duration_days', duration_days) order by sort, key), '[]'::jsonb)
          from marketing_offers where orderable);
end $$;

/** The shop owner orders a package. Price and duration come from marketing_offers; the same request_key returns the same order. */
create function marketing_order_create(p_shop uuid, p_key uuid, p_offer text, p_note text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); f marketing_offers; o marketing_orders; note_ text := nullif(btrim(p_note), '');
begin
  perform require_owner(p_shop);
  if p_key is null then raise exception 'الطلب ناقص.' using errcode = 'P0001'; end if;
  if char_length(note_) > 500 then raise exception 'الملاحظة طويلة (500 حرف بالكتير).' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('ehlaqly:marketing_order'), hashtext(p_shop::text));
  select * into o from marketing_orders where shop_id = p_shop and request_key = p_key;
  if found then return marketing_order_json(o); end if;
  select * into f from marketing_offers where key = p_offer and orderable;
  if not found then raise exception 'الباقة دي مش متاحة دلوقتي.' using errcode = 'P0001'; end if;
  if (select count(*) from marketing_orders where shop_id = p_shop and status in ('new', 'awaiting_payment')) >= 5 then
    raise exception 'عندك طلبات تسويق مفتوحة كتير. استنى ردّ الفريق أو الغي طلب.' using errcode = 'P0001';
  end if;
  insert into marketing_orders (shop_id, created_by, request_key, offer_key, kind, tier, price_egp, duration_days, note)
  values (p_shop, u, p_key, f.key, f.kind, f.tier, f.price_egp, f.duration_days, note_) returning * into o;
  return marketing_order_json(o);
end $$;

/** The shop's marketing orders, newest first (owner only). */
create function my_marketing_orders(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  return (select coalesce(jsonb_agg(marketing_order_json(o) order by o.created_at desc), '[]'::jsonb)
          from (select * from marketing_orders where shop_id = p_shop order by created_at desc limit 50) o);
end $$;

/** The owner cancels an order the team has not started and that is not paid. */
create function marketing_order_cancel(p_order uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o marketing_orders;
begin
  select * into o from marketing_orders where id = p_order for update;
  if not found then raise exception 'الطلب مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(o.shop_id);
  if o.status not in ('new', 'awaiting_payment') or o.payment_status <> 'unpaid' then
    raise exception 'الطلب ده مينفعش يتلغي من هنا. كلّم الفريق على واتساب.' using errcode = 'P0001', hint = 'not_allowed';
  end if;
  update marketing_orders set status = 'cancelled', updated_at = now() where id = p_order returning * into o;
  return marketing_order_json(o);
end $$;

/** Marketing orders for the platform team (perm 'coupons' = the marketing area), newest first. */
create function admin_marketing_orders(p_status text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('coupons') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return (select coalesce(jsonb_agg(marketing_order_json(o) || jsonb_build_object('admin_note', o.admin_note, 'shop_name', s.name,
            'shop_code', s.shop_code, 'owner_name', p.full_name, 'owner_phone', p.phone) order by o.created_at desc), '[]'::jsonb)
          from (select * from marketing_orders where p_status is null or status = p_status order by created_at desc limit 200) o
          join shops s on s.id = o.shop_id left join profiles p on p.id = s.owner_id);
end $$;

/** The team moves an order along. Work starts only after the payment is recorded; a finished or cancelled order is closed. */
create function admin_marketing_order_update(p_order uuid, p_status text, p_payment_status text, p_admin_note text default null,
                                             p_starts_on date default null, p_ends_on date default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o marketing_orders; n marketing_orders; owner_ uuid;
begin
  if not platform_can('coupons') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select * into o from marketing_orders where id = p_order for update;
  if not found then raise exception 'الطلب مش موجود.' using errcode = 'P0001'; end if;
  if p_status not in ('new', 'awaiting_payment', 'in_progress', 'done', 'cancelled')
     or p_payment_status not in ('unpaid', 'paid', 'refunded') then
    raise exception 'الحالة مش مظبوطة.' using errcode = 'P0001';
  end if;
  if o.status in ('done', 'cancelled') and p_status <> o.status then
    raise exception 'الطلب ده اتقفل.' using errcode = 'P0001', hint = 'not_allowed';
  end if;
  if p_status in ('in_progress', 'done') and p_payment_status <> 'paid' then
    raise exception 'سجّل الدفع الأول قبل بدء التنفيذ.' using errcode = 'P0001';
  end if;
  if p_payment_status = 'refunded' and o.payment_status <> 'paid' and o.payment_status <> 'refunded' then
    raise exception 'مفيش دفع يترجّع.' using errcode = 'P0001';
  end if;
  if p_ends_on is not null and p_starts_on is not null and p_ends_on < p_starts_on then
    raise exception 'تاريخ النهاية قبل البداية.' using errcode = 'P0001';
  end if;
  update marketing_orders set status = p_status, payment_status = p_payment_status,
    admin_note = nullif(btrim(p_admin_note), ''), starts_on = p_starts_on, ends_on = p_ends_on, updated_at = now()
  where id = p_order returning * into n;
  if n.status <> o.status or n.payment_status <> o.payment_status then
    select owner_id into owner_ from shops where id = n.shop_id;
    perform notify_user(owner_, n.shop_id, 'info', 'تحديث طلب التسويق MZ-' || n.ref,
      'حالة طلبك: ' || case n.status when 'new' then 'جديد' when 'awaiting_payment' then 'مستني الدفع'
        when 'in_progress' then 'شغالين عليه' when 'done' then 'خلص' else 'اتلغى' end
      || ' · الدفع: ' || case n.payment_status when 'paid' then 'اتسجل' when 'refunded' then 'اترجع' else 'لسه' end);
  end if;
  return marketing_order_json(n);
end $$;

/** The admin edits a marketing package price or hides it; existing orders keep the price they were made at. */
create function admin_set_marketing_offer(p_key text, p_price_egp int, p_orderable boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare f marketing_offers;
begin
  if not platform_can('plans.edit') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_price_egp is null or p_price_egp not between 1 and 1000000 or p_orderable is null then
    raise exception 'السعر مش مظبوط.' using errcode = 'P0001';
  end if;
  update marketing_offers set price_egp = p_price_egp, orderable = p_orderable, updated_at = now() where key = p_key returning * into f;
  if not found then raise exception 'الباقة مش موجودة.' using errcode = 'P0001'; end if;
  return to_jsonb(f);
end $$;

/** Every marketing package, hidden ones too, for the admin. */
create function admin_marketing_offers() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('coupons') and not platform_can('plans.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(f) order by f.sort, f.key), '[]'::jsonb) from marketing_offers f);
end $$;

revoke all on function marketing_order_json(marketing_orders), marketing_offers_list(), marketing_order_create(uuid, uuid, text, text),
  my_marketing_orders(uuid), marketing_order_cancel(uuid), admin_marketing_orders(text),
  admin_marketing_order_update(uuid, text, text, text, date, date), admin_set_marketing_offer(text, int, boolean),
  admin_marketing_offers() from public, anon, authenticated;
grant execute on function marketing_offers_list(), marketing_order_create(uuid, uuid, text, text), my_marketing_orders(uuid),
  marketing_order_cancel(uuid), admin_marketing_orders(text), admin_marketing_order_update(uuid, text, text, text, date, date),
  admin_set_marketing_offer(text, int, boolean), admin_marketing_offers() to authenticated;
