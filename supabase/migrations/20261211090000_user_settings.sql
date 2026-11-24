-- Per-user app settings (theme, style, language, text size, notifications per type, …).
-- The app keeps a copy in localStorage; this row follows the person to other devices.
-- Only the person can read or change their own row. notify_user now skips a notification
-- whose type the person switched off. Warnings (cancellations, no-shows, failed payments,
-- account changes) always go out: they can't be switched off.

create table if not exists user_settings (
  user_id uuid primary key references profiles (id) on delete cascade,
  prefs jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint user_settings_object check (jsonb_typeof(prefs) = 'object'),
  constraint user_settings_small check (pg_column_size(prefs) <= 4096)
);
alter table user_settings enable row level security;
drop policy if exists user_settings_own on user_settings;
create policy user_settings_own on user_settings for select using (user_id = auth.uid());

/** My saved settings ({} when none yet). */
create or replace function my_settings() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select prefs from user_settings where user_id = auth.uid()), '{}'::jsonb);
$$;

/** Saves my settings (the whole object). Only known keys are kept. */
create or replace function settings_save(p_prefs jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare clean jsonb;
begin
  if auth.uid() is null then raise exception 'ادخل الأول.' using errcode = 'P0001'; end if;
  if p_prefs is null or jsonb_typeof(p_prefs) <> 'object' then raise exception 'الإعدادات مش مظبوطة.' using errcode = 'P0001'; end if;
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into clean
  from jsonb_each(p_prefs)
  where key in ('theme', 'style', 'lang', 'text', 'motion', 'sound', 'vibrate', 'radius', 'start', 'notify');
  if clean ? 'notify' and jsonb_typeof(clean -> 'notify') <> 'object' then clean := clean - 'notify'; end if;
  if pg_column_size(clean) > 4096 then raise exception 'الإعدادات كبيرة قوي.' using errcode = 'P0001'; end if;
  insert into user_settings (user_id, prefs, updated_at) values (auth.uid(), clean, now())
  on conflict (user_id) do update set prefs = excluded.prefs, updated_at = now();
  return clean;
end $$;

/**
 * Which switch in Settings a notification belongs to, from what the app sends today.
 * null = not switchable (always sent).
 */
create or replace function notify_topic(p_kind text, p_shop uuid, p_title text) returns text
language sql immutable as $$
  select case
    when p_kind = 'warn' then null
    when p_title in ('المحل قبل حجزك', 'المحل أكد ميعادك', 'اتحجز دورك', 'اتحجزت أدوار المجموعة', 'طلبك اتبعت للمحل', 'اتحجز') then 'booking'
    when p_title in ('اتحرك دلوقتي', 'ميعادك قرّب') then 'move'
    when p_title in ('دورك جه!', 'بدأت الحلاقة', 'نعيمًا!') then 'turn'
    when p_title in ('رسالة من الزبون', 'رسالة من الحلاق') then 'chat'
    when p_title in ('عرض سعر جديد', 'الزبون اختار عرضك', 'طلب حلاقة في البيت') then 'home'
    when p_title in ('طلب حجز جديد', 'طلب ميعاد جديد', 'حجز جديد اتقبل تلقائي', 'ميعاد جديد اتأكد تلقائي') then 'request'
    when p_title like '% بيقول دفع %' or p_title in ('اتدفع الاشتراك', 'كسبت شهر ببلاش') then 'payment'
    when p_title like 'دفعة اشتراك%' then 'admin_payment'
    when p_title in ('شغّل محل جديد', 'محل جديد مستني التفعيل') then 'admin_shop'
    when p_title in ('استخدمت 80% من باقتك') then null
    when p_title = 'جه وقت الحلاقة؟' then 'offers'
    -- anything else a shop sends as plain info is a shop offer (shop_offer_send)
    when p_kind = 'info' and p_shop is not null then 'offers'
    else null
  end;
$$;

create or replace function notify_user(p_user uuid, p_shop uuid, p_kind text, p_title text, p_body text) returns void
language sql security definer set search_path = public as $$
  insert into notifications (user_id, shop_id, kind, title, body)
  select p_user, p_shop, p_kind, p_title, p_body
  where p_user is not null
    and coalesce((
      select (us.prefs -> 'notify' ->> notify_topic(p_kind, p_shop, p_title))::boolean
      from user_settings us
      where us.user_id = p_user and notify_topic(p_kind, p_shop, p_title) is not null
        and (us.prefs -> 'notify' ->> notify_topic(p_kind, p_shop, p_title)) in ('true', 'false')
    ), true);
$$;

-- Admins hear about a new shop waiting for activation (switch «محل جديد» in Settings).
create or replace function notify_admins_new_shop() returns trigger
language plpgsql security definer set search_path = public as $$
declare a record;
begin
  for a in select id from profiles where role = 'admin' loop
    perform notify_user(a.id, null, 'bell', 'محل جديد مستني التفعيل', format('%s في %s سجّل على احلقلي. راجعه من لوحة الإدارة.', new.name, coalesce(new.area, '—')));
  end loop;
  return new;
end $$;
drop trigger if exists shops_new_notify_admins on shops;
create trigger shops_new_notify_admins after insert on shops for each row execute function notify_admins_new_shop();

do $$
begin
  revoke all on function notify_admins_new_shop() from public;
  revoke all on function notify_user(uuid, uuid, text, text, text) from public;
  revoke all on function notify_topic(text, uuid, text) from public;
  revoke all on function my_settings() from public;
  revoke all on function settings_save(jsonb) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function notify_user(uuid, uuid, text, text, text) from anon, authenticated';
    execute 'revoke all on function notify_topic(text, uuid, text) from anon, authenticated';
    execute 'revoke all on function my_settings() from anon';
    execute 'revoke all on function settings_save(jsonb) from anon';
    execute 'revoke all on table user_settings from anon';
    execute 'grant execute on function my_settings() to authenticated';
    execute 'grant execute on function settings_save(jsonb) to authenticated';
    execute 'grant select on table user_settings to authenticated';
  end if;
end $$;
