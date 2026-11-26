-- Allow the owner to change or void this exact order before sending payment.
create function plan_order_cancel(p_shop uuid, p_invoice uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  update invoices set status = 'void'
    where id = p_invoice and shop_id = p_shop and status = 'pending' and submitted_at is null
      and provider in ('vodafone_cash', 'instapay');
  if not found then
    raise exception 'الطلب اتغيّر أو دخل المراجعة.' using errcode = 'P0001', hint = 'plan_order_changed';
  end if;
end $$;

create function plan_order_method(p_shop uuid, p_invoice uuid, p_method text) returns void
language plpgsql security definer set search_path = public as $$
declare t jsonb := pay_targets();
begin
  perform require_owner(p_shop);
  if p_method is null or p_method not in ('vodafone_cash', 'instapay') then
    raise exception 'اختار فودافون كاش أو إنستاباي.' using errcode = 'P0001';
  end if;
  if (p_method = 'vodafone_cash' and t->>'vodafone' is null)
     or (p_method = 'instapay' and t->>'instapay' is null and t->>'instapay_link' is null) then
    raise exception 'طريقة الدفع دي لسه مش متاحة. اختار التانية أو كلّم الدعم.' using errcode = 'P0001';
  end if;
  update invoices set provider = p_method
    where id = p_invoice and shop_id = p_shop and status = 'pending' and submitted_at is null
      and provider in ('vodafone_cash', 'instapay');
  if not found then
    raise exception 'الطلب اتغيّر أو دخل المراجعة.' using errcode = 'P0001', hint = 'plan_order_changed';
  end if;
end $$;

revoke execute on function plan_order_cancel(uuid,uuid), plan_order_method(uuid,uuid,text) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant execute on function plan_order_cancel(uuid,uuid), plan_order_method(uuid,uuid,text) to authenticated;
  end if;
end $$;

create or replace function plan_order(p_shop uuid, p_plan text, p_cycle text, p_method text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q jsonb; inv invoices; t jsonb := pay_targets();
begin
  perform require_owner(p_shop);
  if p_method not in ('vodafone_cash', 'instapay') then raise exception 'اختار فودافون كاش أو إنستاباي.' using errcode = 'P0001'; end if;
  if (p_method = 'vodafone_cash' and t->>'vodafone' is null) or (p_method = 'instapay' and t->>'instapay' is null and t->>'instapay_link' is null) then
    raise exception 'طريقة الدفع دي لسه مش متاحة. اختار التانية أو كلّم الدعم.' using errcode = 'P0001';
  end if;
  q := plan_quote_for(p_shop, p_plan, p_cycle);
  if q->>'egp' is null then raise exception 'سعر الاشتراك بالجنيه لسه ما اتحددش. كلّم الدعم.' using errcode = 'P0001'; end if;
  perform 1 from shops where id = p_shop for update;
  perform 1 from invoices where shop_id = p_shop and status = 'pending' order by id for update;
  if exists (select 1 from invoices where shop_id = p_shop and status = 'pending' and submitted_at is not null) then
    raise exception 'عندك دفعة بتتراجع دلوقتي. استنى التأكيد الأول.' using errcode = 'P0001';
  end if;
  update invoices set status = 'void' where shop_id = p_shop and status = 'pending';
  insert into invoices (shop_id, plan, cycle, usd, usd_full, discount_pct, egp_per_usd, rate_date, egp, provider, idempotency_key)
  values (p_shop, p_plan, p_cycle, (q->>'usd')::int, (q->>'usd_full')::int, (q->>'discount_pct')::int, (q->>'egp_per_usd')::numeric,
          (q->>'rate_date')::timestamptz, (q->>'egp')::int, p_method, 'manual-' || gen_random_uuid())
  returning * into inv;
  return to_jsonb(inv) || jsonb_build_object('plan_name', q->>'name', 'targets', t);
end $$;
