-- phase 12 part 8: branch data, central management and branch managers (R20.2)
--
-- Each branch keeps its own data already: it is its own shop (bookings, queue, receipts, stock, staff, accounts),
--   and every desk function checks the caller's role in that shop. A branch manager is a linked worker with the
--   «manager» role in that branch: they run that branch only and never see the main shop or the other branches.
-- Central management, owner only: branches_overview gives the main shop and every branch for one day (state,
--   open or closed, customers, income, profit, who is waiting, staff, managers), and branch_manager_set makes a
--   linked worker of any branch its manager (or a barber again) from there. Consolidated accounts stay in
--   acc_consolidated, which already covers all the owner's shops.

/** The owner's view of the main shop and its branches for one day (Cairo), main shop first. */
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
             'state', sub_state(s.id), 'is_open', s.is_open,
             'customers', (r->>'customers')::int, 'income', (r->>'income')::numeric, 'profit', (r->>'profit')::numeric,
             'waiting', (select count(*) from tickets t where t.shop_id = s.id and t.status in ('requested', 'queued', 'called', 'serving')),
             'staff', (select count(*) from chairs c where c.shop_id = s.id and c.profile_id is not null),
             'managers', coalesce((select jsonb_agg(jsonb_build_object('chair', c.id, 'name', c.barber_name) order by c.position)
                                   from chairs c where c.shop_id = s.id and c.role = 'manager' and c.profile_id is not null), '[]'::jsonb),
             'linked', coalesce((select jsonb_agg(jsonb_build_object('chair', c.id, 'name', c.barber_name, 'role', c.role) order by c.position)
                                 from chairs c where c.shop_id = s.id and c.profile_id is not null), '[]'::jsonb)) as x
    from shops s cross join lateral shop_report(s.id, d, d) r
    where (s.id = main_id or s.main_shop_id = main_id) and s.deleted_at is null) y;
  return jsonb_build_object('day', d, 'shops', rows,
    'customers', (select coalesce(sum((e->>'customers')::int), 0) from jsonb_array_elements(rows) e),
    'income', (select coalesce(sum((e->>'income')::numeric), 0) from jsonb_array_elements(rows) e),
    'profit', (select coalesce(sum((e->>'profit')::numeric), 0) from jsonb_array_elements(rows) e));
end $$;

/** Owner: a linked worker of the main shop or a branch becomes its manager, or a barber again. */
create or replace function branch_manager_set(p_chair uuid, p_manager boolean) returns void
language plpgsql security definer set search_path = public as $$
declare c chairs;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الحلاق ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(c.shop_id);
  if c.profile_id is null then raise exception 'المدير لازم يكون عامل داخل بحسابه في الفرع.' using errcode = 'P0001'; end if;
  update chairs set role = case when p_manager then 'manager' else 'barber' end where id = p_chair;
end $$;

do $$
begin
  revoke all on function branches_overview(uuid, date), branch_manager_set(uuid, boolean) from public, anon;
  grant execute on function branches_overview(uuid, date), branch_manager_set(uuid, boolean) to authenticated;
end $$;
