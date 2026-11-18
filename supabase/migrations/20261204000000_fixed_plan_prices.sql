-- Quotes for new purchases and renewals use the fixed subscription rate.
create or replace function plan_quote(p_plan text, p_cycle text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pl plans; fixed_rate constant numeric := 50; full_ int; intro numeric;
begin
  select * into pl from plans where key = p_plan and active;
  if pl.key is null then raise exception 'الباقة دي مش موجودة.' using errcode = 'P0001'; end if;
  if p_cycle not in ('month', 'year') then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  full_ := case when p_cycle = 'year' then pl.usd * 10 else pl.usd end;
  intro := round(pl.usd * (100 - pl.discount_pct) / 100.0, 2);
  return jsonb_build_object('plan', pl.key, 'name', pl.name, 'cycle', p_cycle, 'usd', full_, 'usd_full', full_, 'discount_pct', 0,
    'intro_pct', case when p_cycle = 'month' then pl.discount_pct else 0 end,
    'intro_usd', case when p_cycle = 'month' then intro end,
    'egp_per_usd', fixed_rate, 'rate_date', now(),
    'egp', (full_ * fixed_rate)::int,
    'egp_full', (full_ * fixed_rate)::int,
    'intro_egp', case when p_cycle = 'month' then (ceil(intro * fixed_rate / 5) * 5)::int end,
    'period_end', add_period(now(), p_cycle));
end $$;

drop function if exists admin_set_fx(numeric);
