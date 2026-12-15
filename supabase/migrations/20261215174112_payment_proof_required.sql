-- Owner rule (2026-12-15): no plan-payment report reaches the team without a transfer screenshot.
-- 1. submit_subscription_transfer refuses a missing picture with hint 'proof_required'.
-- 2. A guard on invoices refuses marking a Vodafone Cash / InstaPay order as sent (submitted_at) unless its
--    transfer picture is stored, whatever function does it (plan_payment_sent, later code, a direct update).
--    The temporary activation fires only after that update, so it can't open a shop without the picture either.

create or replace function invoices_proof_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.submitted_at is not null and new.provider in ('vodafone_cash', 'instapay')
     and (tg_op = 'INSERT' or old.submitted_at is null)
     and not exists (select 1 from subscription_transfer_receipts where invoice_id = new.id) then
    raise exception 'صورة التحويل مطلوبة. ارفع سكرين شوت التحويل وابعت تاني.' using errcode = 'P0001', hint = 'proof_required';
  end if;
  return new;
end $$;

drop trigger if exists invoices_proof_guard on invoices;
create trigger invoices_proof_guard before insert or update of submitted_at on invoices
  for each row execute function invoices_proof_guard();

-- live version: 20261212000150_payment_receipt_once.sql; a missing picture says so with hint 'proof_required'
create or replace function submit_subscription_transfer(p_invoice uuid, p_payer text, p_ref text, p_mime text, p_image text)
returns void language plpgsql security definer set search_path = public as $$
declare inv invoices; ph text; img bytea; h bytea; ref text := nullif(left(trim(coalesce(p_ref, '')), 80), '');
begin
  select * into inv from invoices where id = p_invoice;
  if not found then raise exception 'الطلب ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(inv.shop_id);
  perform 1 from shops where id = inv.shop_id for update;
  select * into inv from invoices where id = p_invoice for update;
  if inv.status <> 'pending' or inv.provider not in ('vodafone_cash','instapay') then
    raise exception 'الطلب ده مش مفتوح للتحويل.' using errcode = 'P0001';
  end if;
  if inv.submitted_at is not null then return; end if;

  ph := translate(trim(coalesce(p_payer, '')), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
  ph := regexp_replace(ph, '[[:space:]-]', '', 'g');
  ph := regexp_replace(ph, '^(\+20|0020)', '0');
  if ph !~ '^01[0125][0-9]{8}$' then
    raise exception 'اكتب رقم الموبايل المصري اللي حوّلت منه.' using errcode = 'P0001';
  end if;
  if btrim(coalesce(p_image, '')) = '' then
    raise exception 'صورة التحويل مطلوبة. ارفع سكرين شوت التحويل وابعت تاني.' using errcode = 'P0001', hint = 'proof_required';
  end if;
  if length(p_image) > 1398104 or p_mime is null or p_mime not in ('image/jpeg', 'image/png') then
    raise exception 'ارفع صورة واضحة للتحويل بحجم لحد ١ ميجابايت.' using errcode = 'P0001';
  end if;
  begin
    img := decode(p_image, 'base64');
  exception when invalid_parameter_value then
    raise exception 'صورة التحويل مش مظبوطة.' using errcode = 'P0001';
  end;
  if octet_length(img) not between 8 and 1048576
    or (p_mime = 'image/jpeg' and substring(img from 1 for 3) <> decode('ffd8ff','hex'))
    or (p_mime = 'image/png' and substring(img from 1 for 8) <> decode('89504e470d0a1a0a','hex')) then
    raise exception 'صورة التحويل مش مظبوطة.' using errcode = 'P0001';
  end if;

  -- R19.5: one receipt, one order. Two owners sending the same picture at once wait for each other here.
  h := sha256(img);
  perform pg_advisory_xact_lock(hashtext('transfer-receipt:' || encode(h, 'hex')));
  if exists (select 1 from subscription_transfer_receipts r join invoices i on i.id = r.invoice_id
             where r.sha256 = h and i.id <> inv.id and i.status in ('pending', 'paid')) then
    raise exception 'صورة التحويل دي اتبعتت قبل كده لطلب تاني. ابعت صورة التحويل الجديد.' using errcode = 'P0001', hint = 'receipt_used';
  end if;
  if ref is not null then
    perform pg_advisory_xact_lock(hashtext('transfer-ref:' || lower(ref)));
    if exists (select 1 from invoices i where lower(i.payer_ref) = lower(ref) and i.id <> inv.id and i.status in ('pending', 'paid')
               and i.provider = inv.provider) then
      raise exception 'رقم العملية ده اتبعت قبل كده لطلب تاني.' using errcode = 'P0001', hint = 'receipt_used';
    end if;
  end if;

  insert into subscription_transfer_receipts(invoice_id, mime, image, sha256) values (inv.id, p_mime, img, h);
  perform plan_payment_sent(inv.id, ph, p_ref);
end $$;

revoke all on function invoices_proof_guard() from public, anon, authenticated;
-- the old payer + reference RPC stays closed to the browser (already revoked in 20261212000121)
revoke execute on function plan_payment_sent(uuid, text, text) from public, anon, authenticated;
revoke execute on function submit_subscription_transfer(uuid, text, text, text, text) from public, anon;
grant execute on function submit_subscription_transfer(uuid, text, text, text, text) to authenticated;
