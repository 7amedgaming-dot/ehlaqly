-- Phase 08, R13.2: the customer file shows what the customer owes the shop.
--   * shop_customer_get gains 'debt': {owed, invoices: [{id, no, total, at}]}, the open credit (آجل) invoices of this
--     customer (not collected, not voided), oldest first. Same rule as shop_debts (20261212000153_pos_split_and_credit.sql).
--   * Everything else is copied unchanged from the live version (20261212000141_shop_crm_shifts_search.sql).

create or replace function shop_customer_get(p_customer uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c shop_customers;
begin
  select * into c from shop_customers where id = p_customer;
  if c.id is null then raise exception 'الزبون ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_shop_perm(c.shop_id, 'crm');
  return to_jsonb(c) || jsonb_build_object(
    'visits', (select count(*) from receipts r where r.customer_id = c.id and r.voided_at is null),
    'auto_tag', customer_auto_tag(customer_visits(c.id)),
    'spent', (select coalesce(sum(r.total), 0) from receipts r where r.customer_id = c.id and r.voided_at is null),
    'top', coalesce((select jsonb_agg(jsonb_build_object('name', name, 'kind', kind, 'n', n) order by n desc) from (
        select l->>'name' as name, coalesce(l->>'kind', 'service') as kind, sum(coalesce((l->>'qty')::int, 1)) n
        from receipts r, jsonb_array_elements(r.items) l
        where r.customer_id = c.id and r.voided_at is null group by 1, 2 order by 3 desc limit 8) x), '[]'::jsonb),
    'invoices', coalesce((select jsonb_agg(to_jsonb(r) order by r.created_at desc) from (
        select * from receipts r where r.customer_id = c.id order by r.created_at desc limit 50) r), '[]'::jsonb),
    'bookings', case when c.phone is null then null else (
        select jsonb_build_object('done', count(*) filter (where t.status in ('done', 'paid')),
                                  'no_show', count(*) filter (where t.status = 'no_show'),
                                  'last_at', max(coalesce(t.finished_at, t.created_at)))
        from tickets t left join profiles p on p.id = t.customer_id
        where t.shop_id = c.shop_id and (t.phone = c.phone or p.phone = c.phone)) end,
    'reviews', case when c.phone is null then '[]'::jsonb else coalesce((
        select jsonb_agg(jsonb_build_object('stars', rv.stars, 'comment', rv.comment, 'created_at', rv.created_at) order by rv.created_at desc)
        from (select rv.* from reviews rv join profiles p on p.id = rv.customer_id
              where rv.shop_id = c.shop_id and p.phone = c.phone order by rv.created_at desc limit 10) rv), '[]'::jsonb) end,
    'debt', (select jsonb_build_object('owed', coalesce(sum(r.total), 0),
               'invoices', coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'no', r.no, 'total', r.total, 'at', r.created_at)
                                              order by r.created_at) filter (where r.id is not null), '[]'::jsonb))
             from receipts r
             where r.customer_id = c.id and r.pay_method = 'credit' and r.credit_paid_at is null and r.voided_at is null));
end $$;
