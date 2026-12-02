-- R19.9: the owner can read existing desk records independently of current plan features.
create function shop_record_archive(p_shop uuid, p_section text, p_page int default 0) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  source_table text;
  sort_column text;
  tie_column text;
  names text := '';
  joins text := '';
  result jsonb;
begin
  perform require_user();
  if not is_shop_owner(p_shop) then
    raise exception 'السجل ده لصاحب المحل.' using errcode = 'P0001', hint = 'not_allowed';
  end if;
  if sub_state(p_shop) not in ('trial', 'active', 'grace') then
    raise exception 'جدّد اشتراكك عشان تفتح السجلات.' using errcode = 'P0001';
  end if;
  select v.source, v.sort, v.tie into source_table, sort_column, tie_column
  from (values
    ('receipts', 'created_at', 'id'),
    ('shop_customers', 'created_at', 'id'),
    ('acc_accounts', 'created_at', 'id'),
    ('acc_ledger', 'at', 'id'),
    ('acc_shifts', 'opened_at', 'id'),
    ('shop_expenses', 'created_at', 'id'),
    ('acc_period_closes', 'closed_at', 'id'),
    ('shop_items', 'created_at', 'id'),
    ('stock_moves', 'created_at', 'id'),
    ('stock_counts', 'created_at', 'id'),
    ('stock_expiry', 'expires_on', 'id'),
    ('acc_suppliers', 'created_at', 'id'),
    ('acc_purchases', 'created_at', 'id'),
    ('acc_purchase_orders', 'created_at', 'id'),
    ('acc_purchase_returns', 'created_at', 'id'),
    ('acc_staff', 'updated_at', 'chair_id'),
    ('acc_staff_pay', 'from_month', 'id'),
    ('acc_staff_moves', 'created_at', 'id'),
    ('staff_payslips', 'approved_at', 'id'),
    ('attendance', 'in_at', 'id'),
    ('staff_schedules', 'dow', 'chair_id'),
    ('staff_leaves', 'from_day', 'id'),
    ('staff_advance_requests', 'created_at', 'id')
  ) v(source, sort, tie)
  where v.source = p_section;
  if source_table is null then
    raise exception 'اختار سجل موجود.' using errcode = 'P0001';
  end if;

  if source_table in ('acc_staff', 'acc_staff_pay', 'acc_staff_moves', 'staff_payslips',
                      'attendance', 'staff_schedules', 'staff_leaves', 'staff_advance_requests') then
    joins := 'left join public.chairs c on c.id = e.chair_id and c.shop_id = e.shop_id';
    names := ' || jsonb_build_object(''worker_name'', c.barber_name)';
  elsif source_table in ('stock_moves', 'stock_expiry') then
    joins := 'left join public.shop_items i on i.id = e.item_id and i.shop_id = e.shop_id';
    names := ' || jsonb_build_object(''item_name'', i.name)';
  elsif source_table in ('acc_purchases', 'acc_purchase_orders', 'acc_purchase_returns') then
    joins := 'left join public.acc_suppliers sp on sp.id = e.supplier_id and sp.shop_id = e.shop_id';
    names := ' || jsonb_build_object(''supplier_name'', sp.name)';
  elsif source_table = 'stock_counts' then
    names := ' || jsonb_build_object(''lines'', public.stock_count_json(e)->''lines'')';
  end if;

  -- The relation, columns and joins come only from the fixed archive catalog.
  execute format($query$
    with page as (
      select jsonb_strip_nulls((to_jsonb(e) - array[
        'shop_id', 'created_by', 'updated_by', 'voided_by', 'approved_by', 'paid_by',
        'reopened_by', 'closed_by', 'requested_by', 'decided_by', 'submitted_by',
        'profile_id', 'idempotency_key', 'idem_key', 'request'
      ]) %s) as entry, e.%I as sort_value, e.%I as tie_value
      from public.%I e %s
      where e.shop_id = $1
      order by sort_value desc nulls last, tie_value desc
      offset $2 limit 21
    ), numbered as (
      select entry, row_number() over (order by sort_value desc nulls last, tie_value desc) as n from page
    )
    select jsonb_build_object('records', coalesce(jsonb_agg(entry order by n) filter (where n <= 20), '[]'::jsonb),
      'more', count(*) > 20) from numbered
    $query$, names, sort_column, tie_column, source_table, joins)
    into result using p_shop, greatest(coalesce(p_page, 0), 0)::bigint * 20;
  return result;
end $$;

revoke all on function shop_record_archive(uuid,text,int) from public, anon, authenticated;
grant execute on function shop_record_archive(uuid,text,int) to authenticated;
