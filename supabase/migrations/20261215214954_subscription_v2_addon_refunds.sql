-- V2 phase 05 part 3 (#501): refunding a booking add-on.
-- A full refund with «stop» takes the extra bookings back (audited on the grant row, never deleted);
-- it never touches the shop's plan period. Without «stop» the credit stays (the team's choice).
-- Add-on money posts to its own revenue line. Release gate stays OFF.

alter table subscription_v2.quota_credit_grants
  add column reversed_at timestamptz,
  add column reversed_by uuid,
  add column reversal_reason text,
  add constraint quota_credit_grants_reversal_check
    check ((reversed_at is null) = (reversal_reason is null) and (reversed_at is not null or reversed_by is null));

-- live version: 20261214054128_subscription_v2_anniversary_quota_cycle.sql; a reversed credit no longer counts
create or replace function subscription_v2.quota_capacity(p_shop uuid,p_at timestamptz)
returns bigint language sql stable security invoker set search_path=pg_catalog as $$
  select case when b.lim is null then null when b.lim<=0 then 0::bigint
    else b.lim::bigint + coalesce((select sum(g.quantity) from subscription_v2.quota_credit_grants g
      where g.shop_id=p_shop and g.reversed_at is null
        and g.cycle_start=subscription_v2.quota_cycle_start(p_shop,p_at)),0) end
  from (select public.ticket_limit(p_shop,p_at) as lim) b
$$;

-- live version: 20261215171232_admin_free_days_shop_discount.sql; «stop» on an add-on invoice reverses its credit
create or replace function admin_refund_payment(p_invoice uuid, p_egp int, p_method text, p_ref text, p_reason text, p_stop boolean default false) returns jsonb
language plpgsql security definer set search_path = public as $$
declare inv invoices; sid uuid; done int; rf plan_refunds; su subscriptions; end_ timestamptz; why text := left(trim(coalesce(p_reason, '')), 200);
begin
  if not platform_can('payments', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select shop_id into sid from invoices where id = p_invoice;
  if sid is null then raise exception 'الفاتورة دي مش موجودة.' using errcode = 'P0001'; end if;
  perform 1 from shops where id = sid for update;
  select * into inv from invoices where id = p_invoice for update;
  if inv.status <> 'paid' or inv.egp <= 0 then
    raise exception 'الاسترداد بيكون على فاتورة مدفوعة بس.' using errcode = 'P0001';
  end if;
  if p_egp is null or p_egp <= 0 then raise exception 'اكتب المبلغ اللي رجع.' using errcode = 'P0001'; end if;
  if p_method is null or p_method not in ('vodafone_cash', 'instapay', 'bank', 'cash') then
    raise exception 'اختار الفلوس رجعت إزاي.' using errcode = 'P0001';
  end if;
  if length(why) < 3 then raise exception 'اكتب سبب الاسترداد.' using errcode = 'P0001'; end if;
  done := invoice_refunded(inv.id);
  if done + p_egp > inv.egp then
    raise exception 'المبلغ أكبر من اللي فاضل في الفاتورة (% جنيه).', inv.egp - done using errcode = 'P0001', hint = 'refund_too_much';
  end if;
  if p_stop and inv.kind = 'quota_addon' then
    -- An add-on refund takes back its extra bookings only; the plan period is never touched.
    if done + p_egp < inv.egp then raise exception 'سحب الحجوزات الإضافية بيكون مع رجوع المبلغ كله.' using errcode = 'P0001'; end if;
    update subscription_v2.quota_credit_grants set reversed_at = now(), reversed_by = auth.uid(), reversal_reason = left(why, 180)
      where purchase_id = inv.id and reversed_at is null;
  elsif p_stop then
    if done + p_egp < inv.egp then raise exception 'وقف الاشتراك بيكون مع رجوع المبلغ كله.' using errcode = 'P0001'; end if;
    if inv.kind = 'branches' or inv.plan_change = 'upgrade' then
      raise exception 'الفاتورة دي فرق ترقية أو رسوم فروع، فمش بتوقف الاشتراك. سجّل الاسترداد من غير وقف.' using errcode = 'P0001';
    end if;
    perform apply_scheduled_plan(inv.shop_id);
    select * into su from subscriptions where shop_id = inv.shop_id for update;
    if su.next_plan_invoice = inv.id then   -- paid ahead, not started: the running plan finishes as it is
      update subscriptions set next_plan_invoice = null, updated_at = now() where shop_id = inv.shop_id;
    elsif su.next_plan_invoice is not null then
      raise exception 'فيه تغيير باقة مدفوع مستني الفترة الجاية. استنى لما يبدأ أو رجّع الفلوس الأول.' using errcode = 'P0001';
    elsif su.status = 'active' and inv.period_end > now() then
      if inv.period_start > now() then
        end_ := su.period_end - (inv.period_end - inv.period_start);   -- a later month: only that month goes
      else   -- the running month: stop now, and keep only months paid by other invoices
        select now() + coalesce(sum(i.period_end - greatest(now(), i.period_start)), interval '0') into end_
          from invoices i where i.shop_id = inv.shop_id and i.id <> inv.id and i.kind = 'plan' and i.status = 'paid'
            and i.plan_change is distinct from 'upgrade' and i.period_end > now();
      end if;
      -- «canceled», not only an earlier end date: that would still give the 7 days of grace
      update subscriptions set period_end = greatest(end_, now()), status = case when end_ <= now() then 'canceled' else status end,
        temp_until = null, auto_renew = false, renew_approved_at = null, updated_at = now() where shop_id = inv.shop_id;
    end if;
    insert into shop_plan_admin_changes (shop_id, actor, kind, from_plan, reason)
    values (inv.shop_id, auth.uid(), 'refund_stop', inv.plan, left(why, 180));
  end if;
  insert into plan_refunds (invoice_id, egp, method, ref, reason, refunded_by)
  values (inv.id, p_egp, p_method, nullif(left(trim(coalesce(p_ref, '')), 80), ''), why, auth.uid())
  returning * into rf;
  insert into subscription_payment_emails (invoice_id, event, refund_id) values (inv.id, 'refund', rf.id);
  perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'info', 'رجّعنالك فلوس',
    format('رجعلك %s جنيه من فاتورة الاشتراك رقم %s. السبب: %s', p_egp, inv.number, why)
      || case when p_stop and inv.kind = 'quota_addon' then ' الحجوزات الإضافية بتاعة الفاتورة دي اتشالت.'
              when p_stop then ' المدة بتاعة الفاتورة دي وقفت.' else '' end);
  return jsonb_build_object('id', rf.id, 'egp', rf.egp, 'refunded', done + p_egp, 'left', inv.egp - done - p_egp);
end $$;

-- live version: 20261215050134_platform_treasuries_ui.sql; add-ons post to their own revenue line
create or replace function platform_ledger_on_invoice() returns trigger
language plpgsql security definer set search_path = public as $$
declare amt bigint := new.egp::bigint * 100;
begin
  if new.status <> 'paid' or (tg_op = 'UPDATE' and old.status = 'paid') or new.egp <= 0 or new.provider = 'coupon' then
    return null;
  end if;
  perform platform_ledger_post(
    (coalesce(new.settled_at, now()) at time zone 'Africa/Cairo')::date, 'revenue',
    jsonb_build_array(jsonb_build_object('account', 'treasury', 'treasury', platform_treasury_route(new.provider), 'amount', amt),
                      jsonb_build_object('account', case new.kind when 'branches' then 'revenue:branches' when 'quota_addon' then 'revenue:other:quota_addons' else 'revenue:subscriptions' end,
                                         'amount', -amt)),
    'invoice', new.id::text, null, format('فاتورة اشتراك %s · %s', coalesce(new.number::text, '-'), new.provider));
  return null;
end $$;
