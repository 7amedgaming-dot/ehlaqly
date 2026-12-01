-- One transfer receipt pays one order (master plan R19.5).
-- The same receipt picture, or the same transfer reference, can't be sent again for another order while the
-- first order is waiting for the team or was confirmed. An order the team refused frees its receipt again
-- (the owner may send the same transfer once more after a mistake).
-- The picture is compared by its SHA-256 (stored next to it; old rows are filled in here).

alter table subscription_transfer_receipts add column if not exists sha256 bytea;
update subscription_transfer_receipts set sha256 = sha256(image) where sha256 is null;
create index if not exists subscription_transfer_receipts_sha on subscription_transfer_receipts (sha256);
create index if not exists invoices_payer_ref on invoices (lower(payer_ref)) where payer_ref is not null;

-- live version: 20261212000121_transfer_receipts; refuses a receipt or reference already used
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
  if p_image is null or length(p_image) > 1398104 or p_mime is null or p_mime not in ('image/jpeg', 'image/png') then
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

revoke execute on function submit_subscription_transfer(uuid,text,text,text,text) from public, anon;
grant execute on function submit_subscription_transfer(uuid,text,text,text,text) to authenticated;
