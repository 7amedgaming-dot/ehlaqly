-- 2.0 plan §7–§10: manual plan payments (Vodafone Cash / InstaPay) reviewed by the team.
-- Most of it was already live: the transfer picture (121), one picture / one reference per order (150), seven
-- temporary days once per shop that a refusal closes (212), and confirm / refuse (233). This adds:
--   * invoices.pay_to: the receiving number and name as they were when the owner sent the transfer, so a later
--     change of احلقلي's numbers never changes what an old order says.
--   * «ابعت صورة أوضح»: the team sends an order back to the owner without refusing it (admin_payment_resubmit).
--     The temporary days are not given again (they are once per shop).
--   * an internal note on an order (admin_payment_note), never shown to the shop.
--   * ending the temporary days early with a reason (admin_end_temp).
--   * the review list shows the snapshot, the temporary days left, the shop's earlier payments and signs of reuse;
--     admin_payment_summary gives the counters at the top.
--   * plan_status gives the owner the end of the temporary days, and never the internal note.

alter table invoices add column if not exists pay_to jsonb,
  add column if not exists admin_note text check (admin_note is null or length(admin_note) <= 500),
  add column if not exists resubmit_reason text check (resubmit_reason is null or length(resubmit_reason) <= 200);

/** Keeps a copy of where the money was sent, when the owner sends the transfer for review. */
create or replace function invoice_pay_to_snapshot() returns trigger
language plpgsql security definer set search_path = public as $$
declare t jsonb := pay_targets();
begin
  if new.submitted_at is not null and old.submitted_at is null and new.provider in ('vodafone_cash', 'instapay') then
    new.pay_to := jsonb_strip_nulls(jsonb_build_object(
      'number', case new.provider when 'vodafone_cash' then t ->> 'vodafone' else t ->> 'instapay' end,
      'link', case when new.provider = 'instapay' then t ->> 'instapay_link' end,
      'name', t ->> 'name'));
    new.resubmit_reason := null;
  end if;
  return new;
end $$;

drop trigger if exists invoices_pay_to_snapshot on invoices;
create trigger invoices_pay_to_snapshot before update of submitted_at on invoices
  for each row execute function invoice_pay_to_snapshot();

/** «ابعت صورة أوضح»: the order goes back to the owner to send the transfer again; it stays open. */
create or replace function admin_payment_resubmit(p_invoice uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare inv invoices; sid uuid; why text := nullif(left(btrim(coalesce(p_reason, '')), 200), '');
begin
  if not platform_can('payments') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if why is null then raise exception 'اكتب المطلوب من الحلاق.' using errcode = 'P0001'; end if;
  select shop_id into sid from invoices where id = p_invoice;
  perform 1 from shops where id = sid for update;
  select * into inv from invoices where id = p_invoice for update;
  if inv.id is null or inv.status <> 'pending' then raise exception 'الدفعة دي اتراجعت قبل كده.' using errcode = 'P0001'; end if;
  if inv.submitted_at is null or inv.provider not in ('vodafone_cash', 'instapay') then
    raise exception 'الحلاق لسه ما بعتش التحويل للمراجعة.' using errcode = 'P0001';
  end if;
  delete from subscription_transfer_receipts where invoice_id = inv.id;
  update invoices set submitted_at = null, payer = null, payer_ref = null, pay_to = null where id = inv.id;
  update invoices set resubmit_reason = why where id = inv.id;
  perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'warn', 'ابعت صورة التحويل تاني', why);
end $$;

/** An internal note on an order, for the team only. */
create or replace function admin_payment_note(p_invoice uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('payments') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  update invoices set admin_note = nullif(left(btrim(coalesce(p_note, '')), 500), '') where id = p_invoice;
  if not found then raise exception 'الطلب ده مش موجود.' using errcode = 'P0001'; end if;
end $$;

/** Ends a shop's temporary days now (they are not given again). */
create or replace function admin_end_temp(p_shop uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare why text := nullif(left(btrim(coalesce(p_reason, '')), 200), '');
begin
  if not platform_can('payments') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if why is null then raise exception 'اكتب السبب.' using errcode = 'P0001'; end if;
  update subscriptions set temp_until = now(), updated_at = now() where shop_id = p_shop and temp_until > now();
  if not found then raise exception 'المحل ده مش مفتوح مؤقتًا.' using errcode = 'P0001'; end if;
  perform notify_user((select owner_id from shops where id = p_shop), p_shop, 'warn', 'الفتح المؤقت اتقفل', why);
end $$;

/** Orders waiting for the team, with what is needed to check them. */
create or replace function admin_pending_payments() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('payments') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'shop_id', s.id, 'shop', s.name, 'owner', pr.full_name,
                     'owner_phone', pr.phone, 'plan', p.name, 'cycle', i.cycle,
                     'egp', i.egp, 'method', i.provider, 'payer', i.payer, 'ref', i.payer_ref, 'submitted_at', i.submitted_at,
                     'pay_to', i.pay_to, 'note', i.admin_note,
                     'has_receipt', exists (select 1 from subscription_transfer_receipts r where r.invoice_id = i.id),
                     'temp_until', case when su.temp_invoice = i.id and su.temp_until > now() then su.temp_until end,
                     'paid_before', (select count(*) from invoices o where o.shop_id = i.shop_id and o.status = 'paid'),
                     'refused_before', (select count(*) from invoices o where o.shop_id = i.shop_id and o.status = 'failed'),
                     -- the same picture on a refused order, or the same sender paying for another shop: worth a second look
                     'same_receipt_refused', exists (select 1 from subscription_transfer_receipts r
                         join subscription_transfer_receipts r2 on r2.sha256 = r.sha256 and r2.invoice_id <> r.invoice_id
                         where r.invoice_id = i.id),
                     'payer_other_shops', (select count(distinct o.shop_id) from invoices o
                         where o.payer = i.payer and o.shop_id <> i.shop_id and o.status in ('pending', 'paid')))
                   order by i.submitted_at)
                   from invoices i join shops s on s.id = i.shop_id join plans p on p.key = i.plan
                   left join profiles pr on pr.id = s.owner_id left join subscriptions su on su.shop_id = i.shop_id
                   where i.status = 'pending' and i.submitted_at is not null), '[]'::jsonb);
end $$;

/** The counters at the top of «مراجعة المدفوعات». */
create or replace function admin_payment_summary() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare m timestamptz := date_trunc('month', now() at time zone 'Africa/Cairo') at time zone 'Africa/Cairo';
begin
  if not platform_can('payments') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'waiting', (select count(*) from invoices where status = 'pending' and submitted_at is not null and provider in ('vodafone_cash', 'instapay')),
    'new_today', (select count(*) from invoices where status = 'pending' and submitted_at >= now() - interval '24 hours'
                    and provider in ('vodafone_cash', 'instapay')),
    'resubmit', (select count(*) from invoices where status = 'pending' and submitted_at is null and resubmit_reason is not null),
    'temp_active', (select count(*) from subscriptions where temp_until > now()),
    'temp_ending', (select count(*) from subscriptions where temp_until > now() and temp_until < now() + interval '48 hours'),
    'paid_month', (select count(*) from invoices where status = 'paid' and settled_at >= m and provider in ('vodafone_cash', 'instapay')),
    'paid_month_egp', (select coalesce(sum(egp), 0) from invoices where status = 'paid' and settled_at >= m
                         and provider in ('vodafone_cash', 'instapay')),
    'refused_month', (select count(*) from invoices where status = 'failed' and settled_at >= m and provider in ('vodafone_cash', 'instapay')));
end $$;

-- live version: 20261212000233_prorated_plan_changes.sql; adds temp_until, never sends the internal note
create or replace function plan_status(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s subscriptions; tu timestamptz;
begin
  perform require_owner(p_shop);
  s := effective_subscription(p_shop, now());
  select temp_until into tu from subscriptions where shop_id = p_shop and temp_until > now();
  return jsonb_build_object(
    'state', sub_state(p_shop),
    'sub', case when s.shop_id is not null then jsonb_build_object('plan', s.plan, 'cycle', s.cycle,
      'status', s.status, 'trial_ends_at', s.trial_ends_at, 'period_end', s.period_end, 'temp_until', tu) end,
    'scheduled', (select jsonb_build_object('plan', i.plan, 'cycle', i.cycle, 'effective_at', i.period_start)
      from invoices i where i.id = s.next_plan_invoice),
    'pending', (select (to_jsonb(i) - 'admin_note') || jsonb_build_object('plan_name', p.name) from invoices i join plans p on p.key = i.plan
                where i.shop_id = p_shop and i.status = 'pending' order by i.created_at desc limit 1),
    'last', (select jsonb_agg(x order by x->>'created_at' desc) from (
               select (to_jsonb(i) - 'admin_note') || jsonb_build_object('plan_name', p.name) as x from invoices i join plans p on p.key = i.plan
               where i.shop_id = p_shop and i.status in ('paid', 'failed') order by i.created_at desc limit 5) y),
    'targets', pay_targets());
end $$;

-- The internal note is for the team only: an owner may read their invoices (RLS invoices_read), so the browser
-- roles get every column of invoices except admin_note.
do $$
declare cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into cols
    from information_schema.columns where table_schema = 'public' and table_name = 'invoices' and column_name <> 'admin_note';
  revoke select on invoices from anon, authenticated;
  execute format('grant select (%s) on invoices to authenticated', cols);
end $$;

do $$ begin
  revoke all on function invoice_pay_to_snapshot() from public, anon, authenticated;
  revoke all on function admin_payment_resubmit(uuid, text), admin_payment_note(uuid, text), admin_end_temp(uuid, text),
    admin_payment_summary() from public, anon;
  grant execute on function admin_payment_resubmit(uuid, text), admin_payment_note(uuid, text), admin_end_temp(uuid, text),
    admin_payment_summary() to authenticated;
end $$;
