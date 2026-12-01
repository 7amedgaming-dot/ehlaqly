-- Phase 09, second part (master plan R15.6, R15.7):
--
-- Returns (R15.7): a full or partial return is a return invoice (credit note): receipts.kind = 'return',
-- return_of = the sale, every line and the total negative, its own number from the same sequence. So every report
-- that sums invoices nets the return out on the day it happened, and the sale itself is never changed.
-- The refund leaves the money account of the method picked (a 'refund' ledger row). Good items go back to stock
-- (each line says if it does); damaged ones don't. A line can't be returned more than it was sold, across returns.
-- An unpaid credit (آجل) sale can't be returned: void it, or collect it first.
-- A sale with a live return can't be voided (void the return first), so stock and money are never counted twice.
-- Voiding a return invoice takes its items back out of stock and voids its refund (pos_void handles negative lines).
--
-- Edits (R15.6): pos_edit voids the sale with the reason («تعديل: …») and writes the corrected invoice in the same
-- transaction (pos_sell), linked by receipts.replaces. The original stays readable, with who and when.
--
-- Who: the owner and a manager on any day; other roles with «pos» only on the sale's day (as pos_void).

alter table receipts add column if not exists kind text not null default 'sale' check (kind in ('sale', 'return'));
alter table receipts add column if not exists return_of uuid references receipts (id);
alter table receipts add column if not exists replaces uuid references receipts (id);
alter table receipts drop constraint if exists receipts_total_check;
alter table receipts add constraint receipts_total_check check ((kind = 'sale' and total >= 0) or (kind = 'return' and total <= 0));
create index if not exists receipts_return_of on receipts (return_of) where return_of is not null;

alter table acc_ledger drop constraint if exists acc_ledger_kind_check;
alter table acc_ledger add constraint acc_ledger_kind_check
  check (kind in ('sale', 'expense', 'transfer', 'supplier_payment', 'staff_payout', 'opening', 'adjust', 'refund'));
alter table stock_moves drop constraint if exists stock_moves_reason_check;
alter table stock_moves add constraint stock_moves_reason_check
  check (reason in ('restock', 'adjust', 'sale', 'void', 'purchase', 'purchase_void', 'return'));

/** Internal: may the caller change this invoice (return, edit)? Owner / manager any day; «pos» roles that day. */
create or replace function pos_may_change(r receipts) returns void
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_shop_perm(r.shop_id, 'pos');
  if shop_role(r.shop_id) not in ('owner', 'admin', 'manager')
     and (r.created_at at time zone 'Africa/Cairo')::date <> (now() at time zone 'Africa/Cairo')::date then
    raise exception 'صاحب المحل أو المدير بس اللي يغيّر فاتورة يوم فات.' using errcode = 'P0001';
  end if;
end $$;

/**
 * A return (R15.7). p_lines: [{i: the sale line's index (0-based), qty, restock: true / false}].
 * The refund per line is its share of the sale's total after the discount.
 */
create or replace function pos_return(p_receipt uuid, p_lines jsonb, p_pay text default null, p_reason text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare r receipts; ret receipts; s shops; it jsonb; ln jsonb; q int; sold int; back int; idx int; amt int; sub int := 0;
        clean jsonb := '[]'::jsonb; pay text; no_ int; i shop_items; ratio numeric;
begin
  select * into r from receipts where id = p_receipt;
  if r.id is null then raise exception 'الفاتورة دي مش موجودة.' using errcode = 'P0001'; end if;
  perform pos_may_change(r);
  select * into s from shops where id = r.shop_id for update;   -- one change at a time per shop
  select * into r from receipts where id = p_receipt for update;
  if r.kind <> 'sale' then raise exception 'دي فاتورة مرتجع أصلًا.' using errcode = 'P0001'; end if;
  if r.voided_at is not null then raise exception 'الفاتورة دي اتلغت.' using errcode = 'P0001'; end if;
  if r.pay_method = 'credit' and r.credit_paid_at is null then
    raise exception 'الفاتورة دي آجل ولسه ما اتحصّلتش: الغيها، أو حصّلها الأول.' using errcode = 'P0001';
  end if;
  if length(trim(coalesce(p_reason, ''))) < 2 then raise exception 'اكتب سبب المرتجع.' using errcode = 'P0001'; end if;
  pay := coalesce(p_pay, case when r.pay_method in ('split', 'credit') then null else r.pay_method end,
                  case when r.pay_method = 'credit' then r.credit_paid_method end);
  if coalesce(pay, '') not in ('cash', 'card', 'wallet', 'vodafone_cash', 'instapay', 'other') then
    raise exception 'اختار هترجّع الفلوس بإيه.' using errcode = 'P0001';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'اختار اللي هيترجع.' using errcode = 'P0001';
  end if;
  ratio := case when r.total + r.discount > 0 then r.total::numeric / (r.total + r.discount) else 0 end;

  for it in select * from jsonb_array_elements(p_lines) loop
    if coalesce(it->>'i', '') !~ '^[0-9]{1,2}$' or coalesce(it->>'qty', '') !~ '^[0-9]{1,2}$' then
      raise exception 'المرتجع مش مظبوط.' using errcode = 'P0001';
    end if;
    idx := (it->>'i')::int; q := (it->>'qty')::int;
    if q = 0 then continue; end if;
    ln := r.items -> idx;
    if ln is null then raise exception 'السطر ده مش في الفاتورة.' using errcode = 'P0001'; end if;
    sold := coalesce((ln->>'qty')::int, 1);
    select coalesce(sum(-(l->>'qty')::int), 0) into back
      from receipts x, jsonb_array_elements(x.items) l
      where x.return_of = r.id and x.voided_at is null and (l->>'i')::int = idx;
    if q > sold - back then
      raise exception '«%»: اتباع % واترجع منه % قبل كده.', ln->>'name', sold, back using errcode = 'P0001';
    end if;
    amt := round(line_total(ln)::numeric * q / sold * ratio)::int;
    ln := jsonb_build_object('kind', line_kind(ln), 'key', ln->'key', 'item_id', ln->'item_id', 'name', ln->>'name',
                             'price', (ln->>'price')::int, 'qty', -q, 'total', -amt, 'i', idx,
                             'restock', coalesce((it->>'restock')::boolean, false));
    if line_kind(ln) in ('product', 'drink') and coalesce((it->>'restock')::boolean, false) and ln->>'item_id' is not null then
      update shop_items set stock = stock + q where id = (ln->>'item_id')::uuid and shop_id = r.shop_id and track_stock returning * into i;
      if i.id is not null then ln := ln || jsonb_build_object('stock_after', i.stock); end if;
      i := null;
    end if;
    clean := clean || jsonb_build_array(ln);
    sub := sub + amt;
  end loop;
  if jsonb_array_length(clean) = 0 then raise exception 'اختار اللي هيترجع.' using errcode = 'P0001'; end if;

  update shops set next_receipt_no = next_receipt_no + 1 where id = r.shop_id returning next_receipt_no - 1 into no_;
  insert into receipts (shop_id, no, barber, customer_name, customer_phone, source, items, discount, total, pay_method,
                        note, created_by, customer_id, kind, return_of)
  values (r.shop_id, no_, r.barber, r.customer_name, r.customer_phone, r.source, clean, 0, -sub, pay,
          left('مرتجع من فاتورة #' || r.no || ': ' || trim(p_reason), 200), auth.uid(), r.customer_id, 'return', r.id)
  returning * into ret;

  insert into stock_moves (shop_id, item_id, delta, reason, receipt_id, stock_after, created_by)
  select r.shop_id, (l->>'item_id')::uuid, -(l->>'qty')::int, 'return', ret.id, (l->>'stock_after')::int, auth.uid()
  from jsonb_array_elements(clean) l where l->>'stock_after' is not null;

  return to_jsonb(ret) || jsonb_build_object('shop_name', s.name, 'shop_area', s.area);
end $$;

/** Edit an invoice (R15.6): the original is voided with the reason and kept; the corrected one replaces it. */
create or replace function pos_edit(p_receipt uuid, p_key text, p_lines jsonb, p_discount int default 0, p_pay text default 'cash',
                                    p_reason text default '', p_payments jsonb default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r receipts; res jsonb;
begin
  select * into r from receipts where id = p_receipt;
  if r.id is null then raise exception 'الفاتورة دي مش موجودة.' using errcode = 'P0001'; end if;
  perform pos_may_change(r);
  if r.kind <> 'sale' then raise exception 'فاتورة المرتجع مبتتعدلش. الغيها واعمل مرتجع جديد.' using errcode = 'P0001'; end if;
  if r.voided_at is not null then raise exception 'الفاتورة دي اتلغت.' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_reason, ''))) < 2 then raise exception 'اكتب سبب التعديل.' using errcode = 'P0001'; end if;
  if r.pay_method = 'credit' and r.credit_paid_at is not null then
    raise exception 'الآجل ده اتحصّل خلاص. لو فيه حاجة اترجعت، اعمل مرتجع.' using errcode = 'P0001';
  end if;
  if exists (select 1 from receipts x where x.return_of = r.id and x.voided_at is null) then
    raise exception 'الفاتورة دي عليها مرتجع، فمبتتعدلش.' using errcode = 'P0001';
  end if;
  perform pos_void(r.id, left('تعديل: ' || trim(p_reason), 100));
  res := pos_sell(r.shop_id, p_key, p_lines, p_discount, p_pay, r.customer_id, r.customer_name, r.customer_phone,
                  r.source, r.ticket_id, r.barber, left('بدل فاتورة #' || r.no, 200), p_payments);
  update receipts set replaces = r.id where id = (res->>'id')::uuid;
  return res || jsonb_build_object('replaces', r.id, 'replaces_no', r.no);
end $$;

-- live version: 20261204000000_pos; the manager may void an older invoice too (R26.1); a sale with a live return can't be voided; a return invoice's refund and stock go back
create or replace function pos_void(p_receipt uuid, p_reason text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare r receipts; l jsonb; i shop_items;
begin
  select * into r from receipts where id = p_receipt;
  if r.id is null then raise exception 'الفاتورة دي مش موجودة.' using errcode = 'P0001'; end if;
  perform require_staff(r.shop_id);
  if shop_role(r.shop_id) not in ('owner', 'admin', 'manager')
     and (r.created_at at time zone 'Africa/Cairo')::date <> (now() at time zone 'Africa/Cairo')::date then
    raise exception 'صاحب المحل أو المدير بس اللي يلغي فاتورة يوم فات.' using errcode = 'P0001';
  end if;
  perform 1 from shops where id = r.shop_id for update;
  select * into r from receipts where id = p_receipt for update;
  if r.voided_at is not null then return to_jsonb(r); end if;
  if exists (select 1 from receipts x where x.return_of = r.id and x.voided_at is null) then
    raise exception 'الفاتورة دي عليها مرتجع. الغي المرتجع الأول.' using errcode = 'P0001';
  end if;
  for l in select * from jsonb_array_elements(r.items) loop
    if l->>'kind' in ('product', 'drink') and l->>'stock_after' is not null then
      -- a sale line puts its qty back; a return line (negative qty) takes it out again
      update shop_items set stock = greatest(stock + (l->>'qty')::int, 0) where id = (l->>'item_id')::uuid and track_stock returning * into i;
      if i.id is not null then
        insert into stock_moves (shop_id, item_id, delta, reason, receipt_id, stock_after, created_by)
        values (r.shop_id, i.id, (l->>'qty')::int, 'void', r.id, i.stock, auth.uid());
      end if;
      i := null;
    end if;
  end loop;
  update receipts set voided_at = now(), voided_by = auth.uid(), void_reason = left(trim(coalesce(p_reason, '')), 100)
  where id = p_receipt returning * into r;
  return to_jsonb(r);
end $$;

-- live version: 20261212000153_pos_split_and_credit; a return invoice takes its refund out of the account
create or replace function acc_on_receipt() returns trigger
language plpgsql security definer set search_path = public as $$
declare pp jsonb;
begin
  if tg_op = 'INSERT' then
    perform acc_ensure(new.shop_id);
    if new.kind = 'return' and new.total < 0 then
      insert into acc_ledger (shop_id, at, kind, amount, from_account, receipt_id, note, created_by)
      values (new.shop_id, new.created_at, 'refund', -new.total, acc_account_for(new.shop_id, new.pay_method), new.id,
              'مرتجع #' || new.no, new.created_by);
    elsif new.total > 0 and new.pay_method = 'split' and new.payments is not null then
      for pp in select * from jsonb_array_elements(new.payments) loop
        insert into acc_ledger (shop_id, at, kind, amount, to_account, receipt_id, note, created_by)
        values (new.shop_id, new.created_at, 'sale', (pp->>'amount')::int, acc_account_for(new.shop_id, pp->>'method'), new.id,
                'فاتورة #' || new.no || ' (جزء)', new.created_by);
      end loop;
    elsif new.total > 0 and new.pay_method <> 'credit' then
      insert into acc_ledger (shop_id, at, kind, amount, to_account, receipt_id, note, created_by)
      values (new.shop_id, new.created_at, 'sale', new.total, acc_account_for(new.shop_id, new.pay_method), new.id, 'فاتورة #' || new.no, new.created_by);
    end if;
  elsif new.voided_at is not null and old.voided_at is null then
    update acc_ledger set voided_at = new.voided_at, voided_by = new.voided_by, void_reason = 'الفاتورة اتلغت'
      where receipt_id = new.id and voided_at is null;
  end if;
  return new;
end $$;

do $$
begin
  revoke all on function pos_may_change(receipts) from public;
  revoke all on function pos_return(uuid, jsonb, text, text), pos_edit(uuid, text, jsonb, int, text, text, jsonb) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function pos_may_change(receipts) from anon;
    revoke all on function pos_return(uuid, jsonb, text, text), pos_edit(uuid, text, jsonb, int, text, text, jsonb) from anon;
  end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    revoke all on function pos_may_change(receipts) from authenticated;
    grant execute on function pos_return(uuid, jsonb, text, text), pos_edit(uuid, text, jsonb, int, text, text, jsonb) to authenticated;
  end if;
end $$;
