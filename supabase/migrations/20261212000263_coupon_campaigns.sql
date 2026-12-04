-- R21.9: fixed-value, one-use codes backed by a campaign's EGP allocation.
create table coupon_campaigns (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 2 and 80),
  budget_egp int not null check (budget_egp > 0),
  discount_egp int not null check (discount_egp between 1 and 1000000 and discount_egp <= budget_egp),
  expires_at timestamptz not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
alter table coupon_campaigns enable row level security;
revoke all on coupon_campaigns from public, anon, authenticated;
create trigger platform_audit after insert or update on coupon_campaigns for each row
execute function platform_audit_row('always', 'id');

alter table coupons add column campaign_id uuid references coupon_campaigns(id);
alter table coupons add column campaign_batch uuid;
alter table coupons add constraint coupons_campaign_batch_match check ((campaign_id is null) = (campaign_batch is null));
create index coupons_campaign_code on coupons(campaign_id, code) where campaign_id is not null;

create function campaign_coupon_amount_guard() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.campaign_id is not null and (
      new.campaign_id is distinct from old.campaign_id or new.kind is distinct from old.kind
      or new.campaign_batch is distinct from old.campaign_batch
      or new.amount_egp is distinct from old.amount_egp or new.max_uses is distinct from old.max_uses
      or new.expires_at is distinct from old.expires_at or new.code is distinct from old.code
    ) then
    raise exception 'عدّل حالة الكوبون من الحملة. قيمة الكوبون ومدته ثابتين.' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger campaign_coupon_amount_guard before update on coupons for each row
execute function campaign_coupon_amount_guard();

create function admin_campaign_create(p_name text, p_budget int, p_discount int, p_until date) returns uuid
language plpgsql security definer set search_path = public as $$
declare v_name text := btrim(coalesce(p_name, '')); until_at timestamptz; new_id uuid;
begin
  if not platform_can('coupons') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if length(v_name) not between 2 and 80 or p_budget is null or p_discount is null or p_discount not between 1 and 1000000
     or p_budget < p_discount then raise exception 'اكتب اسم ومبلغ خصم داخل ميزانية الحملة.' using errcode = 'P0001'; end if;
  until_at := (p_until + 1)::timestamp at time zone 'Africa/Cairo';
  if until_at is null or until_at <= now() then raise exception 'اختار يوم انتهاء للحملة.' using errcode = 'P0001'; end if;
  insert into coupon_campaigns(name, budget_egp, discount_egp, expires_at)
  values (v_name, p_budget, p_discount, until_at) returning id into new_id;
  return new_id;
end $$;

create function admin_campaign_issue(p_campaign uuid, p_quantity int, p_batch uuid) returns text[]
language plpgsql security definer set search_path = public as $$
declare c coupon_campaigns; allocated bigint; previous text[];
begin
  if not platform_can('coupons') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select * into c from coupon_campaigns where id = p_campaign for update;
  if p_batch is null or p_quantity is null or p_quantity not between 1 and 500 then
    raise exception 'اختار من ١ لـ ٥٠٠ كوبون في الدفعة.' using errcode = 'P0001';
  end if;
  select array_agg(code order by code) into previous from coupons where campaign_id = p_campaign and campaign_batch = p_batch;
  if previous is not null then
    if cardinality(previous) <> p_quantity then raise exception 'عدد الأكواد في الدفعة اتغيّر.' using errcode = 'P0001'; end if;
    return previous;
  end if;
  if c.id is null or not c.active or c.expires_at <= now() then
    raise exception 'الحملة دي متوقفة أو خلصت.' using errcode = 'P0001';
  end if;
  select count(*) * c.discount_egp into allocated from coupons where campaign_id = c.id;
  if allocated + p_quantity::bigint * c.discount_egp > c.budget_egp then
    raise exception 'عدد الكوبونات هيعدّي ميزانية الحملة.' using errcode = 'P0001';
  end if;
  with batch as (
    insert into coupons(code, kind, amount_egp, active, max_uses, expires_at, note, campaign_id, campaign_batch)
    select 'C-' || upper(left(replace(gen_random_uuid()::text, '-', ''), 16)), 'amount', c.discount_egp, true, 1, c.expires_at, c.name, c.id, p_batch
    from generate_series(1, p_quantity) returning code
  ) select array_agg(code order by code) into previous from batch;
  return previous;
end $$;

create function admin_campaign_set_active(p_campaign uuid, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('coupons') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  update coupon_campaigns set active = coalesce(p_active, false)
  where id = p_campaign and (not coalesce(p_active, false) or expires_at > now());
  if not found then raise exception 'الحملة دي مش موجودة أو خلصت.' using errcode = 'P0001'; end if;
end $$;

create function admin_campaigns() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('coupons') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return (select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc, x.id), '[]'::jsonb)
    from (
      select c.*, counts.issued, counts.pending, counts.paid,
        counts.issued * c.discount_egp as allocated_egp,
        counts.paid * c.discount_egp as redeemed_face_egp
      from (select * from coupon_campaigns order by created_at desc, id limit 50) c
      cross join lateral (
        select count(*) as issued, count(*) filter (where i.status='pending') as pending, count(*) filter (where i.status='paid') as paid
        from coupons co
        left join lateral (select status from invoices where coupon = co.code and status in ('pending','paid') limit 1) i on true
        where co.campaign_id = c.id
      ) counts
    ) x);
end $$;

create function admin_campaign_codes(p_campaign uuid, p_after text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('coupons') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return (with page as (
    select code from coupons where campaign_id = p_campaign and (p_after is null or code > p_after)
    order by code limit 101
  )
  select jsonb_build_object(
    'items', (select coalesce(jsonb_agg(code order by code), '[]'::jsonb) from (select code from page order by code limit 100) q),
    'hasMore', (select count(*) > 100 from page)
  ));
end $$;

revoke all on function admin_campaign_create(text,int,int,date), admin_campaign_issue(uuid,int,uuid),
  admin_campaign_set_active(uuid,boolean), admin_campaigns(), admin_campaign_codes(uuid,text) from public, anon;
grant execute on function admin_campaign_create(text,int,int,date), admin_campaign_issue(uuid,int,uuid),
  admin_campaign_set_active(uuid,boolean), admin_campaigns(), admin_campaign_codes(uuid,text) to authenticated;

create or replace function coupon_for(p_code text, p_shop uuid, p_plan text default null, p_cycle text default null,
                                      p_lock boolean default false) returns coupons
language plpgsql volatile security definer set search_path = public as $$
declare c coupons; by_shop uuid; campaign_active boolean;
begin
  if p_lock then
    select * into c from coupons where code = coupon_norm(p_code) for update;
  else
    select * into c from coupons where code = coupon_norm(p_code);
  end if;
  if c.code is null or not c.active or c.expires_at < now() then
    raise exception 'الكوبون ده مش صحيح أو خلص.' using errcode = 'P0001', hint = 'coupon_invalid';
  end if;
  if c.campaign_id is not null then
    if p_lock then
      select active into campaign_active from coupon_campaigns where id = c.campaign_id for share;
    else
      select active into campaign_active from coupon_campaigns where id = c.campaign_id;
    end if;
    if not coalesce(campaign_active, false) then
      raise exception 'الكوبون ده مش صحيح أو خلص.' using errcode = 'P0001', hint = 'coupon_invalid';
    end if;
  end if;
  select shop_id into by_shop from invoices where coupon = c.code and status in ('pending', 'paid')
    order by (shop_id = p_shop) desc limit 1;
  if by_shop = p_shop then
    raise exception 'محلك استخدم الكوبون ده قبل كده.' using errcode = 'P0001', hint = 'coupon_invalid';
  elsif by_shop is not null then
    raise exception 'الكوبون ده اتستخدم قبل كده.' using errcode = 'P0001', hint = 'coupon_invalid';
  end if;
  if p_plan is not null and c.plans is not null and not (p_plan = any (c.plans)) then
    raise exception 'الكوبون ده مش للباقة دي.' using errcode = 'P0001', hint = 'coupon_invalid';
  end if;
  if p_cycle is not null and c.cycles is not null and not (p_cycle = any (c.cycles)) then
    raise exception '%', case when c.cycles = array['month'] then 'الكوبون ده للاشتراك الشهري بس.' else 'الكوبون ده للاشتراك السنوي بس.' end
      using errcode = 'P0001', hint = 'coupon_invalid';
  end if;
  return c;
end $$;

create or replace function admin_coupons() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('coupons') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'kind', c.kind, 'pct', c.pct, 'amount', c.amount_egp,
           'months', c.free_months, 'plans', to_jsonb(c.plans), 'cycles', to_jsonb(c.cycles), 'active', c.active,
           'expires_at', c.expires_at, 'note', c.note, 'legacy_max_uses', c.legacy_max_uses,
           'uses', (select count(*) from invoices i where i.coupon = c.code and i.status in ('pending', 'paid')),
           'used_by', (select s.name from invoices i join shops s on s.id = i.shop_id
                       where i.coupon = c.code and i.status in ('pending', 'paid') order by i.created_at limit 1))
         order by c.created_at desc) from coupons c where c.campaign_id is null), '[]'::jsonb);
end $$;
