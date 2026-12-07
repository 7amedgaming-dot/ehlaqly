-- Manual payment settings the team edits (docs/MANUAL_PAYMENT_SYSTEM.md, «Not done yet»):
--   * the temporary days a locked shop gets once after sending proof (was fixed at 7; still once per shop),
--   * the payment instructions the owner sees on the transfer screen,
--   * the texts of the «confirmed» and «refused» notifications for Vodafone Cash / InstaPay orders,
--   * how long transfer pictures of settled orders are kept. After that the nightly housekeeping erases the picture
--     only; the row and its sha256 stay, so the same picture still can't pay a second order (migration 150).
-- Stored in app_settings.manual_pay (audited by the platform_audit trigger on app_settings), edited through
-- admin_set_manual_pay (permission plans.edit, re-checked MFA), like the receiving numbers.

/** The settings with their defaults. Internal. */
create or replace function manual_pay_cfg() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('temp_days', 7, 'receipt_keep_days', 365)
    || coalesce((select value from app_settings where key = 'manual_pay'), '{}'::jsonb)
$$;

/** A notification text for a manual order: the team's text if set, else the built-in one. Internal. */
create or replace function manual_pay_text(p_provider text, p_key text, p_default text) returns text
language sql stable security definer set search_path = public as $$
  select coalesce(case when p_provider in ('vodafone_cash', 'instapay') then nullif(btrim(manual_pay_cfg() ->> p_key), '') end, p_default)
$$;

/** «N أيام» in Egyptian Arabic. Internal. */
create or replace function days_label_ar(d int) returns text
language sql immutable set search_path = public as $$
  select case when d = 1 then 'يوم واحد' when d = 2 then 'يومين' when d between 3 and 10 then d || ' أيام' else d || ' يوم' end
$$;

/** Saves the settings. Empty texts go back to the built-in ones. */
create or replace function admin_set_manual_pay(p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare td int; kd int; ins text; mc text; mr text;
begin
  if not platform_can('plans.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if jsonb_typeof(p) is distinct from 'object' then raise exception 'البيانات مش صح.' using errcode = 'P0001'; end if;
  if coalesce(p ->> 'temp_days', '') !~ '^[0-9]{1,2}$' or (p ->> 'temp_days')::int not between 1 and 14 then
    raise exception 'مدة الفتح المؤقت من يوم لـ 14 يوم.' using errcode = 'P0001';
  end if;
  if coalesce(p ->> 'receipt_keep_days', '') !~ '^[0-9]{2,4}$' or (p ->> 'receipt_keep_days')::int not between 90 and 1825 then
    raise exception 'مدة الاحتفاظ بصور التحويل من 90 يوم لـ 5 سنين.' using errcode = 'P0001';
  end if;
  td := (p ->> 'temp_days')::int;
  kd := (p ->> 'receipt_keep_days')::int;
  ins := nullif(btrim(coalesce(p ->> 'instructions', '')), '');
  mc := nullif(btrim(coalesce(p ->> 'msg_confirmed', '')), '');
  mr := nullif(btrim(coalesce(p ->> 'msg_refused', '')), '');
  if length(ins) > 1000 then raise exception 'التعليمات طويلة: 1000 حرف بالكتير.' using errcode = 'P0001'; end if;
  if length(mc) > 300 or length(mr) > 300 then raise exception 'الرسالة طويلة: 300 حرف بالكتير.' using errcode = 'P0001'; end if;
  insert into app_settings (key, value, updated_by) values ('manual_pay', jsonb_strip_nulls(jsonb_build_object(
      'temp_days', td, 'receipt_keep_days', kd, 'instructions', ins, 'msg_confirmed', mc, 'msg_refused', mr)), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  return manual_pay_cfg();
end $$;

/** The settings for the payments screen. */
create or replace function admin_manual_pay() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('payments') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return manual_pay_cfg();
end $$;

-- live version: 20261212000327_pay_accounts.sql; adds the instructions and the temporary days the owner sees
create or replace function pay_targets() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select value from app_settings where key = 'pay_targets'), '{}'::jsonb) || jsonb_build_object('accounts', pay_accounts())
    || jsonb_strip_nulls(jsonb_build_object('instructions', manual_pay_cfg() ->> 'instructions',
                                            'temp_days', (manual_pay_cfg() ->> 'temp_days')::int))
$$;

-- live version: 20261212000212_plan_grace_and_temporary_activation.sql; the days come from the settings
create or replace function invoice_temp_activation() returns trigger
language plpgsql security definer set search_path = public as $$
declare s subscriptions; d int := coalesce((manual_pay_cfg() ->> 'temp_days')::int, 7);
begin
  if new.status <> 'pending' or new.submitted_at is null or old.submitted_at is not null then return new; end if;
  select * into s from subscriptions where shop_id = new.shop_id for update;
  if s.shop_id is null or s.temp_used_at is not null then return new; end if;
  if sub_state(new.shop_id) in ('trial', 'active', 'grace') then return new; end if;
  update subscriptions set temp_until = now() + make_interval(days => d), temp_used_at = now(), temp_invoice = new.id, updated_at = now()
    where shop_id = new.shop_id;
  perform notify_user((select owner_id from shops where id = new.shop_id), new.shop_id, 'info', 'المحل اتفتح مؤقتًا ' || days_label_ar(d),
    'بعتنا التحويل للمراجعة. المحل شغال ' || days_label_ar(d) || ' لحد ما الإدارة تأكد الدفعة. الفتح المؤقت ده مرة واحدة بس.');
  return new;
end $$;

-- live version: 20261212000233_prorated_plan_changes.sql; a refusal with no reason uses the team's text
create or replace function admin_confirm_payment(p_invoice uuid, p_ok boolean, p_reason text default '') returns void
language plpgsql security definer set search_path = public as $$
declare inv invoices; sid uuid;
begin
  if not platform_can('payments') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select shop_id into sid from invoices where id = p_invoice;
  perform 1 from shops where id = sid for update;
  select * into inv from invoices where id = p_invoice for update;
  if inv.id is null or inv.status <> 'pending' then raise exception 'الدفعة دي اتراجعت قبل كده.' using errcode = 'P0001'; end if;
  if inv.submitted_at is null or inv.provider not in ('vodafone_cash','instapay') then
    raise exception 'الحلاق لسه ما بعتش التحويل للمراجعة.' using errcode = 'P0001';
  end if;
  if p_ok then
    perform settle_invoice(inv.id, true, 'manual:' || inv.id);
  else
    update invoices set reject_reason = nullif(left(trim(coalesce(p_reason, '')), 200), '') where id = inv.id;
    update invoices set status = 'failed', settled_at = now() where id = inv.id;
    perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'warn', 'الدفعة ما اتأكدتش',
      coalesce(nullif(trim(p_reason), ''),
               manual_pay_text(inv.provider, 'msg_refused', 'الفلوس ما وصلتش. راجع التحويل وابعت تاني، أو كلّم الدعم.')));
  end if;
end $$;

-- live version: 20261212000236_branches_billing.sql; a confirmed Vodafone Cash / InstaPay order uses the team's text
create or replace function settle_invoice(p_invoice uuid, p_ok boolean, p_provider_ref text default null) returns void
language plpgsql security definer set search_path = public as $$
declare inv invoices; st text; cur subscriptions; frm timestamptz; until_ timestamptz; extra int;
begin
  select * into inv from invoices where id = p_invoice for update;
  if inv.id is null then raise exception 'الفاتورة دي مش موجودة.' using errcode = 'P0001'; end if;
  if inv.status <> 'pending' then return; end if;
  if not p_ok then
    update invoices set status = 'failed', settled_at = now(), provider_ref = coalesce(p_provider_ref, provider_ref) where id = inv.id;
    perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'warn', 'الدفع ماتمش',
      'جرّب تاني أو استخدم طريقة دفع تانية. باقتك ما اتغيرتش.');
    return;
  end if;
  if inv.kind = 'branches' then
    update invoices set status = 'paid', settled_at = now(), provider_ref = coalesce(p_provider_ref, provider_ref),
      period_start = now(), period_end = inv.change_from_end where id = inv.id;
    update shops set branch_paid_until = greatest(coalesce(branch_paid_until, '-infinity'), inv.change_from_end)
      where id = any (inv.branch_ids) and main_shop_id = inv.shop_id;
    perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'ok', 'اتدفعت رسوم الفروع',
      'الفروع اشتغلت لحد نهاية اشتراك المحل الرئيسي.');
    return;
  end if;
  st := sub_state(inv.shop_id);
  select * into cur from subscriptions where shop_id = inv.shop_id for update;
  perform require_downgrade_staff_limit(inv.shop_id, inv.plan);
  if inv.plan_change is not null then
    if cur.next_plan_invoice is not null or cur.plan is distinct from inv.change_from_plan then
      raise exception 'الباقة اتغيّرت بعد الطلب. راجع الدفعة قبل التأكيد.' using errcode = 'P0001';
    end if;
    extra := greatest(0, coalesce(inv.free_months, 1) - 1);
    if inv.plan_change = 'upgrade' then
      if cur.period_end is distinct from inv.change_from_end or now() >= cur.period_end then
        raise exception 'الفترة اللي اتحسبت عليها الترقية اتغيّرت. راجع الدفعة قبل التأكيد.' using errcode = 'P0001';
      end if;
      frm := now();
      until_ := cur.period_end + make_interval(months => case when inv.free_months is null then 0 else extra + 1 end);
    else
      frm := greatest(now(), cur.period_end);
      until_ := add_period(frm, inv.cycle) + make_interval(months => extra);
    end if;
    update invoices set status = 'paid', settled_at = now(), provider_ref = coalesce(p_provider_ref, provider_ref),
      period_start = frm, period_end = until_ where id = inv.id;
    if inv.plan_change = 'downgrade' and frm > now() then
      update subscriptions set next_plan_invoice = inv.id, auto_renew = false, renew_approved_at = null, updated_at = now()
        where shop_id = inv.shop_id;
      perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'ok',
        'اتدفع الاشتراك', 'الباقة الجديدة هتبدأ بعد نهاية الباقة الحالية.');
    else
      update subscriptions set plan = inv.plan, cycle = inv.cycle, status = 'active',
        period_end = until_, auto_renew = false, renew_approved_at = null, updated_at = now() where shop_id = inv.shop_id;
      perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'ok', 'اتدفع الاشتراك', manual_pay_text(inv.provider, 'msg_confirmed', 'باقتك اتفعلت.'));
      perform shop_rewards_apply(inv.shop_id);
    end if;
    return;
  end if;
  -- A renewal or a paid plan starts after the current paid period, a payment during the free month after the
  -- free month (with any reward months added to it); an ended plan starts now.
  frm := case when st in ('active', 'grace') and cur.period_end is not null then greatest(now(), cur.period_end)
              when st = 'trial' and cur.trial_ends_at is not null then greatest(now(), cur.trial_ends_at)
              else now() end;
  update invoices set status = 'paid', settled_at = now(), provider_ref = coalesce(p_provider_ref, provider_ref),
                      period_start = frm, period_end = add_period(frm, inv.cycle)
    where id = inv.id
    returning * into inv;
  insert into subscriptions (shop_id, plan, cycle, status, period_end, auto_renew, renew_approved_at, updated_at)
  values (inv.shop_id, inv.plan, inv.cycle, 'active', add_period(frm, inv.cycle), inv.auto_renew, case when inv.auto_renew then now() end, now())
  on conflict (shop_id) do update set plan = excluded.plan, cycle = excluded.cycle, status = 'active', trial_ends_at = null,
    period_end = excluded.period_end, auto_renew = excluded.auto_renew, renew_approved_at = excluded.renew_approved_at, updated_at = now();
  perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'ok', 'اتدفع الاشتراك', manual_pay_text(inv.provider, 'msg_confirmed', 'باقتك اتفعلت.'));
  perform shop_invite_reward(inv);
  perform shop_rewards_apply(inv.shop_id);
end $$;

-- Transfer pictures of settled orders are erased after receipt_keep_days. The sha256 stays (one picture, one order).
alter table subscription_transfer_receipts alter column image drop not null;
alter table subscription_transfer_receipts add column if not exists erased_at timestamptz;

/** Erases old pictures of settled orders (never a pending one), at most 500 a run. Internal: housekeeping calls it. */
create or replace function transfer_receipts_purge() returns int
language plpgsql security definer set search_path = public as $$
declare kd int := greatest(90, coalesce((manual_pay_cfg() ->> 'receipt_keep_days')::int, 365)); n int;
begin
  update subscription_transfer_receipts r set image = null, erased_at = now()
    where r.invoice_id in (select r2.invoice_id from subscription_transfer_receipts r2 join invoices i on i.id = r2.invoice_id
                           where r2.image is not null and i.status <> 'pending' and i.settled_at is not null
                             and i.settled_at < now() - make_interval(days => kd)
                           limit 500);
  get diagnostics n = row_count;
  return n;
end $$;

-- live version: 20261208000100_housekeeping.sql; also erases old transfer pictures
create or replace function housekeeping() returns jsonb
language plpgsql security definer set search_path = public as $$
declare n_otp int; n_wa int; n_notif int; n_rc int;
begin
  delete from otp_codes where created_at < now() - interval '1 day';
  get diagnostics n_otp = row_count;
  delete from wa_checks where created_at < now() - interval '1 day';
  get diagnostics n_wa = row_count;
  delete from notifications where created_at < now() - interval '90 days';
  get diagnostics n_notif = row_count;
  n_rc := transfer_receipts_purge();
  return jsonb_build_object('otp_codes', n_otp, 'wa_checks', n_wa, 'notifications', n_notif, 'transfer_pictures', n_rc);
end $$;

-- live version: 20261212000221_platform_roles_mfa_audit.sql; says when a picture was erased
create or replace function admin_subscription_receipt(p_invoice uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('payments') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return (select case when image is null then jsonb_build_object('mime', mime, 'erased_at', erased_at)
                      else jsonb_build_object('mime', mime, 'image', replace(encode(image, 'base64'), chr(10), '')) end
    from subscription_transfer_receipts where invoice_id = p_invoice);
end $$;

do $$ begin
  revoke all on function manual_pay_cfg(), manual_pay_text(text, text, text), days_label_ar(int),
    transfer_receipts_purge(), housekeeping(), invoice_temp_activation(), settle_invoice(uuid, boolean, text)
    from public, anon, authenticated;
  revoke all on function admin_set_manual_pay(jsonb), admin_manual_pay(), admin_confirm_payment(uuid, boolean, text),
    admin_subscription_receipt(uuid) from public, anon;
  grant execute on function admin_set_manual_pay(jsonb), admin_manual_pay(), admin_confirm_payment(uuid, boolean, text),
    admin_subscription_receipt(uuid) to authenticated;
end $$;
