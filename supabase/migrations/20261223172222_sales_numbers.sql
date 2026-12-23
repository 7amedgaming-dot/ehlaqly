-- Booking Rules V4 item 7.3: numbers per salesperson. Read only; nothing is stored and nobody is paid from it.
-- Registered, live, working and paid are four separate counts, so a sign-up is never read as a sale.
-- A shop is credited to one person only, so the rows add up to the total: whoever follows it in the CRM now, else
-- whoever had its lead before it registered, else whoever saved it for its owner (shop_drafts). Else to nobody.
-- Test shops and branches (not a new customer) are left out.

/**
 * One row per person plus the total (total = true), and one row without a name for what nobody holds.
 * Leads: added in the last p_days days, and what happened to them since. Shops: registered in the last p_days days;
 * live = approved with a running plan or trial, working = a booking or a cashier invoice in the last 30 days,
 * paid = at least one confirmed plan payment. Days are medians. Overdue is today's, whatever the period.
 */
create function admin_sales_stats(p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare since timestamptz := now() - make_interval(days => p_days); today date := (now() at time zone 'Africa/Cairo')::date;
begin
  perform lead_guard();
  if p_days is null or p_days not between 1 and 366 then raise exception 'الفترة غير صالحة.' using errcode = '22023'; end if;
  return (with base as (
      select s.id, s.created_at, s.is_verified, s.created_at >= since as recent, c.owner_staff, c.next_follow_up,
             lead_phone(p.phone) as owner_phone, lead_phone(s.contact_phone) as contact_phone,
             (select min(i.settled_at) from invoices i where i.shop_id = s.id and i.status = 'paid' and i.kind = 'plan' and i.egp > 0) as paid_at
      from shops s left join profiles p on p.id = s.owner_id and p.deleted_at is null left join shop_crm c on c.shop_id = s.id
      where s.deleted_at is null and s.main_shop_id is null and not is_test_profile(s.owner_id)
    ), phones as (
      select distinct on (x.phone) x.phone, x.id, x.created_at, x.paid_at from (
        select owner_phone as phone, id, created_at, paid_at from base union all select contact_phone, id, created_at, paid_at from base) x
      where x.phone is not null order by x.phone, x.created_at
    ), lead_rows as (
      select l.owner_staff as staff, l.created_at >= since as recent, l.next_follow_up < today and h.id is null as late,
             -- a shop from before the lead is not a result of it
             case when h.created_at >= l.created_at then h.id end as shop_id, h.paid_at,
             extract(epoch from h.created_at - l.created_at) / 86400 as days, l.owner_staff, l.created_at,
             exists (select 1 from shop_lead_notes n where n.lead_id = l.id) as contacted,
             exists (select 1 from shop_lead_notes n where n.lead_id = l.id and n.outcome in ('interested', 'will_pay', 'paid')) as interested
      from shop_leads l left join phones h on h.phone = l.phone where l.phone not like '+20159999%'
    ), shop_rows as (
      select b.*, coalesce(b.owner_staff, (select l.owner_staff from lead_rows l where l.shop_id = b.id and l.owner_staff is not null order by l.created_at limit 1),
               (select d.created_by from shop_drafts d where d.claimed_shop_id = b.id limit 1)) as staff,
             b.recent and b.is_verified and sub_state(b.id) in ('trial', 'active', 'grace') as live,
             b.recent and (exists (select 1 from tickets t where t.shop_id = b.id and t.created_at > now() - interval '30 days')
               or exists (select 1 from receipts r where r.shop_id = b.id and r.created_at > now() - interval '30 days')) as working,
             extract(epoch from b.paid_at - b.created_at) / 86400 as pay_days
      from base b
    ), lead_sums as (
      select staff, grouping(staff) = 1 as total, count(*) filter (where recent) as leads, count(*) filter (where recent and contacted) as contacted,
             count(*) filter (where recent and interested) as interested, count(*) filter (where recent and shop_id is not null) as joined,
             count(*) filter (where recent and shop_id is not null and paid_at is not null) as joined_paid,
             percentile_cont(0.5) within group (order by days) filter (where recent and shop_id is not null) as join_days,
             count(*) filter (where late) as late
      from lead_rows group by grouping sets ((staff), ())
    ), shop_sums as (
      select staff, grouping(staff) = 1 as total, count(*) filter (where recent) as registered, count(*) filter (where live) as live,
             count(*) filter (where working) as working, count(*) filter (where recent and paid_at is not null) as paid,
             percentile_cont(0.5) within group (order by pay_days) filter (where recent) as pay_days,
             count(*) filter (where next_follow_up < today) as late
      from shop_rows group by grouping sets ((staff), ())
    ), joined as (
      select coalesce(l.total, s.total) as total, coalesce(l.staff, s.staff) as staff,
             coalesce(l.leads, 0) as leads, coalesce(l.contacted, 0) as contacted, coalesce(l.interested, 0) as interested, coalesce(l.joined, 0) as joined,
             coalesce(l.joined_paid, 0) as joined_paid, round(l.join_days::numeric, 1) as join_days,
             coalesce(s.registered, 0) as registered, coalesce(s.live, 0) as live, coalesce(s.working, 0) as working, coalesce(s.paid, 0) as paid,
             round(s.pay_days::numeric, 1) as pay_days, coalesce(l.late, 0) + coalesce(s.late, 0) as late
      -- a full join needs plain equality, and «nobody» is null on both sides
      from lead_sums l full join shop_sums s on s.total = l.total and coalesce(s.staff::text, '') = coalesce(l.staff::text, '')
    )
    select coalesce(jsonb_agg(to_jsonb(j) - 'staff' || jsonb_build_object('id', j.staff, 'name', nullif(p.full_name, ''))
        order by j.total desc, j.staff is null, j.paid desc, j.registered desc, j.leads desc, p.full_name), '[]'::jsonb)
    from joined j left join profiles p on p.id = j.staff
    where j.total or j.leads + j.registered + j.late > 0);
end $$;
revoke all on function admin_sales_stats(int) from public, anon;
grant execute on function admin_sales_stats(int) to authenticated;
