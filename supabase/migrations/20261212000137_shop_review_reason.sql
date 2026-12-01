-- shop review reason (R9.12): the team holds or refuses a shop with a reason the owner sees; the owner fixes
-- it and sends it back for review; both sides get a notification. Activating the shop clears it.
--   held        hidden for now (something to fix)
--   refused     not accepted as it is
--   resubmitted the owner answered; waiting for the team again (still hidden)

alter table shops add column if not exists approval_status text
  check (approval_status in ('held', 'refused', 'resubmitted'));
alter table shops add column if not exists approval_reason text;   -- the team's reason
alter table shops add column if not exists approval_note text;     -- the owner's answer on re-submit
alter table shops add column if not exists approval_at timestamptz;

create or replace function admin_review_shop(p_shop uuid, p_action text, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare s shops; why text := trim(coalesce(p_reason, ''));
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_action not in ('hold', 'refuse') then raise exception 'اختار: إيقاف مؤقت أو رفض.' using errcode = 'P0001'; end if;
  if length(why) not between 5 and 500 then raise exception 'اكتب السبب (من 5 لـ 500 حرف).' using errcode = 'P0001'; end if;
  select * into s from shops where id = p_shop and deleted_at is null for update;
  if not found then raise exception 'المحل مش موجود.' using errcode = 'P0001'; end if;
  update shops set is_verified = false, approval_blocked = true,
    approval_status = case p_action when 'hold' then 'held' else 'refused' end,
    approval_reason = why, approval_note = null, approval_at = now()
  where id = p_shop;
  perform notify_user(s.owner_id, s.id, 'warn',
    case p_action when 'hold' then 'المحل اتوقف مؤقتًا' else 'المحل اترفض' end,
    format('إدارة احلقلي: %s. عدّل اللي محتاج وابعت المحل للمراجعة تاني من صفحة المحل.', why));
end $$;

create or replace function shop_resubmit(p_shop uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare s shops; note text := nullif(trim(coalesce(p_note, '')), ''); a record;
begin
  perform require_owner(p_shop);
  select * into s from shops where id = p_shop and deleted_at is null for update;
  if not found then raise exception 'المحل مش موجود.' using errcode = 'P0001'; end if;
  if s.approval_status is distinct from 'held' and s.approval_status is distinct from 'refused' then
    raise exception 'المحل مش مستني منك تعديل.' using errcode = 'P0001';
  end if;
  if length(coalesce(note, '')) > 500 then raise exception 'الرد طويل (500 حرف بالكتير).' using errcode = 'P0001'; end if;
  update shops set approval_status = 'resubmitted', approval_note = note, approval_at = now() where id = p_shop;
  for a in select id from profiles where role = 'admin' and deleted_at is null loop
    perform notify_user(a.id, null, 'warn', 'محل رجع للمراجعة',
      format('%s عدّل المحل وبعته تاني. راجعه من لوحة الإدارة.', s.name));
  end loop;
end $$;

-- live version from 20261212000115_auto_approve_shops; activating clears the review state
create or replace function admin_set_verified(p_shop uuid, p_verified boolean) returns void
language plpgsql security definer set search_path = public as $$
declare was boolean;
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select is_verified into was from shops where id = p_shop for update;
  update shops set is_verified = p_verified, approval_blocked = not p_verified,
    approval_trial_started = approval_trial_started or p_verified or coalesce(was, false),
    approval_status = case when p_verified then null else approval_status end,
    approval_reason = case when p_verified then null else approval_reason end,
    approval_note = case when p_verified then null else approval_note end
  where id = p_shop;
  if p_verified and not coalesce(was, false) then
    update subscriptions set trial_ends_at = greatest(coalesce(trial_ends_at, now()), now() + interval '1 month'), updated_at = now()
    where shop_id = p_shop and status = 'trial';
  end if;
end $$;

-- live version from 20261208000201_admin_delete_account, plus the review state (answered first)
create or replace function admin_pending_shops() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'area', s.area, 'lat', s.lat, 'lng', s.lng,
      'owner', p.full_name, 'phone', p.phone, 'chairs', (select count(*) from chairs c where c.shop_id = s.id),
      'created_at', s.created_at, 'google_place_id', s.google_place_id,
      'plan_name', (select pl.name from subscriptions su join plans pl on pl.key = su.plan where su.shop_id = s.id),
      'approval_status', s.approval_status, 'approval_reason', s.approval_reason,
      'approval_note', s.approval_note, 'approval_at', s.approval_at)
      order by (s.approval_status = 'resubmitted') desc nulls last, s.created_at)
    from shops s join profiles p on p.id = s.owner_id
    where not s.is_verified and s.deleted_at is null), '[]'::jsonb);
end $$;

-- live version from 20261212000115_auto_approve_shops, plus the review state for the owner
create or replace function shop_approval_info(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s shops;
begin
  perform require_owner(p_shop);
  select * into s from shops where id = p_shop;
  return jsonb_build_object('issue', shop_approval_issue(s), 'lat', s.lat, 'lng', s.lng,
    'phone', coalesce(s.contact_phone, (select p.phone from profiles p where p.id = s.owner_id)),
    'status', s.approval_status, 'reason', s.approval_reason, 'note', s.approval_note, 'at', s.approval_at);
end $$;

do $$
declare f text;
begin
  foreach f in array array['admin_review_shop(uuid,text,text)', 'shop_resubmit(uuid,text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
