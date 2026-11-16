-- Subscriptions paid by Vodafone Cash or InstaPay (manual transfer, confirmed by the admin),
-- and a launch discount on every plan (50%).
--
--  * The barber picks a plan and month/year, sees the amount in EGP and احلقلي's payment numbers,
--    transfers, then sends the sender number and the transfer reference.
--  * The admin checks the money arrived and confirms: the plan starts (settle_invoice). Or rejects.
--  * The payment numbers live in app_settings (set by the admin), never in the code.

alter table plans add column if not exists discount_pct int not null default 0 check (discount_pct between 0 and 90);
update plans set discount_pct = 50 where active;

alter table invoices add column if not exists usd_full int;
alter table invoices add column if not exists discount_pct int not null default 0;
alter table invoices add column if not exists payer text check (payer is null or length(payer) <= 60);
alter table invoices add column if not exists payer_ref text check (payer_ref is null or length(payer_ref) <= 80);
alter table invoices add column if not exists submitted_at timestamptz;
alter table invoices add column if not exists reject_reason text;
alter table invoices drop constraint if exists invoices_provider_check;
alter table invoices add constraint invoices_provider_check check (provider in ('paymob', 'vodafone_cash', 'instapay'));

create table if not exists app_settings (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references profiles (id)
);
alter table app_settings enable row level security;

/** Plan price after the discount (yearly = 10 months). */
create or replace function plan_quote(p_plan text, p_cycle text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pl plans; fx fx_rates; full_ int; usd numeric;
begin
  select * into pl from plans where key = p_plan and active;
  if pl.key is null then raise exception 'الباقة دي مش موجودة.' using errcode = 'P0001'; end if;
  if p_cycle not in ('month', 'year') then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  select * into fx from fx_rates order by set_at desc limit 1;
  full_ := case when p_cycle = 'year' then pl.usd * 10 else pl.usd end;
  usd := round(full_ * (100 - pl.discount_pct) / 100.0, 2);
  return jsonb_build_object('plan', pl.key, 'name', pl.name, 'cycle', p_cycle, 'usd', ceil(usd)::int, 'usd_exact', usd,
    'usd_full', full_, 'discount_pct', pl.discount_pct,
    'egp_per_usd', fx.egp_per_usd, 'rate_date', fx.set_at,
    'egp', case when fx.id is null then null else (ceil(usd * fx.egp_per_usd / 5) * 5)::int end,
    'egp_full', case when fx.id is null then null else (ceil(full_ * fx.egp_per_usd / 5) * 5)::int end,
    'period_end', add_period(now(), p_cycle));
end $$;

/** All plans on offer with their prices (anyone: shown on the sign-up and plans screens). */
create or replace function plans_public() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('key', p.key, 'name', p.name, 'tier', p.tier, 'mode', p.mode,
           'monthly_tickets', p.monthly_tickets, 'month', plan_quote(p.key, 'month'), 'year', plan_quote(p.key, 'year')) order by p.sort), '[]'::jsonb)
  from plans p where p.active
$$;

/** Where to send the money (set by the admin). */
create or replace function pay_targets() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select value from app_settings where key = 'pay_targets'), '{}'::jsonb)
$$;

create or replace function admin_set_pay_targets(p_vodafone text, p_instapay text, p_instapay_link text default null, p_name text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v text := nullif(regexp_replace(coalesce(p_vodafone, ''), '\D', '', 'g'), '');
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if v is not null and v !~ '^01[0125][0-9]{8}$' then raise exception 'رقم فودافون كاش لازم 11 رقم.' using errcode = 'P0001'; end if;
  if p_instapay_link is not null and p_instapay_link <> '' and p_instapay_link !~ '^https://' then
    raise exception 'لينك إنستاباي لازم يبدأ بـ https://' using errcode = 'P0001';
  end if;
  insert into app_settings (key, value, updated_by) values ('pay_targets', jsonb_strip_nulls(jsonb_build_object(
      'vodafone', v, 'instapay', nullif(trim(coalesce(p_instapay, '')), ''), 'instapay_link', nullif(trim(coalesce(p_instapay_link, '')), ''),
      'name', nullif(trim(coalesce(p_name, '')), ''))), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
end $$;

/**
 * The owner chooses a plan and a payment method: one pending invoice with the amount in EGP.
 * Replaces an earlier pending one that wasn't sent for review yet.
 */
create or replace function plan_order(p_shop uuid, p_plan text, p_cycle text, p_method text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare q jsonb; inv invoices; t jsonb := pay_targets();
begin
  perform require_owner(p_shop);
  if p_method not in ('vodafone_cash', 'instapay') then raise exception 'اختار فودافون كاش أو إنستاباي.' using errcode = 'P0001'; end if;
  if (p_method = 'vodafone_cash' and t->>'vodafone' is null) or (p_method = 'instapay' and t->>'instapay' is null and t->>'instapay_link' is null) then
    raise exception 'طريقة الدفع دي لسه مش متاحة. اختار التانية أو كلّم الدعم.' using errcode = 'P0001';
  end if;
  q := plan_quote(p_plan, p_cycle);
  if q->>'egp' is null then raise exception 'سعر الاشتراك بالجنيه لسه ما اتحددش. كلّم الدعم.' using errcode = 'P0001'; end if;
  perform 1 from shops where id = p_shop for update;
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

/** After transferring: the sender number (or InstaPay name) and the transfer reference go to the admin. */
create or replace function plan_payment_sent(p_invoice uuid, p_payer text, p_ref text) returns void
language plpgsql security definer set search_path = public as $$
declare inv invoices; a record;
begin
  select * into inv from invoices where id = p_invoice for update;
  if inv.id is null then raise exception 'الطلب ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(inv.shop_id);
  if inv.status <> 'pending' then raise exception 'الطلب ده اتقفل. ابدأ طلب جديد.' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_payer, ''))) < 3 then raise exception 'اكتب الرقم أو الاسم اللي حوّلت منه.' using errcode = 'P0001'; end if;
  update invoices set payer = left(trim(p_payer), 60), payer_ref = nullif(left(trim(coalesce(p_ref, '')), 80), ''), submitted_at = now()
    where id = inv.id;
  for a in select id from profiles where role = 'admin' loop
    perform notify_user(a.id, null, 'bell', 'دفعة اشتراك محتاجة تأكيد',
      format('%s حوّل %s جنيه (%s). راجعها من لوحة الإدارة.', (select name from shops where id = inv.shop_id), inv.egp,
             case inv.provider when 'vodafone_cash' then 'فودافون كاش' else 'إنستاباي' end));
  end loop;
end $$;

/** The owner's open order and the latest paid invoices. */
create or replace function plan_status(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  return jsonb_build_object(
    'state', sub_state(p_shop),
    'sub', (select jsonb_build_object('plan', s.plan, 'cycle', s.cycle, 'status', s.status, 'trial_ends_at', s.trial_ends_at, 'period_end', s.period_end)
            from subscriptions s where s.shop_id = p_shop),
    'pending', (select to_jsonb(i) || jsonb_build_object('plan_name', p.name) from invoices i join plans p on p.key = i.plan
                where i.shop_id = p_shop and i.status = 'pending' order by i.created_at desc limit 1),
    'last', (select jsonb_agg(x order by x->>'created_at' desc) from (
               select to_jsonb(i) || jsonb_build_object('plan_name', p.name) as x from invoices i join plans p on p.key = i.plan
               where i.shop_id = p_shop and i.status in ('paid', 'failed') order by i.created_at desc limit 5) y),
    'targets', pay_targets());
end $$;

/** Admin: payments waiting for review. */
create or replace function admin_pending_payments() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'shop', s.name, 'owner_phone', pr.phone, 'plan', p.name, 'cycle', i.cycle,
                     'egp', i.egp, 'method', i.provider, 'payer', i.payer, 'ref', i.payer_ref, 'submitted_at', i.submitted_at) order by i.submitted_at)
                   from invoices i join shops s on s.id = i.shop_id join plans p on p.key = i.plan left join profiles pr on pr.id = s.owner_id
                   where i.status = 'pending' and i.submitted_at is not null), '[]'::jsonb);
end $$;

/** Admin: the money arrived → the plan starts now (or after the current paid period). Or reject with a reason. */
create or replace function admin_confirm_payment(p_invoice uuid, p_ok boolean, p_reason text default '') returns void
language plpgsql security definer set search_path = public as $$
declare inv invoices;
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select * into inv from invoices where id = p_invoice;
  if inv.id is null or inv.status <> 'pending' then raise exception 'الدفعة دي اتراجعت قبل كده.' using errcode = 'P0001'; end if;
  if p_ok then
    perform settle_invoice(inv.id, true, 'manual:' || auth.uid());
  else
    update invoices set reject_reason = nullif(left(trim(coalesce(p_reason, '')), 200), '') where id = inv.id;
    update invoices set status = 'failed', settled_at = now() where id = inv.id;
    perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'warn', 'الدفعة ما اتأكدتش',
      coalesce(nullif(trim(p_reason), ''), 'الفلوس ما وصلتش. راجع التحويل وابعت تاني، أو كلّم الدعم.'));
  end if;
end $$;
