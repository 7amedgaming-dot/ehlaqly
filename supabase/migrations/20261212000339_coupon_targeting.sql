-- Admin 2.0 §12 (owner, 2026-12-09): who a coupon is for and from when.
-- A coupon can now start on a later day, be kept to a list of shops, or to shops that never paid a plan
-- («للمشتركين الجداد»). coupon_for enforces all three wherever a code is checked or used (coupon_check,
-- plan_order, the Paymob checkout). Nothing turns on by itself: a coupon only works when a barber types it.
-- Stepped multi-month offers («شهرين ببلاش والتالت بنص التمن») need invoice changes and come in a later step.

alter table coupons add column if not exists starts_at timestamptz;
alter table coupons add column if not exists shops uuid[];
alter table coupons add column if not exists new_only boolean not null default false;
alter table coupons drop constraint if exists coupons_shops_size;
alter table coupons add constraint coupons_shops_size check (shops is null or cardinality(shops) between 1 and 200);

-- live version: 20261212000263_coupon_campaigns.sql; adds the start day, the shop list and new subscribers only.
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
  if c.starts_at is not null and c.starts_at > now() then
    raise exception 'الكوبون ده لسه ما بدأش.' using errcode = 'P0001', hint = 'coupon_invalid';
  end if;
  if c.shops is not null and not (p_shop = any (c.shops)) then
    raise exception 'الكوبون ده مش لمحلك.' using errcode = 'P0001', hint = 'coupon_invalid';
  end if;
  if c.new_only and exists (select 1 from invoices i where i.shop_id = p_shop and i.status = 'paid' and i.egp > 0) then
    raise exception 'الكوبون ده للمشتركين الجداد بس.' using errcode = 'P0001', hint = 'coupon_invalid';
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

-- live version: 20261212000263_coupon_campaigns.sql; lists the new fields.
create or replace function admin_coupons() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('coupons') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'kind', c.kind, 'pct', c.pct, 'amount', c.amount_egp,
           'months', c.free_months, 'plans', to_jsonb(c.plans), 'cycles', to_jsonb(c.cycles), 'active', c.active,
           'expires_at', c.expires_at, 'starts_at', c.starts_at, 'new_only', c.new_only,
           'shops', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name)), '[]'::jsonb) from shops s where s.id = any (c.shops)),
           'note', c.note, 'legacy_max_uses', c.legacy_max_uses,
           'uses', (select count(*) from invoices i where i.coupon = c.code and i.status in ('pending', 'paid')),
           'used_by', (select s.name from invoices i join shops s on s.id = i.shop_id
                       where i.coupon = c.code and i.status in ('pending', 'paid') order by i.created_at limit 1))
         order by c.created_at desc) from coupons c where c.campaign_id is null), '[]'::jsonb);
end $$;

-- live version: 20261212000221_platform_roles_mfa_audit.sql; takes the new fields. Old callers keep working (defaults).
drop function if exists admin_coupon_save(text, text, int, timestamptz, text[], text[], text, boolean);
create or replace function admin_coupon_save(p_code text, p_kind text, p_value int, p_expires_at timestamptz,
                                             p_plans text[] default null, p_cycles text[] default null,
                                             p_note text default '', p_active boolean default true,
                                             p_starts_at timestamptz default null, p_shops uuid[] default null,
                                             p_new_only boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k text := coupon_norm(p_code); pl text[] := nullif(p_plans, '{}'); cy text[] := nullif(p_cycles, '{}');
        sh uuid[] := nullif(array(select distinct x from unnest(coalesce(p_shops, '{}')) x), '{}');
begin
  if not platform_can('coupons') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if k !~ '^[A-Z0-9_-]{3,20}$' then raise exception 'الكود من ٣ لـ ٢٠ حرف إنجليزي أو رقم.' using errcode = 'P0001'; end if;
  if p_kind not in ('pct', 'amount', 'period') then raise exception 'نوع الكوبون مش مظبوط.' using errcode = 'P0001'; end if;
  if p_kind = 'pct' and (p_value is null or p_value not between 1 and 100) then
    raise exception 'الخصم من ١ لـ ١٠٠٪.' using errcode = 'P0001';
  elsif p_kind = 'amount' and (p_value is null or p_value not between 1 and 1000000) then
    raise exception 'اكتب مبلغ الخصم بالجنيه.' using errcode = 'P0001';
  elsif p_kind = 'period' and (p_value is null or p_value not between 1 and 12) then
    raise exception 'المدة الببلاش من شهر لـ ١٢ شهر.' using errcode = 'P0001';
  end if;
  if p_expires_at is null then raise exception 'لازم تحدد آخر يوم للكوبون.' using errcode = 'P0001'; end if;
  if p_expires_at <= now() then raise exception 'آخر يوم لازم يكون بعد النهارده.' using errcode = 'P0001'; end if;
  if pl is not null and exists (select 1 from unnest(pl) x where not exists (select 1 from plans where key = x)) then
    raise exception 'في باقة مش موجودة.' using errcode = 'P0001';
  end if;
  if p_starts_at is not null and p_starts_at >= p_expires_at then
    raise exception 'يوم البداية لازم يكون قبل آخر يوم.' using errcode = 'P0001';
  end if;
  if sh is not null and (cardinality(sh) > 200
       or exists (select 1 from unnest(sh) x where not exists (select 1 from shops where id = x and deleted_at is null))) then
    raise exception 'في محل مش موجود في القايمة (200 محل بالكتير).' using errcode = 'P0001';
  end if;
  if cy is not null and not (cy <@ array['month', 'year']) then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  if p_kind = 'period' then cy := array['month']; end if;   -- a free period starts like a monthly plan
  if exists (select 1 from invoices where coupon = k and status in ('pending', 'paid')) then
    raise exception 'الكوبون ده اتستخدم. تقدر توقفه بس.' using errcode = 'P0001';
  end if;
  insert into coupons (code, kind, pct, amount_egp, free_months, plans, cycles, active, max_uses, expires_at, note, starts_at, shops, new_only)
  values (k, p_kind, case when p_kind = 'pct' then p_value end, case when p_kind = 'amount' then p_value end,
          case when p_kind = 'period' then p_value end, pl, cy, coalesce(p_active, true), 1, p_expires_at,
          left(trim(coalesce(p_note, '')), 80), p_starts_at, sh, coalesce(p_new_only, false))
  on conflict (code) do update set kind = excluded.kind, pct = excluded.pct, amount_egp = excluded.amount_egp,
    free_months = excluded.free_months, plans = excluded.plans, cycles = excluded.cycles, active = excluded.active,
    expires_at = excluded.expires_at, note = excluded.note, starts_at = excluded.starts_at, shops = excluded.shops,
    new_only = excluded.new_only;
  return (select x from jsonb_array_elements(admin_coupons()) x where x->>'code' = k);
end $$;

do $$ begin
  revoke all on function coupon_for(text, uuid, text, text, boolean) from public, anon, authenticated;
  revoke all on function admin_coupon_save(text, text, int, timestamptz, text[], text[], text, boolean, timestamptz, uuid[], boolean) from public, anon;
  grant execute on function admin_coupon_save(text, text, int, timestamptz, text[], text[], text, boolean, timestamptz, uuid[], boolean) to authenticated;
end $$;
