-- phase 12 part 6: payment history, printable plan invoices, the invoice e-mailed to the owner,
-- and manual refunds that are logged (R19.11).
--
-- Invoice numbers: a paid plan invoice gets the next number once, in the order it was paid; it never changes.
-- Refunds: احلقلي sends the money back by hand (Vodafone Cash, InstaPay, bank, cash), then a payments admin
--   logs it here with the amount, how, the transfer reference and the reason. The total refunded can never pass
--   what the invoice was paid. A refund row can never be changed or deleted, and every one is in the platform
--   audit log. Logging a refund does not end the paid period by itself.
-- E-mail: the existing payment mail queue also sends the owner the paid invoice («receipt») and each refund
--   («refund»), to the owner's real e-mail (a linked recovery e-mail, or the sign-in e-mail when it is not a
--   phone sign-in). An owner with no real e-mail gets the in-app notification only.

-- Invoice numbers ---------------------------------------------------------------------------------------
create sequence if not exists invoice_number_seq;
alter table invoices add column if not exists number bigint unique;

do $$
declare r record;
begin
  for r in select id from invoices where status = 'paid' and number is null order by coalesce(settled_at, created_at), id loop
    update invoices set number = nextval('invoice_number_seq') where id = r.id;
  end loop;
end $$;

create or replace function invoice_number_assign() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'paid' and new.number is null then new.number := nextval('invoice_number_seq'); end if;
  if tg_op = 'UPDATE' and old.number is not null and new.number is distinct from old.number then
    raise exception 'رقم الفاتورة مبيتغيرش.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists invoice_number_assign on invoices;
create trigger invoice_number_assign before insert or update on invoices
  for each row execute function invoice_number_assign();

-- Refunds ----------------------------------------------------------------------------------------------
create table if not exists plan_refunds (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references invoices (id) on delete cascade,
  egp int not null check (egp > 0),
  method text not null check (method in ('vodafone_cash', 'instapay', 'bank', 'cash')),
  ref text check (ref is null or length(ref) between 1 and 80),
  reason text not null check (length(reason) between 3 and 200),
  refunded_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists plan_refunds_invoice on plan_refunds (invoice_id, created_at);
alter table plan_refunds enable row level security;   -- no policies: read through plan_payment_history / plan_invoice
revoke all on plan_refunds from public, anon, authenticated;

create or replace function plan_refunds_locked() returns trigger
language plpgsql set search_path = public as $$
begin
  -- the invoice itself is gone (its shop was removed by the database owner): let the cascade through
  if tg_op = 'DELETE' and not exists (select 1 from invoices where id = old.invoice_id) then return old; end if;
  raise exception 'الاسترداد اللي اتسجل مبيتعدلش ومبيتمسحش.' using errcode = 'P0001';
end $$;
drop trigger if exists plan_refunds_locked on plan_refunds;
create trigger plan_refunds_locked before update or delete on plan_refunds
  for each row execute function plan_refunds_locked();
drop trigger if exists platform_audit on plan_refunds;
create trigger platform_audit after insert or update or delete on plan_refunds
  for each row execute function platform_audit_row('always', 'id');

/** Internal: total refunded on one invoice. */
create or replace function invoice_refunded(p_invoice uuid) returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(egp), 0)::int from plan_refunds where invoice_id = p_invoice
$$;

/** Internal: the account's real e-mail for mail, or null (phone sign-ins have a made-up address). */
create or replace function account_email(p_user uuid) returns text
language sql stable security definer set search_path = public, auth as $$
  select coalesce(
    (select e.email from recovery_emails e where e.user_id = p_user),
    (select lower(to_jsonb(u) ->> 'email') from auth.users u
      where u.id = p_user and coalesce(to_jsonb(u) ->> 'email', '') <> ''
        and lower(to_jsonb(u) ->> 'email') !~ '@(phone|demo)\.ehlaqly\.app$'))
$$;

-- The mail queue: two owner events, and one row per refund ------------------------------------------------
alter table subscription_payment_emails drop constraint if exists subscription_payment_emails_event_check;
alter table subscription_payment_emails add constraint subscription_payment_emails_event_check
  check (event in ('submitted', 'paid', 'failed', 'receipt', 'refund'));
alter table subscription_payment_emails add column if not exists refund_id uuid references plan_refunds (id) on delete cascade;
alter table subscription_payment_emails drop constraint if exists subscription_payment_emails_invoice_id_event_key;
create unique index if not exists subscription_payment_emails_once
  on subscription_payment_emails (invoice_id, event, coalesce(refund_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- live version: 20261212000121_transfer_receipts.sql; now also the owner's invoice when a transfer is paid
create or replace function subscription_payment_email_event() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.provider not in ('vodafone_cash', 'instapay') or new.submitted_at is null then return new; end if;
  if old.submitted_at is null then
    insert into subscription_payment_emails(invoice_id, event) values (new.id, 'submitted') on conflict do nothing;
  end if;
  if new.status in ('paid', 'failed') and new.status is distinct from old.status then
    insert into subscription_payment_emails(invoice_id, event) values (new.id, new.status) on conflict do nothing;
    if new.status = 'paid' then
      insert into subscription_payment_emails(invoice_id, event) values (new.id, 'receipt') on conflict do nothing;
    end if;
  end if;
  return new;
end $$;

-- live version: 20261212000121_transfer_receipts.sql; adds who it goes to (owner events), the invoice number,
-- the paid period and the refund
create or replace function claim_subscription_payment_emails() returns jsonb
language sql security definer set search_path = public as $$
  with candidates as (
    select id from subscription_payment_emails where sent_at is null and retry_at <= now()
    order by retry_at, created_at, id limit 12 for update skip locked
  ), claimed as (
    update subscription_payment_emails q set attempts = q.attempts + 1, retry_at = now() + interval '5 minutes'
    from candidates c where q.id = c.id returning q.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'attempt', c.attempts, 'event', c.event,
    'invoice', i.id, 'shop', s.name, 'plan', p.name, 'method', i.provider, 'amount', i.egp, 'at', c.created_at,
    'number', i.number, 'cycle', i.cycle, 'period_start', i.period_start, 'period_end', i.period_end,
    'to', case when c.event in ('receipt', 'refund') then account_email(s.owner_id) end,
    'refund', case when r.id is not null then jsonb_build_object('egp', r.egp, 'method', r.method, 'reason', r.reason,
                                                                  'total', invoice_refunded(i.id)) end)), '[]'::jsonb)
  from claimed c join invoices i on i.id = c.invoice_id join shops s on s.id = i.shop_id join plans p on p.key = i.plan
  left join plan_refunds r on r.id = c.refund_id
$$;

-- Admin: log a refund ----------------------------------------------------------------------------------
create or replace function admin_refund_payment(p_invoice uuid, p_egp int, p_method text, p_ref text, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare inv invoices; sid uuid; done int; rf plan_refunds; why text := left(trim(coalesce(p_reason, '')), 200);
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
  insert into plan_refunds (invoice_id, egp, method, ref, reason, refunded_by)
  values (inv.id, p_egp, p_method, nullif(left(trim(coalesce(p_ref, '')), 80), ''), why, auth.uid())
  returning * into rf;
  insert into subscription_payment_emails (invoice_id, event, refund_id) values (inv.id, 'refund', rf.id);
  perform notify_user((select owner_id from shops where id = inv.shop_id), inv.shop_id, 'info', 'رجّعنالك فلوس',
    format('رجعلك %s جنيه من فاتورة الاشتراك رقم %s. السبب: %s', p_egp, inv.number, why));
  return jsonb_build_object('id', rf.id, 'egp', rf.egp, 'refunded', done + p_egp, 'left', inv.egp - done - p_egp);
end $$;

-- Owner: payment history and one invoice -----------------------------------------------------------------
/** The shop's plan payments, newest first: paid, refused, and the one under review. p_before pages back. */
create or replace function plan_payment_history(p_shop uuid, p_before timestamptz default null, p_limit int default 20) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare lim int := least(greatest(coalesce(p_limit, 20), 1), 50);
begin
  perform require_owner(p_shop);
  return (
    with page as (
      select i.created_at, jsonb_build_object('id', i.id, 'number', i.number, 'plan', i.plan, 'plan_name', p.name, 'cycle', i.cycle,
               'egp', i.egp, 'provider', i.provider, 'status', i.status, 'plan_change', i.plan_change,
               'created_at', i.created_at, 'settled_at', i.settled_at, 'period_start', i.period_start, 'period_end', i.period_end,
               'reject_reason', i.reject_reason, 'refunded', invoice_refunded(i.id)) as x
      from invoices i join plans p on p.key = i.plan
      where i.shop_id = p_shop and (i.status in ('paid', 'failed') or (i.status = 'pending' and i.submitted_at is not null))
        and (p_before is null or i.created_at < p_before)
      order by i.created_at desc limit lim + 1)
    select jsonb_build_object(
      'items', coalesce((select jsonb_agg(x order by created_at desc) from (select * from page order by created_at desc limit lim) a), '[]'::jsonb),
      'more', (select count(*) from page) > lim));
end $$;

/** One paid plan invoice, for printing or saving as PDF: the shop owner, or a payments admin. */
create or replace function plan_invoice(p_invoice uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare inv invoices; s shops; p plans;
begin
  select * into inv from invoices where id = p_invoice;
  if inv.id is null then raise exception 'الفاتورة دي مش موجودة.' using errcode = 'P0001'; end if;
  if not platform_can('payments') then perform require_owner(inv.shop_id); end if;
  if inv.status <> 'paid' then raise exception 'الفاتورة بتطلع بعد ما الدفعة تتأكد.' using errcode = 'P0001'; end if;
  select * into s from shops where id = inv.shop_id;
  select * into p from plans where key = inv.plan;
  return jsonb_build_object(
    'id', inv.id, 'number', inv.number, 'status', inv.status, 'created_at', inv.created_at, 'settled_at', inv.settled_at,
    'plan', inv.plan, 'plan_name', p.name, 'plan_name_en', p.name_en, 'cycle', inv.cycle, 'plan_change', inv.plan_change,
    'period_start', inv.period_start, 'period_end', inv.period_end,
    'egp', inv.egp, 'discount_pct', inv.discount_pct, 'coupon', inv.coupon, 'coupon_pct', inv.coupon_pct,
    'coupon_amount', inv.coupon_amount, 'free_months', inv.free_months, 'ref_credits', inv.ref_credits,
    'provider', inv.provider, 'payer_ref', inv.payer_ref,
    'shop', jsonb_build_object('name', s.name, 'area', s.area,
                               'owner', (select full_name from profiles where id = s.owner_id)),
    'refunds', coalesce((select jsonb_agg(jsonb_build_object('egp', r.egp, 'method', r.method, 'ref', r.ref,
                                                             'reason', r.reason, 'at', r.created_at) order by r.created_at)
                         from plan_refunds r where r.invoice_id = inv.id), '[]'::jsonb),
    'refunded', invoice_refunded(inv.id));
end $$;

-- live version: 20261212000221_platform_roles_mfa_audit.sql; adds the invoice number and the refunds
create or replace function admin_payment_history(p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('payments') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x order by x->>'at' desc) from (
    select jsonb_build_object('id', i.id, 'shop', s.name, 'plan', p.name, 'cycle', i.cycle, 'egp', i.egp, 'method', i.provider,
             'status', i.status, 'has_receipt', exists (select 1 from subscription_transfer_receipts r where r.invoice_id = i.id), 'payer', i.payer, 'ref', i.payer_ref, 'reason', i.reject_reason, 'at', coalesce(i.settled_at, i.created_at),
             'number', i.number, 'refunded', invoice_refunded(i.id)) as x
    from invoices i join shops s on s.id = i.shop_id join plans p on p.key = i.plan
    where i.status in ('paid', 'failed')
    order by coalesce(i.settled_at, i.created_at) desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) y), '[]'::jsonb);
end $$;

do $$
begin
  revoke all on function invoice_number_assign(), plan_refunds_locked(), invoice_refunded(uuid), account_email(uuid)
    from public, anon, authenticated;
  revoke all on function subscription_payment_email_event(), claim_subscription_payment_emails() from public, anon, authenticated;
  grant execute on function claim_subscription_payment_emails() to service_role;
  revoke all on function admin_refund_payment(uuid, int, text, text, text), plan_payment_history(uuid, timestamptz, int),
    plan_invoice(uuid), admin_payment_history(int) from public, anon;
  grant execute on function admin_refund_payment(uuid, int, text, text, text), plan_payment_history(uuid, timestamptz, int),
    plan_invoice(uuid), admin_payment_history(int) to authenticated;
end $$;
