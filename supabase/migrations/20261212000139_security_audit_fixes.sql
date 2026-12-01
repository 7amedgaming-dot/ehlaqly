-- security audit fixes (docs/SECURITY_AUDIT.md, findings F-01 and F-02)
--
-- F-01 (Medium): push_subscribe accepted any https:// address as a push endpoint. /api/push/flush then sent
--   a POST to that address from the server (blind SSRF: an attacker signed in, even with «دخول سريع», could make
--   the server call any host it can reach). Now only the browser push services are accepted.
-- F-02 (Medium): shop_pay_settings was readable by everyone (policy pay_read using true): anyone could list
--   every shop owner's Vodafone Cash number and InstaPay handle through the REST API, also for hidden or deleted
--   shops. No screen reads the table directly (the shop page shows only which methods exist, through
--   shop_public). Now: the shop's own team, the platform admin, and a customer with a booking at that shop.

-- F-01 -------------------------------------------------------------------------------------------------
create or replace function push_endpoint_ok(p text) returns boolean
language sql immutable set search_path = public as $$
  select coalesce(p, '') ~ ('^https://(fcm\.googleapis\.com|android\.googleapis\.com|updates\.push\.services\.mozilla\.com'
                             '|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/')
     and length(p) <= 800
$$;

-- live version: 20261121000000_shop_tools.sql, plus the endpoint check
create or replace function push_subscribe(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user();
begin
  if not exists (select 1 from profiles where id = u) then raise exception 'كمّل بيانات حسابك الأول.' using errcode = 'P0001'; end if;
  if not push_endpoint_ok(p_endpoint) then
    raise exception 'الجهاز ده مش بيدعم الإشعارات.' using errcode = 'P0001', hint = 'push_endpoint';
  end if;
  insert into push_subs (endpoint, user_id, p256dh, auth) values (p_endpoint, u, p_p256dh, p_auth)
  on conflict (endpoint) do update set user_id = u, p256dh = excluded.p256dh, auth = excluded.auth, created_at = now();
  -- keep the newest 5 devices per person
  delete from push_subs where user_id = u and endpoint not in (select endpoint from push_subs where user_id = u order by created_at desc limit 5);
end $$;

-- rows saved before the check: drop any address that is not a push service
delete from push_subs where not push_endpoint_ok(endpoint);
alter table push_subs drop constraint if exists push_subs_endpoint_service;
alter table push_subs add constraint push_subs_endpoint_service check (push_endpoint_ok(endpoint));

-- F-02 -------------------------------------------------------------------------------------------------
drop policy if exists pay_read on shop_pay_settings;
create policy pay_read on shop_pay_settings for select using (
  is_shop_owner(shop_id) or is_shop_staff(shop_id) or is_admin()
  or exists (select 1 from tickets t where t.shop_id = shop_pay_settings.shop_id and t.customer_id = auth.uid()
             and t.status in ('booked', 'queued', 'called', 'serving', 'done'))
);

do $$ begin
  revoke all on function push_endpoint_ok(text) from public, anon, authenticated;
end $$;
