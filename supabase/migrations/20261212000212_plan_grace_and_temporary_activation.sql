-- Phase 12 (R19.3, R19.7; conflicts C-07, C-08 — the owner's plan wins):
--  * a 7-day grace after ANY paid period ends (was 3 days, auto-renewal only), then the shop locks
--    (renewal and support stay open; data is kept);
--  * a 7-day temporary activation when the owner sends payment proof, once per shop ever, only when the shop
--    has no access; it ends when the admin confirms (the paid period takes over) or refuses (locked again).
-- Temporary days are not paid days: revenue, invoices and referral counts read invoices, not this.
-- sub_state keeps its values: temporary access reports 'grace', so every caller that allows
-- ('trial', 'active', 'grace') keeps working unchanged.

alter table subscriptions
  add column temp_until timestamptz,
  add column temp_used_at timestamptz,
  add column temp_invoice uuid references invoices (id);

-- Live version from 20261116000000_billing.sql, with the 7-day grace and the temporary activation.
create or replace function sub_state(p_shop uuid, p_now timestamptz default now()) returns text
language sql stable security definer set search_path = public as $$
  select case
    when s.shop_id is null then 'none'
    when s.status = 'trial' and p_now < s.trial_ends_at then 'trial'
    when s.status = 'active' and p_now < s.period_end then 'active'
    when s.status = 'active' and p_now < s.period_end + interval '7 days' then 'grace'
    when s.temp_until is not null and p_now < s.temp_until then 'grace'
    else 'ended'
  end
  from (select 1) one left join subscriptions s on s.shop_id = p_shop
$$;

/** Proof sent (submitted_at set on a pending manual invoice): open 7 temporary days if the shop has no access
    and never had them. */
create function invoice_temp_activation() returns trigger
language plpgsql security definer set search_path = public as $$
declare s subscriptions;
begin
  if new.status <> 'pending' or new.submitted_at is null or old.submitted_at is not null then return new; end if;
  select * into s from subscriptions where shop_id = new.shop_id for update;
  if s.shop_id is null or s.temp_used_at is not null then return new; end if;
  if sub_state(new.shop_id) in ('trial', 'active', 'grace') then return new; end if;
  update subscriptions set temp_until = now() + interval '7 days', temp_used_at = now(), temp_invoice = new.id, updated_at = now()
    where shop_id = new.shop_id;
  perform notify_user((select owner_id from shops where id = new.shop_id), new.shop_id, 'info', 'المحل اتفتح مؤقتًا 7 أيام',
    'بعتنا التحويل للمراجعة. المحل شغال 7 أيام لحد ما الإدارة تأكد الدفعة. الفتح المؤقت ده مرة واحدة بس.');
  return new;
end $$;

/** The invoice behind the temporary days is settled: paid → the paid period takes over; refused / void → locked. */
create function invoice_temp_close() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = old.status or new.status = 'pending' then return new; end if;
  update subscriptions set temp_until = null, updated_at = now()
    where shop_id = new.shop_id and temp_invoice = new.id and temp_until is not null;
  return new;
end $$;

drop trigger if exists invoices_temp_activation on invoices;
create trigger invoices_temp_activation after update of submitted_at on invoices
  for each row execute function invoice_temp_activation();
drop trigger if exists invoices_temp_close on invoices;
create trigger invoices_temp_close after update of status on invoices
  for each row execute function invoice_temp_close();

-- Live version from 20261212000144_barber_home_numbers.sql: the banner counts the 7-day grace or the temporary days.
create or replace function shop_home_status(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s shops; su subscriptions; st text; ends timestamptz; why text[] := '{}'; owner_ boolean;
begin
  perform require_staff(p_shop);
  select * into s from shops where id = p_shop;
  owner_ := is_shop_owner(p_shop) or is_admin();
  st := sub_state(p_shop);
  if s.deleted_at is not null then why := why || 'deleted'::text; end if;
  if not s.is_verified then why := why || coalesce(shop_approval_issue(s), 'review'); end if;
  if st not in ('trial', 'active', 'grace') then why := why || 'subscription'::text; end if;
  if not shop_listed(p_shop) then why := why || 'plan'::text; end if;
  select * into su from subscriptions where shop_id = p_shop;
  ends := case st when 'trial' then su.trial_ends_at when 'active' then su.period_end
                  when 'grace' then case when su.status = 'active' and now() < su.period_end + interval '7 days'
                                         then su.period_end + interval '7 days' else su.temp_until end end;
  return jsonb_build_object(
    'visible', cardinality(why) = 0,
    'hidden_reasons', to_jsonb(why),
    'sub', case when owner_ then jsonb_build_object('state', st, 'ends_at', ends, 'auto_renew', coalesce(su.auto_renew, false),
             'days_left', case when ends is not null then greatest(0, ceil(extract(epoch from ends - now()) / 86400))::int end) end,
    'hide', to_jsonb(coalesce((select hide from shop_home_prefs where shop_id = p_shop and profile_id = auth.uid()), '{}'::text[])));
end $$;

do $$
declare f text;
begin
  foreach f in array array['invoice_temp_activation()', 'invoice_temp_close()'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;
