-- phase 04 (R8.12, C-11): a barber or shop owner deletes their own account, with a review, a typed confirmation
-- and a 30-day recovery period.
--
-- account_deletion_status: what deleting would do (the shops and branches they own and their live bookings, the
--   other shops they work in, an open plan payment) and the request, if any.
-- account_deletion_start: needs the words «امسح حسابي»; the account keeps working until delete_after (30 days);
--   account_deletion_cancel withdraws it any time before. The person is notified both ways.
-- When the day comes, the server (the minute push cron) runs account_delete_due as the service role: the same
--   deletion the admin runs (account_delete_now, the body of admin_delete_account), then it bans the login and
--   removes the stored photos, like /api/admin/delete-account. The admin can still delete at once.
-- Customers keep deleting at once from the same page (delete_my_account).

alter table account_deletion_requests add column if not exists delete_after timestamptz;
update account_deletion_requests set delete_after = requested_at + interval '30 days' where delete_after is null;
alter table account_deletion_requests alter column delete_after set default now() + interval '30 days',
  alter column delete_after set not null;
alter table account_deletion_requests add column if not exists reason text check (reason is null or length(reason) <= 200);

-- live version: 20261212000221_platform_roles_mfa_audit.sql (admin_delete_account), without its permission checks.
-- Internal: called by admin_delete_account and account_delete_due only.
create or replace function account_delete_now(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p profiles; s record; c record; r jsonb; shops_ uuid[] := '{}'; pics text[] := '{}';
        n_tk int := 0; n_inv int := 0; n_team int := 0; n_chairs int := 0; n_own int;
begin
  select * into p from profiles where id = p_user for update;
  if p.id is null then raise exception 'الحساب ده مش موجود.' using errcode = 'P0001', hint = 'account_not_found'; end if;
  if p.deleted_at is not null then return jsonb_build_object('already', true, 'shops', '[]'::jsonb, 'photos', '[]'::jsonb); end if;
  if p.role = 'admin' then raise exception 'ده حساب إدارة. شيل صلاحية الإدارة الأول.' using errcode = 'P0001', hint = 'admin_account'; end if;

  -- 1. every shop they own is closed
  for s in select id from shops where owner_id = p_user and deleted_at is null order by created_at loop
    pics := pics || coalesce((select sh.photos from shops sh where sh.id = s.id), '{}');
    r := close_deleted_shop(s.id);
    n_tk := n_tk + (r->>'bookings')::int; n_inv := n_inv + (r->>'invoices')::int; n_team := n_team + (r->>'team')::int;
    shops_ := shops_ || s.id;
  end loop;

  -- 2. chairs in other people's shops: unlinked, the owner told
  for c in select ch.id, ch.shop_id, ch.barber_name, sh.owner_id, bp.photo_url from chairs ch join shops sh on sh.id = ch.shop_id
           left join barber_profiles bp on bp.chair_id = ch.id
           where ch.profile_id = p_user loop
    update attendance set out_at = now() where shop_id = c.shop_id and profile_id = p_user and out_at is null;
    update chairs set profile_id = null, role = 'barber' where id = c.id;
    update barber_profiles set photo_url = null, bio = '' where chair_id = c.id;
    if c.photo_url is not null then pics := pics || c.photo_url; end if;
    perform notify_user(c.owner_id, c.shop_id, 'warn', 'حساب حلاق اتمسح',
      format('حساب %s اتمسح، فاتفصل عن كرسيه. الكرسي فاضل باسمه، وتقدر تشيله أو تديه لحد تاني من «الفريق».', c.barber_name));
    n_chairs := n_chairs + 1;
  end loop;

  -- 3. as a customer, and the personal data (same as a customer's own deletion)
  n_own := erase_customer_bookings(p_user);
  update tickets set name = 'زبون', phone = null where customer_id = p_user;
  update home_requests set address = '', notes = '' where customer_id = p_user;
  update home_messages set body = '—' where sender = p_user;
  delete from favorites where customer_id = p_user;
  delete from push_subs where user_id = p_user;
  delete from push_tokens where user_id = p_user;
  delete from recovery_emails where user_id = p_user;
  delete from notifications where user_id = p_user;
  delete from booking_requests where customer_id = p_user;
  update profiles set full_name = 'زبون', phone = null, phone_verified = false, deleted_at = now() where id = p_user;
  delete from account_deletion_requests where user_id = p_user;

  return jsonb_build_object('already', false, 'shops', to_jsonb(shops_), 'photos', to_jsonb(pics),
    'bookings_cancelled', n_tk + n_own, 'invoices_voided', n_inv, 'team_unlinked', n_team, 'chairs_unlinked', n_chairs);
end $$;

-- live version: 20261212000221_platform_roles_mfa_audit.sql; the deletion itself moved to account_delete_now
create or replace function admin_delete_account(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('accounts.delete', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_user = auth.uid() then raise exception 'مينفعش تمسح حسابك من هنا.' using errcode = 'P0001', hint = 'own_account'; end if;
  return account_delete_now(p_user);
end $$;

/** The signed-in barber or owner: what deleting the account would do, and the request if there is one. */
create or replace function account_deletion_status() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := require_user(); p profiles; r account_deletion_requests;
begin
  select * into p from profiles where id = u;
  select * into r from account_deletion_requests where user_id = u;
  return jsonb_build_object(
    'role', p.role,
    'request', case when r.user_id is not null then jsonb_build_object('requested_at', r.requested_at, 'delete_after', r.delete_after) end,
    'shops', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'branch', s.main_shop_id is not null,
                 'state', sub_state(s.id),
                 'live', (select count(*) from tickets t where t.shop_id = s.id and t.status in ('requested', 'booked', 'queued', 'called', 'serving')),
                 'team', (select count(*) from chairs c where c.shop_id = s.id and c.profile_id is not null and c.profile_id <> u)) order by s.created_at)
               from shops s where s.owner_id = u and s.deleted_at is null), '[]'::jsonb),
    'works_at', coalesce((select jsonb_agg(s.name order by s.name) from chairs c join shops s on s.id = c.shop_id
                          where c.profile_id = u and s.owner_id <> u and s.deleted_at is null), '[]'::jsonb),
    'pending_payment', exists (select 1 from invoices i join shops s on s.id = i.shop_id
                               where s.owner_id = u and i.status = 'pending' and i.submitted_at is not null),
    'own_bookings', (select count(*) from tickets t where t.customer_id = u and t.status in ('requested', 'booked', 'queued', 'called', 'serving')));
end $$;

/** Starts the 30-day recovery period. The words «امسح حسابي» confirm it. */
create or replace function account_deletion_start(p_confirm text, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); r account_deletion_requests;
begin
  if not exists (select 1 from profiles where id = u and role = 'barber' and deleted_at is null) then
    raise exception 'الطلب ده لحساب الحلاق. الزبون بيمسح حسابه على طول.' using errcode = 'P0001';
  end if;
  if trim(coalesce(p_confirm, '')) <> 'امسح حسابي' then
    raise exception 'اكتب «امسح حسابي» عشان تأكد.' using errcode = 'P0001', hint = 'confirm_needed';
  end if;
  insert into account_deletion_requests (user_id, reason)
  values (u, nullif(left(trim(coalesce(p_reason, '')), 200), ''))
  on conflict (user_id) do nothing;
  select * into r from account_deletion_requests where user_id = u;
  perform notify_user(u, null, 'warn', 'طلب مسح حسابك',
    format('حسابك هيتمسح يوم %s. لحد اليوم ده كل حاجة شغالة، وتقدر تلغي الطلب من «مسح الحساب».',
           to_char(r.delete_after at time zone 'Africa/Cairo', 'YYYY-MM-DD')));
  return jsonb_build_object('requested_at', r.requested_at, 'delete_after', r.delete_after);
end $$;

/** Withdraws the request during the recovery period. */
create or replace function account_deletion_cancel() returns boolean
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user();
begin
  delete from account_deletion_requests where user_id = u;
  if not found then return false; end if;
  perform notify_user(u, null, 'ok', 'اتلغى طلب مسح الحساب', 'حسابك ومحلاتك فاضلين زي ما هم.');
  return true;
end $$;

/** Service role (the server cron): the accounts whose recovery period ended. */
create or replace function account_deletions_due(p_limit int default 5) returns uuid[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(user_id), '{}') from (
    select r.user_id from account_deletion_requests r join profiles p on p.id = r.user_id
    where r.delete_after <= now() and p.deleted_at is null and p.role <> 'admin'
    order by r.delete_after limit least(greatest(coalesce(p_limit, 5), 1), 20)) x
$$;

/** Service role: deletes one account whose recovery period ended (does nothing if it was withdrawn). */
create or replace function account_delete_due(p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from account_deletion_requests r join profiles p on p.id = r.user_id
                 where r.user_id = p_user and r.delete_after <= now() and p.deleted_at is null and p.role <> 'admin') then
    return null;
  end if;
  return account_delete_now(p_user);
end $$;

-- live version: 20261212000221_platform_roles_mfa_audit.sql; adds the day each account will be deleted
create or replace function admin_deletion_requests() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('accounts.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'phone', p.phone,
          'requested_at', r.requested_at, 'delete_after', r.delete_after, 'reason', r.reason) order by r.delete_after)
    from account_deletion_requests r join profiles p on p.id = r.user_id where p.deleted_at is null), '[]'::jsonb);
end $$;

do $$
begin
  revoke all on function account_delete_now(uuid), account_deletions_due(int), account_delete_due(uuid) from public, anon, authenticated;
  grant execute on function account_deletions_due(int), account_delete_due(uuid) to service_role;
  revoke all on function account_deletion_status(), account_deletion_start(text, text), account_deletion_cancel(),
    admin_delete_account(uuid), admin_deletion_requests() from public, anon;
  grant execute on function account_deletion_status(), account_deletion_start(text, text), account_deletion_cancel(),
    admin_delete_account(uuid), admin_deletion_requests() to authenticated;
end $$;

-- phase 04 (R8.9): «محتاج مساعدة؟» also lists احلقلي's how-to videos, set by the admin ---------------------
/** The how-to videos [{title, url}] (public on purpose). */
create or replace function help_videos() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce((select value from app_settings where key = 'help_videos'), '[]'::jsonb)
$$;

/** The admin sets the how-to videos: up to 20, each a title and an https link (YouTube, Facebook, TikTok, Drive). */
create or replace function admin_set_help_videos(p_videos jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v jsonb := '[]'::jsonb; e jsonb; t text; u text;
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_videos is null or jsonb_typeof(p_videos) <> 'array' or jsonb_array_length(p_videos) > 20 then
    raise exception 'لحد 20 فيديو.' using errcode = 'P0001';
  end if;
  for e in select * from jsonb_array_elements(p_videos) loop
    t := left(trim(coalesce(e->>'title', '')), 80);
    u := trim(coalesce(e->>'url', ''));
    if length(t) < 2 then raise exception 'اكتب عنوان لكل فيديو.' using errcode = 'P0001'; end if;
    if u !~ '^https://([a-z0-9-]+\.)*(youtube\.com|youtu\.be|facebook\.com|fb\.watch|tiktok\.com|drive\.google\.com|ehlaqly\.com)/[^\s<>"]*$'
       or length(u) > 300 then
      raise exception 'لينك الفيديو «%» مش مظبوط. استخدم لينك يوتيوب أو فيسبوك أو تيك توك أو جوجل درايف.', t using errcode = 'P0001';
    end if;
    v := v || jsonb_build_array(jsonb_build_object('title', t, 'url', u));
  end loop;
  insert into app_settings (key, value, updated_by) values ('help_videos', v, auth.uid())
  on conflict (key) do update set value = excluded.value, updated_at = now(), updated_by = auth.uid();
  return v;
end $$;

do $$
begin
  revoke all on function help_videos(), admin_set_help_videos(jsonb) from public;
  grant execute on function help_videos() to anon, authenticated;
  revoke all on function admin_set_help_videos(jsonb) from anon;
  grant execute on function admin_set_help_videos(jsonb) to authenticated;
end $$;

-- phase 04 (R8.6): the person's own bottom bar (prefs.bar, up to 4 section keys), saved with their settings --
-- live version: 20261212000136_settings_tone_more_order.sql; adds 'bar'
create or replace function settings_save(p_prefs jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare clean jsonb;
begin
  if auth.uid() is null then raise exception 'ادخل الأول.' using errcode = 'P0001'; end if;
  if p_prefs is null or jsonb_typeof(p_prefs) <> 'object' then raise exception 'الإعدادات مش مظبوطة.' using errcode = 'P0001'; end if;
  select coalesce(jsonb_object_agg(key, value), '{}'::jsonb) into clean
  from jsonb_each(p_prefs)
  where key in ('theme', 'style', 'lang', 'text', 'motion', 'sound', 'tone', 'vibrate', 'radius', 'start', 'notify', 'more', 'bar');
  if clean ? 'notify' and jsonb_typeof(clean -> 'notify') <> 'object' then clean := clean - 'notify'; end if;
  if clean ? 'tone' and coalesce(clean ->> 'tone', '') not in ('bell', 'chime', 'beep') then clean := clean - 'tone'; end if;
  if clean ? 'more' and (jsonb_typeof(clean -> 'more') <> 'array' or jsonb_array_length(clean -> 'more') > 40
      or exists (select 1 from jsonb_array_elements(clean -> 'more') e
                 where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[a-z_]{1,24}$')) then
    clean := clean - 'more';
  end if;
  if clean ? 'bar' and (jsonb_typeof(clean -> 'bar') <> 'array' or jsonb_array_length(clean -> 'bar') > 4
      or exists (select 1 from jsonb_array_elements(clean -> 'bar') e
                 where jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[a-z_]{1,24}$')) then
    clean := clean - 'bar';
  end if;
  if pg_column_size(clean) > 4096 then raise exception 'الإعدادات كبيرة قوي.' using errcode = 'P0001'; end if;
  insert into user_settings (user_id, prefs, updated_at) values (auth.uid(), clean, now())
  on conflict (user_id) do update set prefs = excluded.prefs, updated_at = now();
  return clean;
end $$;
