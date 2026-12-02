-- phase 12 part 9: move staff and stock between branches keeping history; pause; archive (R20.3)
--
-- Moves happen inside one business (a main shop and its branches), by the owner only, and are written to
--   branch_transfers, which can never be changed or deleted.
-- A worker moves with their account, role, commission and staff file to a new place in the other branch. Their
--   old place stays in the old branch, unlinked, as the history of what they did there (its staff file is
--   marked «left»). A worker serving or with live bookings cannot move until those are finished or moved.
-- Stock moves as a transfer out of one branch and into the other (stock_moves 'transfer_out' / 'transfer_in'),
--   at the source's average cost; the destination's moving average takes it in. The item is matched in the
--   other branch by barcode, then by name and variant, or made there with the same details and no stock.
-- Pause and archive (shops.branch_status): a paused or archived branch is locked like an ended plan (hidden from
--   customers, no bookings) and is not billed; its data stays readable by the owner. Both need no live bookings.
--   An archived branch leaves the branch lists; it can be brought back (it is then due its fee again).

alter table shops add column if not exists branch_status text not null default 'active'
  check (branch_status in ('active', 'paused', 'archived'));

alter table stock_moves drop constraint if exists stock_moves_reason_check;
alter table stock_moves add constraint stock_moves_reason_check
  check (reason in ('restock', 'adjust', 'sale', 'void', 'purchase', 'purchase_void', 'return', 'damage', 'loss', 'count',
                    'purchase_return', 'transfer_out', 'transfer_in'));

create table if not exists branch_transfers (
  id uuid primary key default gen_random_uuid(),
  main_shop_id uuid not null references shops (id) on delete cascade,
  kind text not null check (kind in ('staff', 'stock', 'status')),
  from_shop uuid not null references shops (id) on delete cascade,
  to_shop uuid references shops (id) on delete cascade,
  chair_from uuid references chairs (id) on delete set null,
  chair_to uuid references chairs (id) on delete set null,
  item_from uuid references shop_items (id) on delete set null,
  item_to uuid references shop_items (id) on delete set null,
  qty int check (qty is null or qty > 0),
  detail text not null default '' check (length(detail) <= 120),
  note text not null default '' check (length(note) <= 200),
  created_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists branch_transfers_main on branch_transfers (main_shop_id, created_at desc);
alter table branch_transfers enable row level security;   -- no policies: read through branch_transfer_log
revoke all on branch_transfers from public, anon, authenticated;

create or replace function branch_transfers_locked() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from shops where id = old.main_shop_id) then return old; end if;
  raise exception 'سجل النقل بين الفروع مبيتعدلش ومبيتمسحش.' using errcode = 'P0001';
end $$;
drop trigger if exists branch_transfers_locked on branch_transfers;
create trigger branch_transfers_locked before update or delete on branch_transfers
  for each row execute function branch_transfers_locked();

/** Internal: the main shop of a shop's business (itself when it is a main shop). */
create or replace function business_main(p_shop uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select coalesce(main_shop_id, id) from shops where id = p_shop
$$;

/** Internal: both shops in the caller's one business, owned by the caller; returns the main shop. */
create or replace function require_same_business(p_from uuid, p_to uuid) returns uuid
language plpgsql stable security definer set search_path = public as $$
declare m uuid := business_main(p_from);
begin
  perform require_owner(p_from);
  perform require_owner(p_to);
  if p_from = p_to then raise exception 'اختار فرع تاني.' using errcode = 'P0001'; end if;
  if m is null or m is distinct from business_main(p_to) then
    raise exception 'النقل بيكون بين فروع نفس المحل بس.' using errcode = 'P0001';
  end if;
  if exists (select 1 from shops where id in (p_from, p_to) and deleted_at is not null) then
    raise exception 'المحل ده مش موجود.' using errcode = 'P0001';
  end if;
  return m;
end $$;

-- live version: 20261212000236_branches_billing.sql; a paused or archived branch is locked
create or replace function effective_subscription(p_shop uuid, p_at timestamptz) returns subscriptions
language plpgsql stable security definer set search_path = public as $$
declare s subscriptions; i invoices; target_limit int; b shops;
begin
  select * into b from shops where id = p_shop;
  if b.main_shop_id is not null then
    s := effective_subscription(b.main_shop_id, p_at);
    s.shop_id := p_shop;
    s.next_plan_invoice := null;
    s.temp_until := null; s.temp_invoice := null;
    if b.branch_status <> 'active' or not exists (select 1 from plans where key = s.plan and 'branches' = any (features)) then
      s.status := 'paused';   -- paused or archived, or the main shop left Business: sub_state gives 'ended'
    elsif s.status = 'active' then
      s.period_end := least(s.period_end, coalesce(b.branch_paid_until, '-infinity'::timestamptz));
    end if;
    return s;
  end if;
  select * into s from subscriptions where shop_id = p_shop;
  if s.status = 'active' and s.next_plan_invoice is not null then
    select * into i from invoices where id = s.next_plan_invoice and shop_id = p_shop
      and status = 'paid' and period_start <= p_at;
    if found then
      select max_staff into target_limit from plans where key = i.plan;
      if target_limit is not null and plan_worker_count(p_shop) > target_limit then return s; end if;
      s.plan := i.plan;
      s.cycle := i.cycle;
      s.period_end := i.period_end;
      s.next_plan_invoice := null;
    end if;
  end if;
  return s;
end $$;

-- live version: 20261212000236_branches_billing.sql; only active branches are billed
create or replace function branch_fee_lines(p_main uuid)
returns table (branch_id uuid, name text, paid_until timestamptz, from_at timestamptz, egp int)
language plpgsql stable security definer set search_path = public as $$
declare s subscriptions; full_ int; cycle_len numeric;
begin
  s := effective_subscription(p_main, now());
  if s.status is distinct from 'active' or s.period_end is null or s.period_end <= now() then return; end if;
  select pl.branch_usd * 50 * case when s.cycle = 'year' then 10 else 1 end into full_
    from plans pl where pl.key = s.plan and 'branches' = any (pl.features);
  if full_ is null then return; end if;
  cycle_len := extract(epoch from (s.period_end - (s.period_end - case s.cycle when 'year' then interval '1 year' else interval '1 month' end)));
  return query
    select b.id, b.name, b.branch_paid_until, greatest(now(), coalesce(b.branch_paid_until, now())),
           least(full_, ceil(full_ * extract(epoch from (s.period_end - greatest(now(), coalesce(b.branch_paid_until, now())))) / cycle_len))::int
    from shops b
    where b.main_shop_id = p_main and b.deleted_at is null and b.branch_status = 'active'
      and coalesce(b.branch_paid_until, '-infinity') < s.period_end
    order by b.created_at;
end $$;

-- Moving a worker -------------------------------------------------------------------------------------
create or replace function branch_move_worker(p_chair uuid, p_to uuid, p_note text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare c chairs; m uuid; nid uuid; dst shops;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الحلاق ده مش موجود.' using errcode = 'P0001'; end if;
  m := require_same_business(c.shop_id, p_to);
  perform 1 from shops where id in (c.shop_id, p_to) order by id for update;
  select * into c from chairs where id = p_chair for update;
  select * into dst from shops where id = p_to;
  if dst.main_shop_id is not null and dst.branch_status <> 'active' then
    raise exception 'الفرع ده واقف أو متأرشف.' using errcode = 'P0001';
  end if;
  if c.profile_id is null then raise exception 'النقل للعامل اللي داخل بحسابه بس.' using errcode = 'P0001'; end if;
  if c.ticket_id is not null or exists (select 1 from tickets t where t.shop_id = c.shop_id
       and (t.chair_id = c.id or t.preferred_chair_id = c.id) and t.status in ('requested', 'booked', 'queued', 'called', 'serving')) then
    raise exception 'العامل ده عليه زباين أو حجوزات. خلّصها أو انقلها الأول.' using errcode = 'P0001', hint = 'branch_busy';
  end if;
  update chairs set profile_id = null, status = 'off' where id = c.id;
  insert into chairs (shop_id, position, barber_name, profile_id, role, commission_pct, status)
  values (p_to, (select coalesce(max(position), -1) + 1 from chairs where shop_id = p_to), c.barber_name, c.profile_id,
          c.role, c.commission_pct, 'off')
  returning id into nid;
  insert into acc_staff
    select (jsonb_populate_record(null::acc_staff, to_jsonb(a) || jsonb_build_object('chair_id', nid, 'shop_id', p_to,
              'status', 'active', 'status_since', current_date, 'updated_at', now(),
              'code', case when exists (select 1 from acc_staff x where x.shop_id = p_to and x.code = a.code) then null else a.code end))).*
    from acc_staff a where a.chair_id = c.id;
  update acc_staff set status = 'left', status_since = current_date, updated_at = now() where chair_id = c.id;
  insert into branch_transfers (main_shop_id, kind, from_shop, to_shop, chair_from, chair_to, detail, note, created_by)
  values (m, 'staff', c.shop_id, p_to, c.id, nid, left(c.barber_name, 120), left(trim(coalesce(p_note, '')), 200), auth.uid());
  return nid;
end $$;

-- Moving stock ----------------------------------------------------------------------------------------
create or replace function branch_move_stock(p_item uuid, p_to uuid, p_qty int, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare m uuid; i shop_items; d shop_items; unit numeric; new_avg numeric; nt text := left(trim(coalesce(p_note, '')), 100);
begin
  select * into i from shop_items where id = p_item;
  if i.id is null then raise exception 'الصنف ده مش موجود.' using errcode = 'P0001'; end if;
  m := require_same_business(i.shop_id, p_to);
  if p_qty is null or p_qty <= 0 or p_qty > 100000 then raise exception 'الكمية مش مظبوطة.' using errcode = 'P0001'; end if;
  if exists (select 1 from shops where id = p_to and main_shop_id is not null and branch_status <> 'active') then
    raise exception 'الفرع ده واقف أو متأرشف.' using errcode = 'P0001';
  end if;
  perform 1 from shops where id in (i.shop_id, p_to) order by id for update;
  select * into i from shop_items where id = p_item for update;
  if not i.track_stock then raise exception 'الصنف ده مش متابع مخزونه.' using errcode = 'P0001'; end if;
  if i.stock < p_qty then raise exception 'المخزون مش كفاية (% بس).', i.stock using errcode = 'P0001', hint = 'stock_short'; end if;
  -- the same item in the other branch: by barcode, then by name and variant; else a copy with no stock
  select * into d from shop_items x where x.shop_id = p_to and x.kind = i.kind
    and ((i.barcode is not null and x.barcode = i.barcode)
         or (lower(x.name) = lower(i.name) and x.variant is not distinct from i.variant))
    order by (x.barcode is not distinct from i.barcode) desc, x.created_at limit 1 for update;
  if d.id is null then
    insert into shop_items
      select (jsonb_populate_record(null::shop_items, to_jsonb(i) || jsonb_build_object('id', gen_random_uuid(), 'shop_id', p_to,
                'stock', 0, 'created_at', now(), 'catalog_request', null))).*
    returning * into d;
  end if;
  unit := coalesce(i.avg_cost, i.cost);
  update shop_items set stock = stock - p_qty where id = i.id returning * into i;
  insert into stock_moves (shop_id, item_id, delta, reason, note, stock_after, created_by)
  values (i.shop_id, i.id, -p_qty, 'transfer_out', nt, i.stock, auth.uid());
  new_avg := case when unit is null then d.avg_cost
                  when d.stock <= 0 or coalesce(d.avg_cost, d.cost) is null then unit
                  else round((d.stock * coalesce(d.avg_cost, d.cost) + p_qty * unit) / (d.stock + p_qty), 4) end;
  update shop_items set stock = stock + p_qty, track_stock = true, avg_cost = new_avg,
    cost = case when new_avg is null then cost else least(round(new_avg), 100000)::int end
    where id = d.id returning * into d;
  insert into stock_moves (shop_id, item_id, delta, reason, note, stock_after, created_by)
  values (d.shop_id, d.id, p_qty, 'transfer_in', nt, d.stock, auth.uid());
  insert into branch_transfers (main_shop_id, kind, from_shop, to_shop, item_from, item_to, qty, detail, note, created_by)
  values (m, 'stock', i.shop_id, p_to, i.id, d.id, p_qty, left(i.name, 120), nt, auth.uid());
  return jsonb_build_object('from', item_json(i, true), 'to', item_json(d, true));
end $$;

-- Pause, archive, bring back -----------------------------------------------------------------------------
create or replace function branch_set_status(p_branch uuid, p_status text, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare b shops;
begin
  perform require_owner(p_branch);
  select * into b from shops where id = p_branch for update;
  if b.main_shop_id is null then raise exception 'المحل الرئيسي مبيتوقفش من هنا. ده للفروع بس.' using errcode = 'P0001'; end if;
  perform require_owner(b.main_shop_id);
  if p_status not in ('active', 'paused', 'archived') then raise exception 'الحالة مش مظبوطة.' using errcode = 'P0001'; end if;
  if p_status = b.branch_status then return; end if;
  if p_status <> 'active' and exists (select 1 from tickets t where t.shop_id = p_branch
       and t.status in ('requested', 'booked', 'queued', 'called', 'serving')) then
    raise exception 'الفرع عليه زباين أو حجوزات لسه. خلّصها أو الغيها الأول.' using errcode = 'P0001', hint = 'branch_busy';
  end if;
  if p_status = 'active' then perform require_feature(b.main_shop_id, 'branches'); end if;
  update shops set branch_status = p_status, is_open = case when p_status = 'active' then is_open else false end where id = p_branch;
  insert into branch_transfers (main_shop_id, kind, from_shop, detail, note, created_by)
  values (b.main_shop_id, 'status', p_branch, b.branch_status || ' → ' || p_status, left(trim(coalesce(p_note, '')), 200), auth.uid());
end $$;

/** The owner's log of moves, pauses and archives across the business, newest first. */
create or replace function branch_transfer_log(p_shop uuid, p_before timestamptz default null, p_limit int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m uuid;
begin
  perform require_owner(p_shop);
  m := business_main(p_shop);
  perform require_owner(m);
  return coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'from', f.name, 'to', d.name, 'qty', t.qty,
             'detail', t.detail, 'note', t.note, 'by', coalesce(p.full_name, ''), 'at', t.created_at) order by t.created_at desc)
    from (select * from branch_transfers where main_shop_id = m and (p_before is null or created_at < p_before)
          order by created_at desc limit least(greatest(coalesce(p_limit, 30), 1), 100)) t
    join shops f on f.id = t.from_shop left join shops d on d.id = t.to_shop left join profiles p on p.id = t.created_by), '[]'::jsonb);
end $$;

-- live version: 20261212000236_branches_billing.sql; adds each branch's pause / archive status, archived last
create or replace function shop_branches(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me shops; main_id uuid; s subscriptions; per int;
begin
  perform require_owner(p_shop);
  select * into me from shops where id = p_shop;
  main_id := coalesce(me.main_shop_id, me.id);
  s := effective_subscription(main_id, now());
  select pl.branch_usd * 50 * case when s.cycle = 'year' then 10 else 1 end into per
    from plans pl where pl.key = s.plan and 'branches' = any (pl.features);
  return jsonb_build_object(
    'is_branch', me.main_shop_id is not null,
    'main', (select jsonb_build_object('id', m.id, 'name', m.name) from shops m where m.id = main_id),
    'allowed', per is not null,
    'per_branch', per, 'cycle', s.cycle,
    'period_end', case when s.status = 'active' then s.period_end end,
    'branches', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name, 'area', b.area,
                   'is_verified', b.is_verified, 'state', sub_state(b.id), 'paid_until', b.branch_paid_until,
                   'status', b.branch_status) order by b.branch_status = 'archived', b.created_at)
                 from shops b where b.main_shop_id = main_id and b.deleted_at is null), '[]'::jsonb),
    'due', coalesce((select jsonb_agg(jsonb_build_object('id', l.branch_id, 'name', l.name, 'from', l.from_at, 'egp', l.egp))
                     from branch_fee_lines(main_id) l), '[]'::jsonb),
    'due_egp', (select coalesce(sum(l.egp), 0)::int from branch_fee_lines(main_id) l));
end $$;

-- live version: 20261212000236_branches_billing.sql; adds the branch status
create or replace function my_shops() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name, 'is_verified', s.is_verified,
                                               'is_open', s.is_open, 'owner', s.owner_id = auth.uid(), 'state', sub_state(s.id),
                                               'plan', su.plan, 'tier', pl.tier, 'mode', pl.mode, 'plan_name', pl.name,
                                               'limit', pl.monthly_tickets, 'auto_accept', (s.auto_accept and 'auto_accept' = any(pl.features)),
                                               'home_service', s.home_service, 'home_radius_km', s.home_radius_km,
                                               'used', coalesce((select tickets from shop_usage where shop_id = s.id and month = month_key(now())), 0),
                                               'main_shop_id', s.main_shop_id, 'branch_status', s.branch_status)
                            order by s.main_shop_id is not null, s.created_at), '[]'::jsonb)
  from shops s
  cross join lateral effective_subscription(s.id, now()) su
  left join plans pl on pl.key = su.plan
  where s.owner_id = auth.uid() or exists (select 1 from chairs c where c.shop_id = s.id and c.profile_id = auth.uid())
$$;

-- live version: 20261212000237_branch_management.sql; archived branches leave the central view
create or replace function branches_overview(p_shop uuid, p_day date default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me shops; main_id uuid; d date := coalesce(p_day, (now() at time zone 'Africa/Cairo')::date); rows jsonb;
begin
  perform require_owner(p_shop);
  select * into me from shops where id = p_shop;
  main_id := coalesce(me.main_shop_id, me.id);
  perform require_owner(main_id);
  select coalesce(jsonb_agg(x order by (x->>'is_main')::boolean desc, x->>'created_at'), '[]'::jsonb) into rows from (
    select jsonb_build_object('id', s.id, 'name', s.name, 'area', s.area, 'is_main', s.id = main_id, 'created_at', s.created_at,
             'state', sub_state(s.id), 'status', s.branch_status, 'is_open', s.is_open,
             'customers', (r->>'customers')::int, 'income', (r->>'income')::numeric, 'profit', (r->>'profit')::numeric,
             'waiting', (select count(*) from tickets t where t.shop_id = s.id and t.status in ('requested', 'queued', 'called', 'serving')),
             'staff', (select count(*) from chairs c where c.shop_id = s.id and c.profile_id is not null),
             'managers', coalesce((select jsonb_agg(jsonb_build_object('chair', c.id, 'name', c.barber_name) order by c.position)
                                   from chairs c where c.shop_id = s.id and c.role = 'manager' and c.profile_id is not null), '[]'::jsonb),
             'linked', coalesce((select jsonb_agg(jsonb_build_object('chair', c.id, 'name', c.barber_name, 'role', c.role) order by c.position)
                                 from chairs c where c.shop_id = s.id and c.profile_id is not null), '[]'::jsonb)) as x
    from shops s cross join lateral shop_report(s.id, d, d) r
    where (s.id = main_id or s.main_shop_id = main_id) and s.deleted_at is null and s.branch_status <> 'archived') y;
  return jsonb_build_object('day', d, 'shops', rows,
    'customers', (select coalesce(sum((e->>'customers')::int), 0) from jsonb_array_elements(rows) e),
    'income', (select coalesce(sum((e->>'income')::numeric), 0) from jsonb_array_elements(rows) e),
    'profit', (select coalesce(sum((e->>'profit')::numeric), 0) from jsonb_array_elements(rows) e));
end $$;

do $$
begin
  revoke all on function branch_transfers_locked(), business_main(uuid), require_same_business(uuid, uuid), branch_fee_lines(uuid),
    effective_subscription(uuid, timestamptz) from public, anon, authenticated;
  revoke all on function branch_move_worker(uuid, uuid, text), branch_move_stock(uuid, uuid, int, text), branch_set_status(uuid, text, text),
    branch_transfer_log(uuid, timestamptz, int), shop_branches(uuid), my_shops(), branches_overview(uuid, date) from public, anon;
  grant execute on function branch_move_worker(uuid, uuid, text), branch_move_stock(uuid, uuid, int, text), branch_set_status(uuid, text, text),
    branch_transfer_log(uuid, timestamptz, int), shop_branches(uuid), my_shops(), branches_overview(uuid, date) to authenticated;
end $$;
