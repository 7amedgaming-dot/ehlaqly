-- Subscription V2 (02b-2b-2b-2, part: remaining direct catalog reads). The
-- branch fee read branch_usd and the branches feature straight from today's
-- catalog. It now reads plan_for_shop (the main shop's paid version once V2 is
-- on). With the gate OFF plan_for_shop returns the catalog row (overrides only
-- change limits), so the result is unchanged. Grants are kept by replace.

-- live version: 20261212000238_branch_moves.sql
create or replace function branch_fee_lines(p_main uuid)
returns table (branch_id uuid, name text, paid_until timestamptz, from_at timestamptz, egp int)
language plpgsql stable security definer set search_path = public as $$
declare s subscriptions; full_ int; cycle_len numeric;
begin
  s := effective_subscription(p_main, now());
  if s.status is distinct from 'active' or s.period_end is null or s.period_end <= now() then return; end if;
  select pl.branch_usd * 50 * case when s.cycle = 'year' then 10 else 1 end into full_
    from plan_for_shop(p_main, s.plan) pl where 'branches' = any (pl.features);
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

-- live version: 20261212000238_branch_moves.sql
create or replace function shop_branches(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me shops; main_id uuid; s subscriptions; per int;
begin
  perform require_owner(p_shop);
  select * into me from shops where id = p_shop;
  main_id := coalesce(me.main_shop_id, me.id);
  s := effective_subscription(main_id, now());
  select pl.branch_usd * 50 * case when s.cycle = 'year' then 10 else 1 end into per
    from plan_for_shop(main_id, s.plan) pl where 'branches' = any (pl.features);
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
