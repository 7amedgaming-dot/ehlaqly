-- Admin 2.0 §20 (owner, 2026-12-09): the referral programme at a glance, read only («coupons»).
-- The programme's rules are unchanged (migrations 148 / 261): an inviting shop earns a free month after the invited
-- shop's first real payment; every 10 new customers who finish a first service earn a free month; the «system»
-- plan earns nothing. This shows each invitation with its state worked out from those rules:
--   qualified   = the invited shop paid (egp > 0) and was not refunded in full
--   pending     = not paid yet
--   ineligible  = same owner, inviter on «system», or either shop deleted
-- plus each shop's code, invitations, and the free months given (applied rewards) by kind.

create or replace function admin_referral_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('coupons') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return (with inv as (
      select c.id, c.name, c.created_at, c.deleted_at, c.owner_id, p.id as by_id, p.name as by_name, p.owner_id as by_owner,
             p.deleted_at as by_deleted, (select su.plan from subscriptions su where su.shop_id = p.id) as by_plan,
             (select i.id from invoices i where i.shop_id = c.id and i.status = 'paid' and i.egp > 0 order by i.settled_at nulls last, i.created_at limit 1) as paid_invoice
      from shops c join shops p on p.id = c.referred_by
      where not is_test_profile(c.owner_id)
    ), st as (
      select inv.*, case
          when owner_id = by_owner then 'ineligible:same_owner'
          when by_plan = 'system' then 'ineligible:system_plan'
          when deleted_at is not null or by_deleted is not null then 'ineligible:deleted'
          when paid_invoice is null then 'pending'
          when (select coalesce(sum(egp), 0) from plan_refunds where invoice_id = paid_invoice)
             >= (select egp from invoices where id = paid_invoice) then 'ineligible:refunded'
          else 'qualified' end as state
      from inv
    )
    select jsonb_build_object(
      'totals', jsonb_build_object(
        'invites', (select count(*) from st),
        'qualified', (select count(*) from st where state = 'qualified'),
        'pending', (select count(*) from st where state = 'pending'),
        'ineligible', (select count(*) from st where state like 'ineligible:%'),
        'months', (select coalesce(jsonb_object_agg(kind, m), '{}'::jsonb) from (
                     select kind, sum(months) m from shop_rewards where status = 'applied' group by 1) x),
        'pending_rewards', (select count(*) from shop_rewards where status = 'pending'),
        'codes', (select count(*) from shops where ref_code is not null and deleted_at is null)),
      'invites', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'by_id', by_id, 'by_name', by_name,
                   'at', created_at, 'state', state) order by created_at desc) from (select * from st order by created_at desc limit 300) z), '[]'::jsonb),
      'top', coalesce((select jsonb_agg(jsonb_build_object('id', x.by_id, 'name', x.by_name, 'code', s.ref_code, 'invites', x.n, 'qualified', x.q) order by x.q desc, x.n desc)
                 from (select by_id, by_name, count(*) n, count(*) filter (where state = 'qualified') q from st group by 1, 2 order by 4 desc, 3 desc limit 20) x
                 join shops s on s.id = x.by_id), '[]'::jsonb)));
end $$;

do $$ begin
  revoke all on function admin_referral_overview() from public, anon;
  grant execute on function admin_referral_overview() to authenticated;
end $$;
