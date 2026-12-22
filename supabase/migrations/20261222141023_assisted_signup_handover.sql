-- Booking Rules V4, section 6 (docs/BOOKING_RULES_V4.md 6.3 to 6.6): assisted sign-up on top of shop_drafts (A3.5).
-- Unchanged: a draft is not a shop, and only the account that proved the draft's phone itself can take it
-- (claim_shop_draft). The team never gets a code, a password or a session of the owner.
-- New: its own permission, the owner's consent on record, an invite link that ends, a duplicate check,
-- a refusal by the owner, and assisted against self-registered counts.

-- ============================================================ its own permission
-- live version: 20261212000262_custom_platform_roles.sql, plus shops.assist (a sales role needs it without shops.edit)
create or replace function platform_custom_permissions() returns text[]
language sql immutable set search_path = public as $$
  select array['stats', 'shops.read', 'shops.assist', 'accounts.read', 'moderation', 'payments', 'books', 'coupons',
    'listings', 'plans.read', 'audit.read', 'support.tickets', 'bookings.read']::text[]
$$;

-- live version: 20261212000262_custom_platform_roles.sql, plus shops.assist for the two roles that could already do this
create or replace function platform_role_perms(p_role text) returns text[]
language sql stable security definer set search_path = public as $$
  select case p_role
    when 'super_admin' then array['stats', 'shops.read', 'shops.edit', 'shops.assist', 'accounts.read', 'accounts.delete', 'moderation', 'payments',
                                  'books', 'coupons', 'listings', 'plans.read', 'plans.edit', 'audit.read', 'platform', 'support.tickets', 'bookings.read']
    when 'admin'       then array['stats', 'shops.read', 'shops.edit', 'shops.assist', 'accounts.read', 'accounts.delete', 'moderation', 'payments',
                                  'books', 'coupons', 'listings', 'plans.read', 'plans.edit', 'audit.read', 'support.tickets', 'bookings.read']
    when 'support'     then array['stats', 'shops.read', 'accounts.read', 'moderation', 'support.tickets', 'bookings.read']
    when 'accountant'  then array['stats', 'shops.read', 'payments', 'books', 'plans.read']
    when 'marketing'   then array['stats', 'shops.read', 'coupons', 'listings', 'plans.read']
    else coalesce((select r.perms from platform_custom_roles r where 'custom:' || r.id::text = p_role), '{}'::text[]) end
$$;

-- ============================================================ consent, invite, refusal
alter table shop_drafts
  -- how the owner agreed to the team saving his name, number and shop; null on drafts older than this
  add column consent_via text check (consent_via in ('call', 'visit', 'whatsapp')),
  add column consent_at timestamptz,
  -- only the hash is kept: the link is shown once, to the person who made it
  add column invite_hash text,
  add column invited_at timestamptz,
  add column invite_expires_at timestamptz,
  add column invite_count int not null default 0,
  add column invite_opened_at timestamptz,
  -- the owner said «مش محلي»; the draft is also cancelled
  add column declined_at timestamptz;
create unique index shop_drafts_invite on shop_drafts (invite_hash) where invite_hash is not null;

-- live version: 20261215001651_admin_shop_drafts.sql, plus the permission, the consent and the duplicate check
drop function admin_shop_draft_create(text, text, text, int, text, double precision, double precision, text, text);
create function admin_shop_draft_create(p_owner_name text, p_owner_phone text, p_shop_name text, p_city int, p_area text,
                                        p_lat double precision, p_lng double precision, p_plan text, p_note text,
                                        p_consent text default null, p_confirm boolean default false)
returns uuid language plpgsql security definer set search_path = public as $$
declare ph text; did uuid; issue text; dup text;
begin
  if not platform_can('shops.assist', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  ph := phone_e164(p_owner_phone);
  if ph is null then raise exception 'اكتب رقم موبايل الحلاق.' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p_owner_name, ''))) not between 2 and 80 then
    raise exception 'اكتب اسم الحلاق من ٢ لـ ٨٠ حرف.' using errcode = 'P0001';
  end if;
  if length(btrim(coalesce(p_shop_name, ''))) not between 2 and 80 then
    raise exception 'اكتب اسم المحل من ٢ لـ ٨٠ حرف.' using errcode = 'P0001';
  end if;
  if p_lat is null or p_lng is null or p_lat not between -90 and 90 or p_lng not between -180 and 180 then
    raise exception 'حدد مكان المحل على الخريطة.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from eg_cities where id = p_city) then raise exception 'اختار المحافظة والمدينة.' using errcode = 'P0001'; end if;
  if length(btrim(coalesce(p_area, ''))) < 3 then raise exception 'اكتب عنوان المحل بالتفصيل.' using errcode = 'P0001'; end if;
  -- Same place checks as a barber opening his own shop (register_shop); a pin far from the city is allowed
  -- here (the admin checked it) and lands in location review on claim, like a confirmed far pin.
  issue := place_issue(p_city, p_lat, p_lng);
  if issue = 'outside_egypt' then raise exception 'مكان المحل لازم يكون جوه مصر.' using errcode = 'P0001'; end if;
  if issue = 'default' then raise exception 'حط الـ pin على مكان المحل بالظبط.' using errcode = 'P0001', hint = 'location_default'; end if;
  if p_plan is not null and not exists (select 1 from plans where key = p_plan and active) then
    raise exception 'الباقة دي مش موجودة.' using errcode = 'P0001';
  end if;
  if p_plan is not null and p_plan <> 'start' and not platform_can('plans.edit', true) then
    raise exception 'مش مسموح تختار باقة.' using errcode = 'P0001', hint = 'not_allowed';
  end if;
  if coalesce(p_consent, '') not in ('call', 'visit', 'whatsapp') then
    raise exception 'خد موافقة صاحب المحل الأول، واختار وافق إزاي.' using errcode = 'P0001';
  end if;
  -- two people saving the same number at once: the second one waits, then gets the message below
  perform pg_advisory_xact_lock(hashtextextended('shop_draft:' || ph, 0));
  if exists (select 1 from shop_drafts where owner_phone = ph and claimed_at is null and cancelled_at is null) then
    raise exception 'فيه محل مستني صاحبه على الرقم ده بالفعل.' using errcode = 'P0001';
  end if;
  -- the number already runs a shop: a second one is a branch, and only its owner adds it
  select s.name || ' (' || coalesce(s.shop_code::text, '-') || ')' into dup
    from shops s join profiles p on p.id = s.owner_id
    where s.deleted_at is null and p.deleted_at is null and p.phone_verified and p.phone in (ph, booking_phone_key(ph)) limit 1;
  if dup is not null then
    raise exception 'الرقم ده عنده محل على احلقلي: %. لو عايز فرع، صاحبه يضيفه من حسابه.', dup using errcode = 'P0001', hint = 'duplicate_shop';
  end if;
  if not coalesce(p_confirm, false) then
    select x.name into dup from (
      select s.name || ' (' || coalesce(s.shop_code::text, '-') || ')' as name from shops s
        where s.deleted_at is null
          and (s.contact_phone in (ph, booking_phone_key(ph)) or (ar_norm(s.name) = ar_norm(p_shop_name) and km_between(s.lat, s.lng, p_lat, p_lng) <= 0.5))
      union all
      select d.shop_name from shop_drafts d
        where d.claimed_at is null and d.cancelled_at is null
          and ar_norm(d.shop_name) = ar_norm(p_shop_name) and km_between(d.lat, d.lng, p_lat, p_lng) <= 0.5) x limit 1;
    if dup is not null then
      raise exception 'فيه محل شبهه متسجل: %. لو ده محل تاني، سجّله برضه.', dup using errcode = 'P0001', hint = 'confirm_needed';
    end if;
  end if;
  insert into shop_drafts (created_by, owner_name, owner_phone, shop_name, city_id, area, lat, lng, plan, note, consent_via, consent_at)
  values (auth.uid(), btrim(p_owner_name), ph, btrim(p_shop_name), p_city, left(btrim(p_area), 200),
          p_lat, p_lng, p_plan, left(btrim(coalesce(p_note, '')), 300), p_consent, now())
  returning id into did;
  return did;
end $$;

-- live version: 20261215001651_admin_shop_drafts.sql, plus the invite, the consent and the refusal
create or replace function admin_shop_drafts() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object(
      'id', d.id, 'owner_name', d.owner_name, 'owner_phone', d.owner_phone, 'shop_name', d.shop_name, 'area', d.area,
      'city', c.name, 'governorate', g.name, 'plan', d.plan, 'note', d.note, 'created_at', d.created_at, 'by', coalesce(p.full_name, ''),
      'consent_via', d.consent_via, 'invited_at', d.invited_at, 'invite_expires_at', d.invite_expires_at,
      'invite_opened_at', d.invite_opened_at, 'invite_count', d.invite_count,
      'claimed_at', d.claimed_at, 'claimed_shop_id', d.claimed_shop_id, 'cancelled_at', d.cancelled_at,
      'state', case when d.claimed_at is not null then 'claimed' when d.declined_at is not null then 'declined'
                    when d.cancelled_at is not null then 'cancelled' else 'open' end)
    order by (d.claimed_at is null and d.cancelled_at is null) desc, d.created_at desc)
    from (select * from shop_drafts order by created_at desc limit 200) d
    left join profiles p on p.id = d.created_by
    left join eg_cities c on c.id = d.city_id
    left join eg_governorates g on g.code = c.governorate), '[]'::jsonb);
end $$;

-- live version: 20261215001651_admin_shop_drafts.sql, with the new permission
create or replace function admin_shop_draft_cancel(p_draft uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not platform_can('shops.assist', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  update shop_drafts set cancelled_at = now(), cancelled_by = auth.uid()
   where id = p_draft and claimed_at is null and cancelled_at is null;
  if not found then raise exception 'المحل ده اتربط أو اتلغى بالفعل.' using errcode = 'P0001'; end if;
end $$;

-- A new link for the owner. It ends after 7 days, a newer one replaces it, and it is dead once the shop is taken.
-- It only tells the owner what waits for him: taking the shop still needs his own verified phone.
create function admin_shop_draft_invite(p_draft uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d shop_drafts; token text := replace(gen_random_uuid()::text, '-', '');
begin
  if not platform_can('shops.assist', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select * into d from shop_drafts where id = p_draft for update;
  if d.id is null or d.claimed_at is not null or d.cancelled_at is not null then
    raise exception 'المحل ده اتربط أو اتلغى بالفعل.' using errcode = 'P0001';
  end if;
  if d.invited_at > now() - interval '1 minute' then raise exception 'استنى دقيقة قبل ما تعمل دعوة تانية.' using errcode = 'P0001'; end if;
  if d.invite_count >= 10 then raise exception 'المحل ده اتعمله 10 دعوات. كلم صاحبه أو الغيه.' using errcode = 'P0001'; end if;
  update shop_drafts set invite_hash = encode(sha256(token::bytea), 'hex'), invited_at = now(), invite_expires_at = now() + interval '7 days',
    invite_count = invite_count + 1, invite_opened_at = null where id = d.id;
  return jsonb_build_object('token', token, 'expires_at', now() + interval '7 days');
end $$;

-- The visitor's side of the link: the shop's name and the last two digits of the number to sign up with, nothing else.
create function shop_invite_open(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d shop_drafts;
begin
  if coalesce(p_token, '') ~ '^[0-9a-f]{32}$' then
    select * into d from shop_drafts where invite_hash = encode(sha256(p_token::bytea), 'hex')
      and claimed_at is null and cancelled_at is null and invite_expires_at > now();
  end if;
  -- one answer for wrong, old, replaced and used links
  if d.id is null then return jsonb_build_object('state', 'ended'); end if;
  if d.invite_opened_at is null then update shop_drafts set invite_opened_at = now() where id = d.id and invite_opened_at is null; end if;
  return jsonb_build_object('state', 'open', 'shop_name', d.shop_name, 'phone_end', right(d.owner_phone, 2));
end $$;

-- «مش محلي»: the person who holds the number says no, and the draft is closed.
create function decline_shop_draft(p_draft uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_user();
  update shop_drafts set declined_at = now(), cancelled_at = now(), cancelled_by = auth.uid()
   where id = p_draft and owner_phone = my_verified_phone() and claimed_at is null and cancelled_at is null;
  if not found then raise exception 'مفيش محل مستنيك بالرقم ده.' using errcode = 'P0001'; end if;
end $$;

-- ============================================================ assisted against self-registered
-- Shops and drafts made in the last p_days days, without test shops. Live and paying are separate steps: a shop with a
-- chosen plan is not a paying shop.
create function admin_assisted_stats(p_days int default 30) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare since timestamptz := now() - make_interval(days => p_days);
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_days is null or p_days not between 1 and 366 then raise exception 'الفترة غير صالحة.' using errcode = '22023'; end if;
  return jsonb_build_object(
    'shops', (select jsonb_build_object('all', count(*), 'assisted', count(*) filter (where exists (select 1 from shop_drafts d where d.claimed_shop_id = s.id)))
              from shops s where s.created_at >= since and s.deleted_at is null and not is_test_shop(s.id)),
    'staff', coalesce((select jsonb_agg(to_jsonb(x) order by x.saved desc, x.name) from (
        select coalesce(nullif(p.full_name, ''), '-') as name, count(*) as saved,
               count(*) filter (where d.invited_at is not null) as invited,
               count(*) filter (where d.claimed_at is not null) as claimed,
               count(*) filter (where s.is_verified and s.deleted_at is null and sub_state(s.id) in ('trial', 'active', 'grace')) as live,
               count(*) filter (where s.deleted_at is null and exists (select 1 from subscriptions su
                 where su.shop_id = s.id and su.status = 'active' and su.period_end > now())) as paying
        from shop_drafts d left join profiles p on p.id = d.created_by left join shops s on s.id = d.claimed_shop_id
        where d.created_at >= since and d.owner_phone not like '+20159999%'
        group by d.created_by, p.full_name) x), '[]'::jsonb));
end $$;

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function admin_shop_draft_create(text, text, text, int, text, double precision, double precision, text, text, text, boolean),
      admin_shop_draft_invite(uuid), shop_invite_open(text), decline_shop_draft(uuid), admin_assisted_stats(int) from public, anon, authenticated;
    grant execute on function admin_shop_draft_create(text, text, text, int, text, double precision, double precision, text, text, text, boolean),
      admin_shop_draft_invite(uuid), decline_shop_draft(uuid), admin_assisted_stats(int) to authenticated;
    grant execute on function shop_invite_open(text) to anon, authenticated;
  end if;
end $$;
