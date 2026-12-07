-- Several receiving accounts (2.0 plan §10, the owner's request of 2026-12-07): each number may take Vodafone Cash,
-- InstaPay or both, and the barber chooses which one they send to. The choice is kept on the order (invoices.pay_to).
--
-- app_settings.pay_targets keeps its old keys (vodafone, instapay, instapay_link, name: the first account of each
-- method), which plan_order and older screens read, and gains `accounts`:
--   [{ "number": "010…" | "name@instapay", "name": "…", "link": "https://ipn.eg/…", "vodafone": true, "instapay": true }]

/** The receiving accounts, from `accounts`, or from the old single keys when there is no list. */
create or replace function pay_accounts() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when jsonb_typeof(t -> 'accounts') = 'array' and jsonb_array_length(t -> 'accounts') > 0 then t -> 'accounts'
    else coalesce((select jsonb_agg(a) from (
      select jsonb_strip_nulls(jsonb_build_object('number', t ->> 'vodafone', 'name', t ->> 'name', 'vodafone', true, 'instapay', false)) a
        where t ->> 'vodafone' is not null
      union all
      select jsonb_strip_nulls(jsonb_build_object('number', coalesce(t ->> 'instapay', t ->> 'instapay_link'), 'name', t ->> 'name',
               'link', t ->> 'instapay_link', 'vodafone', false, 'instapay', true))
        where coalesce(t ->> 'instapay', t ->> 'instapay_link') is not null) x), '[]'::jsonb) end
  from (select coalesce((select value from app_settings where key = 'pay_targets'), '{}'::jsonb) as t) s
$$;

/** Sets احلقلي's receiving accounts (1 to 6). The first account of each method also fills the old keys. */
create or replace function admin_set_pay_accounts(p_accounts jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a jsonb; num text; nm text; lnk text; vf boolean; ip boolean; out jsonb := '[]'::jsonb; seen text[] := '{}';
  first_vf text; first_ip text; first_link text; first_name text;
begin
  if not platform_can('plans.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if jsonb_typeof(p_accounts) <> 'array' or jsonb_array_length(p_accounts) not between 1 and 6 then
    raise exception 'ضيف من حساب لـ 6 حسابات.' using errcode = 'P0001';
  end if;
  for a in select value from jsonb_array_elements(p_accounts) loop
    num := lower(btrim(coalesce(a ->> 'number', '')));
    num := translate(num, '٠١٢٣٤٥٦٧٨٩', '0123456789');
    if num ~ '^[0-9 +-]+$' then num := regexp_replace(regexp_replace(num, '[ -]', '', 'g'), '^(\+20|0020)', '0'); end if;
    nm := nullif(left(btrim(coalesce(a ->> 'name', '')), 60), '');
    lnk := nullif(btrim(coalesce(a ->> 'link', '')), '');
    vf := coalesce((a ->> 'vodafone')::boolean, false);
    ip := coalesce((a ->> 'instapay')::boolean, false);
    if not (vf or ip) then raise exception 'كل رقم لازم يكون عليه فودافون كاش أو إنستاباي.' using errcode = 'P0001'; end if;
    if vf and num !~ '^01[0125][0-9]{8}$' then raise exception 'رقم فودافون كاش لازم 11 رقم.' using errcode = 'P0001'; end if;
    if ip and num !~ '^01[0125][0-9]{8}$' and num !~ '^[a-z0-9._-]{2,60}@instapay$' then
      raise exception 'إنستاباي: اكتب رقم موبايل أو عنوان زي name@instapay.' using errcode = 'P0001';
    end if;
    if lnk is not null and (not ip or lnk !~ '^https://ipn\.eg/[A-Za-z0-9/._@-]{1,200}$') then
      raise exception 'لينك إنستاباي لازم يبدأ بـ https://ipn.eg/' using errcode = 'P0001';
    end if;
    if num = any(seen) then raise exception 'الرقم % متكرر.', num using errcode = 'P0001'; end if;
    seen := seen || num;
    out := out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('number', num, 'name', nm, 'link', lnk, 'vodafone', vf, 'instapay', ip)));
    if vf and first_vf is null then first_vf := num; end if;
    if ip and first_ip is null then first_ip := num; first_link := lnk; end if;
    if first_name is null then first_name := nm; end if;
  end loop;
  insert into app_settings (key, value, updated_by) values ('pay_targets', jsonb_strip_nulls(jsonb_build_object(
      'vodafone', first_vf, 'instapay', first_ip, 'instapay_link', first_link, 'name', first_name, 'accounts', out)), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  return out;
end $$;

-- live version: 20261212000221_platform_roles_mfa_audit.sql; also drops the account list, so it never goes stale
create or replace function admin_set_pay_targets(p_vodafone text, p_instapay text, p_instapay_link text default null, p_name text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v text := nullif(regexp_replace(coalesce(p_vodafone, ''), '\D', '', 'g'), '');
begin
  if not platform_can('plans.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if v is not null and v !~ '^01[0125][0-9]{8}$' then raise exception 'رقم فودافون كاش لازم 11 رقم.' using errcode = 'P0001'; end if;
  if p_instapay_link is not null and p_instapay_link <> '' and p_instapay_link !~ '^https://' then
    raise exception 'لينك إنستاباي لازم يبدأ بـ https://' using errcode = 'P0001';
  end if;
  insert into app_settings (key, value, updated_by) values ('pay_targets', jsonb_strip_nulls(jsonb_build_object(
      'vodafone', v, 'instapay', nullif(trim(coalesce(p_instapay, '')), ''), 'instapay_link', nullif(trim(coalesce(p_instapay_link, '')), ''),
      'name', nullif(trim(coalesce(p_name, '')), ''))), auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
end $$;

-- live version: 20261212000326_manual_payment_review.sql; uses the account the barber chose (ehlaqly.pay_to, set by
-- submit_subscription_transfer_to in the same transaction), else the first account of the method
create or replace function invoice_pay_to_snapshot() returns trigger
language plpgsql security definer set search_path = public as $$
declare chosen text := nullif(current_setting('ehlaqly.pay_to', true), ''); a jsonb; flag text;
begin
  if new.submitted_at is not null and old.submitted_at is null and new.provider in ('vodafone_cash', 'instapay') then
    flag := case new.provider when 'vodafone_cash' then 'vodafone' else 'instapay' end;
    select x into a from jsonb_array_elements(pay_accounts()) with ordinality as e(x, i)
      where coalesce((x ->> flag)::boolean, false) order by (x ->> 'number' = chosen) desc nulls last, i limit 1;
    new.pay_to := case when a is not null then jsonb_strip_nulls(jsonb_build_object('number', a ->> 'number',
      'link', case when new.provider = 'instapay' then a ->> 'link' end, 'name', a ->> 'name')) end;
    new.resubmit_reason := null;
  end if;
  return new;
end $$;

/** Sends the transfer for review, saying which of احلقلي's accounts it went to. */
create or replace function submit_subscription_transfer_to(p_invoice uuid, p_payer text, p_ref text, p_mime text, p_image text, p_to text)
returns void language plpgsql security definer set search_path = public as $$
declare prov text; flag text;
begin
  select provider into prov from invoices where id = p_invoice;
  flag := case prov when 'vodafone_cash' then 'vodafone' when 'instapay' then 'instapay' end;
  if p_to is not null and flag is not null and not exists (select 1 from jsonb_array_elements(pay_accounts()) x
       where x ->> 'number' = p_to and coalesce((x ->> flag)::boolean, false)) then
    raise exception 'اختار رقم من الأرقام اللي ظاهرة قدامك.' using errcode = 'P0001';
  end if;
  perform set_config('ehlaqly.pay_to', coalesce(p_to, ''), true);
  perform submit_subscription_transfer(p_invoice, p_payer, p_ref, p_mime, p_image);
  perform set_config('ehlaqly.pay_to', '', true);
end $$;

-- live version: 20261122000000_manual_payments.sql; adds the account list
create or replace function pay_targets() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select value from app_settings where key = 'pay_targets'), '{}'::jsonb) || jsonb_build_object('accounts', pay_accounts())
$$;

do $$ begin
  revoke all on function invoice_pay_to_snapshot() from public, anon, authenticated;
  revoke all on function admin_set_pay_accounts(jsonb), submit_subscription_transfer_to(uuid, text, text, text, text, text) from public, anon;
  grant execute on function admin_set_pay_accounts(jsonb), submit_subscription_transfer_to(uuid, text, text, text, text, text) to authenticated;
  revoke all on function pay_accounts() from public, anon, authenticated;
end $$;
