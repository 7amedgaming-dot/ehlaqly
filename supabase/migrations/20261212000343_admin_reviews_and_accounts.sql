-- Admin 2.0 §17 and §15 (owner, 2026-12-09).
-- admin_reviews_search: every review, searched by shop or customer first name, filtered by stars and state
--   (visible / hidden / reported), with the open report count, whether the booking really finished, and a summary
--   (average, count per star). Reviews are only hidden or shown again with a reason (admin_review_hide, audited);
--   there is still no delete, and a low rating alone is never a reason.
-- admin_review_history: the moderation trail of one review from platform_audit_log.
-- admin_account_detail: one account for staff with «accounts.read»: role, sign-up and last sign-in, devices with
--   notifications on, bookings by status, shops owned or worked in, reviews written, support tickets, deletion.
--   Phone as the last 4 digits only; no e-mail, tokens or device keys.

create or replace function admin_reviews_search(p_q text default null, p_stars int default null, p_state text default null,
  p_before timestamptz default null, p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare q text := nullif(left(btrim(coalesce(p_q, '')), 80), '');
begin
  if not platform_can('moderation') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_state is not null and p_state not in ('visible', 'hidden', 'reported') then raise exception 'الحالة مش مظبوطة.' using errcode = 'P0001'; end if;
  return (with base as (
      select r.*, s.name as shop, coalesce(nullif(split_part(trim(p.full_name), ' ', 1), ''), 'زبون') as customer,
             (select count(*) from safety_reports sr where sr.kind = 'review' and sr.content_id = r.safety_id::text and sr.resolved_at is null) as reports,
             exists (select 1 from tickets t where t.id = r.ticket_id and t.status in ('done', 'paid')) as verified
      from reviews r join shops s on s.id = r.shop_id left join profiles p on p.id = r.customer_id
      where (q is null or strpos(lower(s.name), lower(q)) > 0 or strpos(lower(coalesce(p.full_name, '')), lower(q)) > 0)
    ), filtered as (
      select * from base
      where (p_stars is null or stars = p_stars)
        and (p_state is null or (p_state = 'hidden' and hidden) or (p_state = 'visible' and not hidden) or (p_state = 'reported' and reports > 0))
    )
    select jsonb_build_object(
      'summary', (select jsonb_build_object('n', count(*), 'avg', round(avg(stars) filter (where not hidden), 2),
                    'hidden', count(*) filter (where hidden), 'reported', count(*) filter (where reports > 0),
                    'by_stars', (select coalesce(jsonb_object_agg(stars, c), '{}'::jsonb) from (select stars, count(*) c from base group by 1) x))
                  from base),
      'items', coalesce((select jsonb_agg(jsonb_build_object('ticket_id', f.ticket_id, 'shop', f.shop, 'shop_id', f.shop_id, 'name', f.customer,
                  'stars', f.stars, 'comment', f.comment, 'reply', f.reply, 'hidden', f.hidden, 'hidden_reason', f.hidden_reason,
                  'at', f.created_at, 'edited_at', f.edited_at, 'reports', f.reports, 'verified', f.verified) order by f.created_at desc)
        from (select * from filtered where p_before is null or created_at < p_before
              order by created_at desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) f), '[]'::jsonb)));
end $$;

create or replace function admin_review_history(p_ticket uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('moderation') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('at', l.at, 'by', coalesce(p.full_name, ''),
      'hidden', (l.after ->> 'hidden')::boolean, 'reason', l.after ->> 'hidden_reason') order by l.id desc)
    from platform_audit_log l left join profiles p on p.id = l.actor
    where l.target_table = 'reviews' and l.target_id = p_ticket::text and l.action = 'update'
      and (l.before ->> 'hidden') is distinct from (l.after ->> 'hidden')), '[]'::jsonb);
end $$;

create or replace function admin_account_detail(p_user uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare p profiles;
begin
  if not platform_can('accounts.read') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select * into p from profiles where id = p_user;
  if p.id is null then raise exception 'الحساب ده مش موجود.' using errcode = 'P0001'; end if;
  return jsonb_build_object(
    'id', p.id, 'name', p.full_name, 'role', p.role, 'platform_role', platform_role(p.id),
    'phone_last4', case when p.phone is null then null else right(regexp_replace(p.phone, '\D', '', 'g'), 4) end,
    'phone_verified', p.phone_verified, 'created_at', p.created_at, 'deleted_at', p.deleted_at, 'terms_version', p.terms_version,
    'last_sign_in', (select to_jsonb(au) ->> 'last_sign_in_at' from auth.users au where au.id = p.id),
    'devices', (select count(*) from push_subs where user_id = p.id),
    'bookings', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from tickets where customer_id = p.id group by 1) x),
    'last_booking', (select max(created_at) from tickets where customer_id = p.id),
    'recent', (select coalesce(jsonb_agg(jsonb_build_object('id', coalesce(x.group_id, x.id), 'shop', x.shop, 'status', x.status, 'at', x.created_at) order by x.created_at desc), '[]'::jsonb)
               from (select t.id, t.group_id, s.name as shop, t.status, t.created_at from tickets t join shops s on s.id = t.shop_id
                     where t.customer_id = p.id order by t.created_at desc limit 10) x),
    'shops', (select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'as', k, 'deleted', s.deleted_at is not null)), '[]'::jsonb) from (
                select id, 'owner' as k from shops where owner_id = p.id
                union select shop_id, 'worker' from chairs where profile_id = p.id) l join shops s on s.id = l.id),
    'reviews', (select count(*) from reviews where customer_id = p.id),
    'support', (select jsonb_build_object('open', count(*) filter (where status = 'open'), 'all', count(*)) from support_tickets where requester = p.id),
    'reports_made', (select count(*) from safety_reports where reporter = p.id));
end $$;

do $$ begin
  revoke all on function admin_reviews_search(text, int, text, timestamptz, int), admin_review_history(uuid), admin_account_detail(uuid) from public, anon;
  grant execute on function admin_reviews_search(text, int, text, timestamptz, int), admin_review_history(uuid), admin_account_detail(uuid) to authenticated;
end $$;
