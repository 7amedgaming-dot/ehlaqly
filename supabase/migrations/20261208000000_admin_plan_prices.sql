-- Admin edits a plan's monthly price, monthly customer limit and first-paid-month discount from the dashboard
-- (no more SQL for a price change). Prices stay in USD in `plans.usd`; the admin types EGP and it is divided by
-- the fixed rate that plan_quote uses, so the EGP price must be a whole multiple of that rate (50).
-- Existing invoices keep the amount they were quoted; new quotes follow at once (screens cache up to 5 minutes).

/** Admin: every plan with the numbers the dashboard edits. */
create or replace function admin_plans() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('key', p.key, 'name', p.name, 'tier', p.tier, 'active', p.active,
            'egp_month', (plan_quote(p.key, 'month')->>'egp')::int, 'egp_per_usd', (plan_quote(p.key, 'month')->>'egp_per_usd')::numeric,
            'monthly_tickets', p.monthly_tickets, 'discount_pct', p.discount_pct) order by p.sort), '[]'::jsonb)
          from plans p where p.active);
end $$;

/** Admin: set a plan's monthly EGP price, monthly limit (null = no limit) and first-paid-month discount. */
create or replace function admin_set_plan(p_plan text, p_egp_month int, p_monthly_tickets int, p_discount_pct int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare pl plans; rate numeric;
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select * into pl from plans where key = p_plan and active for update;
  if pl.key is null then raise exception 'الباقة دي مش موجودة.' using errcode = 'P0001', hint = 'plan_not_found'; end if;
  rate := (plan_quote(p_plan, 'month')->>'egp_per_usd')::numeric;
  if p_egp_month is null or p_egp_month < rate or p_egp_month > 100000 or p_egp_month % rate <> 0 then
    raise exception 'السعر لازم يكون من % لـ 100٬000 جنيه، ومضاعفات %.', rate::int, rate::int using errcode = 'P0001', hint = 'bad_price';
  end if;
  if p_monthly_tickets is not null and p_monthly_tickets not between 1 and 1000000 then
    raise exception 'عدد العملاء في الشهر لازم يكون رقم موجب، أو فاضي يعني من غير حد.' using errcode = 'P0001', hint = 'bad_limit';
  end if;
  if p_discount_pct is null or p_discount_pct not between 0 and 90 then
    raise exception 'خصم أول شهر مدفوع من 0 لـ 90%%.' using errcode = 'P0001', hint = 'bad_discount';
  end if;
  update plans set usd = (p_egp_month / rate)::int, monthly_tickets = p_monthly_tickets, discount_pct = p_discount_pct
  where key = p_plan;
  return (select x from jsonb_array_elements(admin_plans()) x where x->>'key' = p_plan);
end $$;

do $$
declare f text;
begin
  foreach f in array array['admin_plans()', 'admin_set_plan(text,integer,integer,integer)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
