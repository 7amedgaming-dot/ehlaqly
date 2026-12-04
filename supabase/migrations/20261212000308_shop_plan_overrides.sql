-- R25.3 part 2: the platform team changes one shop's plan and gives one shop its own staff, chair and monthly
-- ticket limits, each with a reason, both logged. Overrides apply wherever a shop's plan limits are read
-- (shop_plan, ticket_limit, the scheduled-plan staff checks), so the plan row in `plans` stays the default.

create table shop_plan_overrides (
  shop_id uuid primary key references shops (id) on delete cascade,
  max_staff int check (max_staff is null or max_staff between 0 and 10000),
  max_chairs int check (max_chairs is null or max_chairs between 1 and 10000),
  monthly_tickets int check (monthly_tickets is null or monthly_tickets between 1 and 10000000),
  reason text not null check (length(reason) between 3 and 180),
  set_by uuid not null,
  updated_at timestamptz not null default now(),
  check (coalesce(max_staff, max_chairs, monthly_tickets) is not null)
);
alter table shop_plan_overrides enable row level security;
revoke all on shop_plan_overrides from public, anon, authenticated;
create trigger platform_audit after insert or update or delete on shop_plan_overrides
for each row execute function platform_audit_row('always', 'shop_id');

-- Locked history of every plan or limit change made by the team (never edited or deleted from the app).
create table shop_plan_admin_changes (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  actor uuid not null,
  kind text not null check (kind in ('plan', 'limits')),
  from_plan text,
  to_plan text,
  max_staff int,
  max_chairs int,
  monthly_tickets int,
  reason text not null check (length(reason) between 3 and 180),
  created_at timestamptz not null default now()
);
create index shop_plan_admin_changes_shop on shop_plan_admin_changes (shop_id, created_at desc);
alter table shop_plan_admin_changes enable row level security;
revoke all on shop_plan_admin_changes from public, anon, authenticated;
create trigger platform_audit after insert on shop_plan_admin_changes
for each row execute function platform_audit_row('always', 'id');

-- A plan as it applies to one shop: the plan row with that shop's overrides on top.
create function plan_for_shop(p_shop uuid, p_plan text) returns plans
language plpgsql stable security definer set search_path = public as $$
declare p plans; o shop_plan_overrides;
begin
  select * into p from plans where key = p_plan;
  if not found then return null; end if;
  select * into o from shop_plan_overrides where shop_id = p_shop;
  if found then
    p.max_staff := coalesce(o.max_staff, p.max_staff);
    p.max_chairs := coalesce(o.max_chairs, p.max_chairs);
    p.monthly_tickets := coalesce(o.monthly_tickets, p.monthly_tickets);
  end if;
  return p;
end $$;

create or replace function shop_plan(p_shop uuid) returns plans
language sql stable security definer set search_path = public as $$
  select coalesce((select plan_for_shop(p_shop, s.plan) from effective_subscription(p_shop, now()) s
                   where exists (select 1 from plans p where p.key = s.plan)),
                  plan_for_shop(p_shop, 'start'))
$$;

create or replace function ticket_limit(p_shop uuid, p_now timestamptz default now()) returns int
language sql stable security definer set search_path = public as $$
  select case when sub_state(p_shop, p_now) in ('none', 'ended') then 0
              else (select (plan_for_shop(p_shop, s.plan)).monthly_tickets from effective_subscription(p_shop, p_now) s) end
$$;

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
      target_limit := (plan_for_shop(p_shop, i.plan)).max_staff;
      if target_limit is not null and plan_worker_count(p_shop) > target_limit then return s; end if;
      s.plan := i.plan;
      s.cycle := i.cycle;
      s.period_end := i.period_end;
      s.next_plan_invoice := null;
    end if;
  end if;
  return s;
end $$;

create or replace function check_scheduled_staff() returns trigger
language plpgsql security definer set search_path = public as $$
declare target_limit int;
begin
  select (plan_for_shop(s.shop_id, i.plan)).max_staff into target_limit from subscriptions s
    join invoices i on i.id = s.next_plan_invoice
    where s.shop_id = new.shop_id and s.status = 'active';
  if target_limit is not null and plan_worker_count(new.shop_id) > target_limit then
    raise exception 'عدد العمال أكتر من حد الباقة اللي دفعت لها مقدّمًا.' using errcode = 'P0001', hint = 'plan_limit';
  end if;
  return new;
end $$;

create or replace function require_downgrade_staff_limit(p_shop uuid, p_plan text) returns void
language plpgsql security definer set search_path = public as $$
declare staff_limit int; workers int;
begin
  select (plan_for_shop(p_shop, target.key)).max_staff into staff_limit
  from subscriptions s
  join plans current_plan on current_plan.key = s.plan
  join plans target on target.key = p_plan
  where s.shop_id = p_shop and s.status <> 'trial' and s.period_end is not null
    and target.sort < current_plan.sort;
  if staff_limit is null then return; end if;

  select count(*) into workers
  from chairs c
  left join acc_staff a on a.chair_id = c.id
  where c.shop_id = p_shop
    and (a.status in ('active', 'leave') or (a.chair_id is null and c.profile_id is not null));

  if workers > staff_limit then
    raise exception 'عدد العمال الحالي (%) أكتر من حد الباقة الجديدة (%). قلّل العدد قبل تخفيض الباقة.', workers, staff_limit
      using errcode = 'P0001', hint = 'plan_limit';
  end if;
end $$;

create or replace function my_shops() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name, 'is_verified', s.is_verified,
                                               'is_open', s.is_open, 'owner', s.owner_id = auth.uid(), 'state', sub_state(s.id),
                                               'plan', su.plan, 'tier', pl.tier, 'mode', pl.mode, 'plan_name', pl.name,
                                               'limit', coalesce(o.monthly_tickets, pl.monthly_tickets), 'auto_accept', (s.auto_accept and 'auto_accept' = any(pl.features)),
                                               'home_service', s.home_service, 'home_radius_km', s.home_radius_km,
                                               'used', coalesce((select tickets from shop_usage where shop_id = s.id and month = month_key(now())), 0),
                                               'main_shop_id', s.main_shop_id, 'branch_status', s.branch_status)
                            order by s.main_shop_id is not null, s.created_at), '[]'::jsonb)
  from shops s
  cross join lateral effective_subscription(s.id, now()) su
  left join plans pl on pl.key = su.plan
  left join shop_plan_overrides o on o.shop_id = s.id
  where s.owner_id = auth.uid() or exists (select 1 from chairs c where c.shop_id = s.id and c.profile_id = auth.uid())
$$;

create or replace function admin_shops(p_q text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := '%' || trim(coalesce(p_q, '')) || '%';
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x order by (x->>'deleted_at') is not null, (x->>'created_at') desc) from (
    select jsonb_build_object('id', s.id, 'name', s.name, 'slug', s.slug, 'area', s.area, 'is_verified', s.is_verified,
             'everywhere', s.everywhere, 'badge', s.badge,
             'admin_hidden', s.admin_hidden, 'admin_suspended', s.admin_suspended, 'is_open', s.is_open, 'state', sub_state(s.id),
             'featured_until', case when s.featured_until > now() then s.featured_until end,
             'featured_start_day', (s.featured_from at time zone 'Africa/Cairo')::date,
             'featured_end_day', case when s.featured_until > now() then ((s.featured_until - interval '1 microsecond') at time zone 'Africa/Cairo')::date end,
             'featured_order', s.featured_order,
             'plan', pl.name, 'plan_key', su.plan, 'main_shop_id', s.main_shop_id,
             'plan_limits', jsonb_build_object('max_staff', pl.max_staff, 'max_chairs', pl.max_chairs, 'monthly_tickets', pl.monthly_tickets),
             'overrides', case when o.shop_id is null then null else jsonb_build_object('max_staff', o.max_staff, 'max_chairs', o.max_chairs,
               'monthly_tickets', o.monthly_tickets, 'reason', o.reason, 'updated_at', o.updated_at) end,
             'owner', p.full_name, 'phone', p.phone, 'created_at', s.created_at, 'deleted_at', s.deleted_at,
             'rating_avg', s.rating_avg, 'rating_count', s.rating_count,
             'bookings_30d', (select count(*) from tickets t where t.shop_id = s.id and t.source = 'app' and t.created_at > now() - interval '30 days'),
             'used', coalesce(u.tickets, 0), 'limit', coalesce(o.monthly_tickets, pl.monthly_tickets),
             'usage_pct', case when coalesce(o.monthly_tickets, pl.monthly_tickets) is null then null
                               else round(coalesce(u.tickets, 0) * 100.0 / coalesce(o.monthly_tickets, pl.monthly_tickets))::int end) as x
    from shops s left join profiles p on p.id = s.owner_id
         left join subscriptions su on su.shop_id = s.id left join plans pl on pl.key = su.plan
         left join shop_plan_overrides o on o.shop_id = s.id
         left join shop_usage u on u.shop_id = s.id and u.month = month_key(now())
    where s.name ilike q or s.area ilike q or coalesce(p.phone, '') ilike q or coalesce(p.full_name, '') ilike q
    order by s.deleted_at is not null, s.created_at desc limit 200) y), '[]'::jsonb);
end $$;

-- Change one shop's plan for the running period. No invoice is made; the next renewal is quoted on the new plan.
create function admin_shop_set_plan(p_shop uuid, p_plan text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare sh shops; su subscriptions; why text := nullif(btrim(p_reason), ''); staff_limit int; workers int;
begin
  if not platform_can('plans.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if coalesce(length(why), 0) not between 3 and 180 then
    raise exception 'اكتب سبب الإجراء من ٣ لـ١٨٠ حرف.' using errcode = 'P0001';
  end if;
  select * into sh from shops where id = p_shop and deleted_at is null;
  if not found then raise exception 'المحل مش موجود.' using errcode = 'P0001'; end if;
  if sh.main_shop_id is not null then
    raise exception 'الفرع بيمشي على باقة المحل الرئيسي. غيّر باقة المحل الرئيسي.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from plans where key = p_plan and active) then
    raise exception 'الباقة دي مش موجودة.' using errcode = 'P0001';
  end if;
  select * into su from subscriptions where shop_id = p_shop for update;
  if not found then raise exception 'المحل لسه ماعندوش اشتراك.' using errcode = 'P0001'; end if;
  if su.plan = p_plan then return; end if;
  if su.next_plan_invoice is not null then
    raise exception 'فيه تغيير باقة مدفوع مستني الفترة الجاية. استنى لما يبدأ أو رجّع الفلوس الأول.' using errcode = 'P0001';
  end if;
  staff_limit := (plan_for_shop(p_shop, p_plan)).max_staff;
  workers := plan_worker_count(p_shop);
  if staff_limit is not null and workers > staff_limit then
    raise exception 'عدد العمال الحالي (%) أكتر من حد الباقة الجديدة (%).', workers, staff_limit
      using errcode = 'P0001', hint = 'plan_limit';
  end if;
  update subscriptions set plan = p_plan, updated_at = now() where shop_id = p_shop;
  insert into shop_plan_admin_changes (shop_id, actor, kind, from_plan, to_plan, reason)
  values (p_shop, auth.uid(), 'plan', su.plan, p_plan, why);
end $$;

-- Give one shop its own limits; every limit left empty follows the plan. All empty removes the override.
create function admin_shop_set_limits(p_shop uuid, p_max_staff int, p_max_chairs int, p_monthly_tickets int, p_reason text)
returns void
language plpgsql security definer set search_path = public as $$
declare why text := nullif(btrim(p_reason), ''); cur shop_plan_overrides;
begin
  if not platform_can('plans.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if coalesce(length(why), 0) not between 3 and 180 then
    raise exception 'اكتب سبب الإجراء من ٣ لـ١٨٠ حرف.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from shops where id = p_shop and deleted_at is null) then
    raise exception 'المحل مش موجود.' using errcode = 'P0001';
  end if;
  if p_max_staff is not null and p_max_staff not between 0 and 10000 then raise exception 'عدد العمال مش مظبوط.' using errcode = 'P0001'; end if;
  if p_max_chairs is not null and p_max_chairs not between 1 and 10000 then raise exception 'عدد الكراسي مش مظبوط.' using errcode = 'P0001'; end if;
  if p_monthly_tickets is not null and p_monthly_tickets not between 1 and 10000000 then
    raise exception 'عدد العملاء في الشهر مش مظبوط.' using errcode = 'P0001';
  end if;
  select * into cur from shop_plan_overrides where shop_id = p_shop for update;
  if found and cur.max_staff is not distinct from p_max_staff and cur.max_chairs is not distinct from p_max_chairs
     and cur.monthly_tickets is not distinct from p_monthly_tickets then return; end if;
  if not found and coalesce(p_max_staff, p_max_chairs, p_monthly_tickets) is null then return; end if;

  if coalesce(p_max_staff, p_max_chairs, p_monthly_tickets) is null then
    delete from shop_plan_overrides where shop_id = p_shop;
  else
    insert into shop_plan_overrides (shop_id, max_staff, max_chairs, monthly_tickets, reason, set_by, updated_at)
    values (p_shop, p_max_staff, p_max_chairs, p_monthly_tickets, why, auth.uid(), now())
    on conflict (shop_id) do update set max_staff = excluded.max_staff, max_chairs = excluded.max_chairs,
      monthly_tickets = excluded.monthly_tickets, reason = excluded.reason, set_by = excluded.set_by, updated_at = now();
  end if;
  insert into shop_plan_admin_changes (shop_id, actor, kind, max_staff, max_chairs, monthly_tickets, reason)
  values (p_shop, auth.uid(), 'limits', p_max_staff, p_max_chairs, p_monthly_tickets, why);
end $$;

-- The last changes for one shop, for the admin card.
create function admin_shop_plan_changes(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('plans.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('kind', c.kind, 'from_plan', c.from_plan, 'to_plan', c.to_plan,
      'max_staff', c.max_staff, 'max_chairs', c.max_chairs, 'monthly_tickets', c.monthly_tickets, 'reason', c.reason,
      'by', coalesce(p.full_name, '—'), 'at', c.created_at) order by c.created_at desc)
    from (select * from shop_plan_admin_changes where shop_id = p_shop order by created_at desc limit 20) c
    left join profiles p on p.id = c.actor), '[]'::jsonb);
end $$;

do $$ begin
  revoke all on function plan_for_shop(uuid, text) from public, anon, authenticated;
  revoke all on function admin_shop_set_plan(uuid, text, text), admin_shop_set_limits(uuid, int, int, int, text),
    admin_shop_plan_changes(uuid) from public, anon;
  grant execute on function admin_shop_set_plan(uuid, text, text), admin_shop_set_limits(uuid, int, int, int, text),
    admin_shop_plan_changes(uuid) to authenticated;
end $$;
