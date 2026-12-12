-- Smart Home package C: each staff member personalizes home modules in this shop.
-- Module preferences are presentation only; the desk still filters every destination by plan and role.
alter table shop_home_prefs
  add column if not exists module_hide text[] not null default '{}',
  add column if not exists module_order text[] not null default '{}';

create or replace function home_module_keys() returns text[] language sql immutable as $$
  select array['summary', 'next', 'quick', 'numbers', 'attention', 'chairs', 'unbilled', 'timeline', 'favorites', 'sections']
$$;

-- «كل الأقسام» is the permanent route to every section the caller is allowed to open.
create or replace function home_module_hide_keys() returns text[] language sql immutable as $$
  select array['summary', 'next', 'quick', 'numbers', 'attention', 'chairs', 'unbilled', 'timeline', 'favorites']
$$;

/** Staff: save only their own home module order and visibility for this shop. */
create or replace function shop_home_modules_set(p_shop uuid, p_hide text[], p_order text[]) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k text; clean_hide text[] := '{}'; clean_order text[] := '{}';
begin
  perform require_staff(p_shop);
  if cardinality(coalesce(p_hide, '{}'::text[])) > cardinality(home_module_hide_keys()) then
    raise exception 'اختيارات الرئيسية مش مظبوطة.' using errcode = 'P0001';
  end if;
  foreach k in array coalesce(p_hide, '{}'::text[]) loop
    if k is null or not (k = any (home_module_hide_keys())) then
      raise exception 'القسم ده مش قابل للإخفاء.' using errcode = 'P0001';
    end if;
    if not (k = any (clean_hide)) then clean_hide := clean_hide || k; end if;
  end loop;
  if cardinality(coalesce(p_order, '{}'::text[])) > cardinality(home_module_keys()) then
    raise exception 'ترتيب الرئيسية مش مظبوط.' using errcode = 'P0001';
  end if;
  foreach k in array coalesce(p_order, '{}'::text[]) loop
    if k is null or not (k = any (home_module_keys())) then
      raise exception 'القسم ده مش موجود في الرئيسية.' using errcode = 'P0001';
    end if;
    if not (k = any (clean_order)) then clean_order := clean_order || k; end if;
  end loop;
  insert into shop_home_prefs (shop_id, profile_id, module_hide, module_order, updated_at)
  values (p_shop, auth.uid(), clean_hide, clean_order, now())
  on conflict (shop_id, profile_id) do update
    set module_hide = excluded.module_hide, module_order = excluded.module_order, updated_at = now();
  return jsonb_build_object('hide', to_jsonb(clean_hide), 'order', to_jsonb(clean_order));
end $$;

-- Copy of the latest live definition (20261212000267_shop_moderation_controls.sql), plus this person's module prefs.
create or replace function shop_home_status(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare s shops; su subscriptions; st text; ends timestamptz; why text[] := '{}'; owner_ boolean; pr shop_home_prefs;
begin
  perform require_staff(p_shop);
  select * into s from shops where id = p_shop;
  owner_ := is_shop_owner(p_shop) or is_admin();
  st := sub_state(p_shop);
  if s.deleted_at is not null then why := why || 'deleted'::text; end if;
  if s.admin_hidden or s.admin_suspended then why := why || 'held'::text;
  elsif not s.is_verified then why := why || coalesce(shop_approval_issue(s), 'review'); end if;
  if st not in ('trial', 'active', 'grace') then why := why || 'subscription'::text; end if;
  if not shop_listed(p_shop) then why := why || 'plan'::text; end if;
  su := effective_subscription(p_shop, now());
  select * into pr from shop_home_prefs where shop_id = p_shop and profile_id = auth.uid();
  ends := case st when 'trial' then su.trial_ends_at when 'active' then su.period_end
                  when 'grace' then case when su.status = 'active' and now() < su.period_end + interval '7 days'
                                         then su.period_end + interval '7 days' else su.temp_until end end;
  return jsonb_build_object(
    'visible', cardinality(why) = 0,
    'hidden_reasons', to_jsonb(why),
    'sub', case when owner_ then jsonb_build_object('state', st, 'ends_at', ends, 'auto_renew', coalesce(su.auto_renew, false),
             'days_left', case when ends is not null then greatest(0, ceil(extract(epoch from ends - now()) / 86400))::int end) end,
    'hide', to_jsonb(coalesce(pr.hide, '{}'::text[])),
    'order', to_jsonb(coalesce(pr.card_order, '{}'::text[])),
    'module_hide', to_jsonb(coalesce(pr.module_hide, '{}'::text[])),
    'module_order', to_jsonb(coalesce(pr.module_order, '{}'::text[])));
end $$;

-- Internal helpers stay closed. The one staff-facing setter is authenticated-only.
revoke all on function home_module_keys() from public, anon, authenticated;
revoke all on function home_module_hide_keys() from public, anon, authenticated;
revoke all on function shop_home_modules_set(uuid, text[], text[]) from public, anon, authenticated;
grant execute on function shop_home_modules_set(uuid, text[], text[]) to authenticated;
