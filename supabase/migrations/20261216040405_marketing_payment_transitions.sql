-- Q-08: record an external refund and cancellation atomically.
create or replace function admin_marketing_order_update(p_order uuid, p_status text, p_payment_status text, p_admin_note text default null,
                                             p_starts_on date default null, p_ends_on date default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o marketing_orders; n marketing_orders; owner_ uuid;
begin
  if not platform_can('coupons') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select * into o from marketing_orders where id = p_order for update;
  if not found then raise exception 'الطلب مش موجود.' using errcode = 'P0001'; end if;
  if p_status is null or p_payment_status is null or p_status not in ('new', 'awaiting_payment', 'in_progress', 'done', 'cancelled')
     or p_payment_status not in ('unpaid', 'paid', 'refunded') then
    raise exception 'الحالة مش مظبوطة.' using errcode = 'P0001';
  end if;
  if o.status in ('done', 'cancelled') and p_status <> o.status then
    raise exception 'الطلب ده اتقفل.' using errcode = 'P0001', hint = 'not_allowed';
  end if;
  if o.status in ('done','cancelled') and p_payment_status <> o.payment_status then
    raise exception 'الطلب ده اتقفل.' using errcode = 'P0001';
  end if;
  if o.payment_status = 'paid' and p_payment_status = 'unpaid' then
    raise exception 'مينفعش تمسح دفع اتسجل.' using errcode = 'P0001';
  end if;
  if o.payment_status = 'refunded' and p_payment_status <> 'refunded' then
    raise exception 'المبلغ اترجع بالفعل.' using errcode = 'P0001';
  end if;
  if p_status = 'cancelled' and p_payment_status = 'paid' then
    raise exception 'سجل رد المبلغ الفعلي قبل إلغاء طلب مدفوع.' using errcode = 'P0001';
  end if;
  if p_payment_status = 'refunded' and
     (p_status <> 'cancelled' or nullif(btrim(p_admin_note),'') is null) then
    raise exception 'اختار إلغاء الطلب وسجل تفاصيل رد المبلغ في ملاحظة الفريق.' using errcode = 'P0001';
  end if;
  if p_status in ('in_progress', 'done') and p_payment_status <> 'paid' then
    raise exception 'سجّل الدفع الأول قبل بدء التنفيذ.' using errcode = 'P0001';
  end if;
  if p_payment_status = 'refunded' and o.payment_status <> 'paid' and o.payment_status <> 'refunded' then
    raise exception 'مفيش دفع يترجّع.' using errcode = 'P0001';
  end if;
  if p_ends_on is not null and p_starts_on is not null and p_ends_on < p_starts_on then
    raise exception 'تاريخ النهاية قبل البداية.' using errcode = 'P0001';
  end if;
  update marketing_orders set status = p_status, payment_status = p_payment_status,
    admin_note = nullif(btrim(p_admin_note), ''), starts_on = p_starts_on, ends_on = p_ends_on, updated_at = now()
  where id = p_order returning * into n;
  if n.status <> o.status or n.payment_status <> o.payment_status then
    select owner_id into owner_ from shops where id = n.shop_id;
    perform notify_user(owner_, n.shop_id, 'info', 'تحديث طلب التسويق MZ-' || n.ref,
      'حالة طلبك: ' || case n.status when 'new' then 'جديد' when 'awaiting_payment' then 'مستني الدفع'
        when 'in_progress' then 'شغالين عليه' when 'done' then 'خلص' else 'اتلغى' end
      || ' · الدفع: ' || case n.payment_status when 'paid' then 'اتسجل' when 'refunded' then 'اترجع' else 'لسه' end);
  end if;
  return marketing_order_json(n);
end $$;
