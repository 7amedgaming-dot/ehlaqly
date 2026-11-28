-- transfer receipts
create table subscription_transfer_receipts (
  invoice_id uuid primary key references invoices(id) on delete cascade,
  mime text not null check (mime in ('image/jpeg', 'image/png')),
  image bytea not null check (octet_length(image) between 8 and 1048576)
);

create table subscription_payment_emails (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references invoices(id) on delete cascade,
  event text not null check (event in ('submitted','paid','failed')),
  created_at timestamptz not null default now(),
  retry_at timestamptz not null default now(),
  sent_at timestamptz,
  attempts int not null default 0,
  unique (invoice_id, event)
);

create index subscription_payment_email_queue on subscription_payment_emails(retry_at) where sent_at is null;
alter table subscription_transfer_receipts enable row level security;
alter table subscription_payment_emails enable row level security;
revoke all on subscription_transfer_receipts, subscription_payment_emails from public, anon, authenticated;

create function erase_shop_transfer_details() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from subscription_transfer_receipts r using invoices i
    where r.invoice_id = i.id and i.shop_id = new.id;
  update invoices set payer = null, payer_ref = null where shop_id = new.id;
  return new;
end $$;

create trigger erase_shop_transfer_details after update of deleted_at on shops
  for each row when (old.deleted_at is null and new.deleted_at is not null)
  execute function erase_shop_transfer_details();
revoke execute on function erase_shop_transfer_details() from public, anon, authenticated;

-- Only the receipt RPC can submit new transfers from a browser. Keep the internal notification flow.
revoke execute on function plan_payment_sent(uuid,text,text) from public, anon, authenticated;

create function submit_subscription_transfer(p_invoice uuid, p_payer text, p_ref text, p_mime text, p_image text)
returns void language plpgsql security definer set search_path = public as $$
declare inv invoices; ph text; img bytea;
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

  insert into subscription_transfer_receipts(invoice_id, mime, image) values (inv.id, p_mime, img);
  perform plan_payment_sent(inv.id, ph, p_ref);
end $$;

create function admin_subscription_receipt(p_invoice uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return (select jsonb_build_object('mime', mime, 'image', replace(encode(image, 'base64'), chr(10), ''))
    from subscription_transfer_receipts where invoice_id = p_invoice);
end $$;

create function subscription_payment_email_event() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.provider not in ('vodafone_cash', 'instapay') or new.submitted_at is null then return new; end if;
  if old.submitted_at is null then
    insert into subscription_payment_emails(invoice_id, event) values (new.id, 'submitted') on conflict do nothing;
  end if;
  if new.status in ('paid', 'failed') and new.status is distinct from old.status then
    insert into subscription_payment_emails(invoice_id, event) values (new.id, new.status) on conflict do nothing;
  end if;
  return new;
end $$;

create trigger subscription_payment_email_event after update of submitted_at, status on invoices
  for each row execute function subscription_payment_email_event();

create function claim_subscription_payment_emails() returns jsonb
language sql security definer set search_path = public as $$
  with candidates as (
    select id from subscription_payment_emails where sent_at is null and retry_at <= now()
    order by retry_at, created_at, id limit 12 for update skip locked
  ), claimed as (
    update subscription_payment_emails q set attempts = q.attempts + 1, retry_at = now() + interval '5 minutes'
    from candidates c where q.id = c.id returning q.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'attempt', c.attempts, 'event', c.event,
    'invoice', i.id, 'shop', s.name, 'plan', p.name, 'method', i.provider, 'amount', i.egp, 'at', c.created_at)), '[]'::jsonb)
  from claimed c join invoices i on i.id = c.invoice_id join shops s on s.id = i.shop_id join plans p on p.key = i.plan
$$;

create function finish_subscription_payment_email(p_id uuid, p_attempt int, p_sent boolean) returns void
language sql security definer set search_path = public as $$
  update subscription_payment_emails set
    sent_at = case when p_sent then now() end,
    retry_at = now() + interval '15 minutes'
  where id = p_id and sent_at is null and attempts = p_attempt
$$;

revoke execute on function submit_subscription_transfer(uuid,text,text,text,text), admin_subscription_receipt(uuid),
  subscription_payment_email_event(), claim_subscription_payment_emails(), finish_subscription_payment_email(uuid,int,boolean)
  from public, anon, authenticated;
grant execute on function submit_subscription_transfer(uuid,text,text,text,text), admin_subscription_receipt(uuid)
  to authenticated;
grant execute on function claim_subscription_payment_emails(), finish_subscription_payment_email(uuid,int,boolean) to service_role;

-- The existing recurring flush now also waits for the mail provider.
do $$
declare job bigint;
begin
  if to_regprocedure('cron.alter_job(bigint,text,text,text,text,boolean)') is not null then
    select jobid into job from cron.job where jobname = 'ehlaqly-push';
    if job is not null then
      perform cron.alter_job(job, command := $command$
        select net.http_post(url := 'https://ehlaqly.com/api/push/flush', body := '{}'::jsonb, timeout_milliseconds := 25000)
      $command$);
    end if;
  end if;
end $$;

create or replace function admin_pending_payments() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'shop', s.name, 'owner_phone', pr.phone, 'plan', p.name, 'cycle', i.cycle,
                     'egp', i.egp, 'method', i.provider, 'payer', i.payer, 'ref', i.payer_ref, 'submitted_at', i.submitted_at,
                     'has_receipt', exists (select 1 from subscription_transfer_receipts r where r.invoice_id = i.id)) order by i.submitted_at)
                   from invoices i join shops s on s.id = i.shop_id join plans p on p.key = i.plan left join profiles pr on pr.id = s.owner_id
                   where i.status = 'pending' and i.submitted_at is not null), '[]'::jsonb);
end $$;

create or replace function admin_confirm_payment(p_invoice uuid, p_ok boolean, p_reason text default '') returns void
language plpgsql security definer set search_path = public as $$
declare inv invoices;
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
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
      coalesce(nullif(trim(p_reason), ''), 'الفلوس ما وصلتش. راجع التحويل وابعت تاني، أو كلّم الدعم.'));
  end if;
end $$;

create or replace function admin_payment_history(p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(x order by x->>'at' desc) from (
    select jsonb_build_object('id', i.id, 'shop', s.name, 'plan', p.name, 'cycle', i.cycle, 'egp', i.egp, 'method', i.provider,
             'status', i.status, 'has_receipt', exists (select 1 from subscription_transfer_receipts r where r.invoice_id = i.id), 'payer', i.payer, 'ref', i.payer_ref, 'reason', i.reject_reason, 'at', coalesce(i.settled_at, i.created_at)) as x
    from invoices i join shops s on s.id = i.shop_id join plans p on p.key = i.plan
    where i.status in ('paid', 'failed')
    order by coalesce(i.settled_at, i.created_at) desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) y), '[]'::jsonb);
end $$;
