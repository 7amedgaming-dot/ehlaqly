-- Admin OS 4.0 A4-04c: the ledger (20261214205326_platform_ledger.sql) now posts by itself, in the same
-- transaction as the money event, through AFTER triggers (no copy of settle_invoice or the refund function):
--   invoice paid with money (egp > 0, not a coupon)  → revenue: treasury + / revenue:subscriptions|branches -
--   plan refund                                       → refund:  contra_revenue:refunds + / treasury -
--   platform expense                                  → expense: expense:<category> + / treasury -
--   platform expense voided                           → reversal of that expense entry, with the void reason
-- Free, coupon, pending, failed and void invoices never post. Every entry has its source id, so a repeated
-- event (or this backfill run twice) never posts twice. Until the owner names the real treasuries and their
-- opening balances (docs/ADMIN_LEDGER_DESIGN.md §5) every treasury line goes to «unassigned».

create or replace function platform_ledger_on_invoice() returns trigger
language plpgsql security definer set search_path = public as $$
declare amt bigint := new.egp::bigint * 100;
begin
  if new.status <> 'paid' or (tg_op = 'UPDATE' and old.status = 'paid') or new.egp <= 0 or new.provider = 'coupon' then
    return null;
  end if;
  perform platform_ledger_post(
    (coalesce(new.settled_at, now()) at time zone 'Africa/Cairo')::date, 'revenue',
    jsonb_build_array(jsonb_build_object('account', 'treasury', 'treasury', 'unassigned', 'amount', amt),
                      jsonb_build_object('account', case when new.kind = 'branches' then 'revenue:branches' else 'revenue:subscriptions' end,
                                         'amount', -amt)),
    'invoice', new.id::text, null, format('فاتورة اشتراك %s · %s', coalesce(new.number::text, '-'), new.provider));
  return null;
end $$;
drop trigger if exists platform_ledger_on_invoice on invoices;
create trigger platform_ledger_on_invoice after insert or update of status on invoices
  for each row execute function platform_ledger_on_invoice();

create or replace function platform_ledger_on_refund() returns trigger
language plpgsql security definer set search_path = public as $$
declare amt bigint := new.egp::bigint * 100;
begin
  perform platform_ledger_post((new.created_at at time zone 'Africa/Cairo')::date, 'refund',
    jsonb_build_array(jsonb_build_object('account', 'contra_revenue:refunds', 'amount', amt),
                      jsonb_build_object('account', 'treasury', 'treasury', 'unassigned', 'amount', -amt)),
    'refund', new.id::text, null, format('استرداد · %s', new.method));
  return null;
end $$;
drop trigger if exists platform_ledger_on_refund on plan_refunds;
create trigger platform_ledger_on_refund after insert on plan_refunds
  for each row execute function platform_ledger_on_refund();

create or replace function platform_ledger_on_expense() returns trigger
language plpgsql security definer set search_path = public as $$
declare amt bigint := round(new.amount * 100)::bigint; orig uuid;
begin
  if tg_op = 'INSERT' then
    perform platform_ledger_post(new.day, 'expense',
      jsonb_build_array(jsonb_build_object('account', 'expense:' || new.category, 'amount', amt),
                        jsonb_build_object('account', 'treasury', 'treasury', 'unassigned', 'amount', -amt)),
      'expense', new.id::text, null, new.note);
    if new.voided_at is null then return null; end if;   -- backfill: a row already voided also gets its reversal
  elsif old.voided_at is not null or new.voided_at is null then
    return null;
  end if;
  select id into orig from platform_journal where source_type = 'expense' and source_id = new.id::text;
  perform platform_ledger_post((new.voided_at at time zone 'Africa/Cairo')::date, 'reversal',
    jsonb_build_array(jsonb_build_object('account', 'expense:' || new.category, 'amount', -amt),
                      jsonb_build_object('account', 'treasury', 'treasury', 'unassigned', 'amount', amt)),
    'expense_void', new.id::text, null, new.note, coalesce(new.void_reason, 'إلغاء مصروف قديم'), orig);
  return null;
end $$;
drop trigger if exists platform_ledger_on_expense on platform_expenses;
create trigger platform_ledger_on_expense after insert or update of voided_at on platform_expenses
  for each row execute function platform_ledger_on_expense();

do $$
declare f text;
begin
  foreach f in array array['platform_ledger_on_invoice()', 'platform_ledger_on_refund()', 'platform_ledger_on_expense()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f); end if;
  end loop;
end $$;

-- Backfill what was confirmed before this migration. Idempotent: each entry is keyed by its source id.
do $$
declare i invoices; r plan_refunds; e platform_expenses; amt bigint; orig uuid;
begin
  for i in select * from invoices where status = 'paid' and egp > 0 and provider <> 'coupon' order by coalesce(settled_at, created_at) loop
    amt := i.egp::bigint * 100;
    perform platform_ledger_post((coalesce(i.settled_at, i.created_at) at time zone 'Africa/Cairo')::date, 'revenue',
      jsonb_build_array(jsonb_build_object('account', 'treasury', 'treasury', 'unassigned', 'amount', amt),
                        jsonb_build_object('account', case when i.kind = 'branches' then 'revenue:branches' else 'revenue:subscriptions' end,
                                           'amount', -amt)),
      'invoice', i.id::text, null, format('فاتورة اشتراك %s · %s', coalesce(i.number::text, '-'), i.provider));
  end loop;
  for r in select * from plan_refunds order by created_at loop
    amt := r.egp::bigint * 100;
    perform platform_ledger_post((r.created_at at time zone 'Africa/Cairo')::date, 'refund',
      jsonb_build_array(jsonb_build_object('account', 'contra_revenue:refunds', 'amount', amt),
                        jsonb_build_object('account', 'treasury', 'treasury', 'unassigned', 'amount', -amt)),
      'refund', r.id::text, null, format('استرداد · %s', r.method));
  end loop;
  for e in select * from platform_expenses order by created_at loop
    amt := round(e.amount * 100)::bigint;
    orig := platform_ledger_post(e.day, 'expense',
      jsonb_build_array(jsonb_build_object('account', 'expense:' || e.category, 'amount', amt),
                        jsonb_build_object('account', 'treasury', 'treasury', 'unassigned', 'amount', -amt)),
      'expense', e.id::text, null, e.note);
    if e.voided_at is not null then
      perform platform_ledger_post((e.voided_at at time zone 'Africa/Cairo')::date, 'reversal',
        jsonb_build_array(jsonb_build_object('account', 'expense:' || e.category, 'amount', -amt),
                          jsonb_build_object('account', 'treasury', 'treasury', 'unassigned', 'amount', amt)),
        'expense_void', e.id::text, null, e.note, coalesce(e.void_reason, 'إلغاء مصروف قديم'), orig);
    end if;
  end loop;
end $$;
