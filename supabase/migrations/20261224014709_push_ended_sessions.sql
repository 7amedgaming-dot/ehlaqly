-- fix: a device whose sign-in was ended elsewhere keeps getting the account's notifications (L05-18)
-- Signing out on the device itself ends its subscription in the browser (#836). A lost phone, signed out from
-- another device, only did so when the site was opened on it. Now a device is saved with its session, and
-- push_claim, which runs before every send, forgets the devices whose session is gone.
-- Devices saved before this have no session until the site is next opened on them: they are forgotten only
-- when the person has no session left at all. The same goes for the Android app's tokens.

alter table push_subs add column if not exists session_id uuid;

create or replace function push_subscribe(p_endpoint text, p_p256dh text, p_auth text) returns void
language plpgsql security definer set search_path = public as $$
declare
  u uuid := require_user();
  sid uuid := (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id')::uuid;
begin
  if not exists (select 1 from profiles where id = u) then raise exception 'كمّل بيانات حسابك الأول.' using errcode = 'P0001'; end if;
  if not push_endpoint_ok(p_endpoint) then
    raise exception 'الجهاز ده مش بيدعم الإشعارات.' using errcode = 'P0001', hint = 'push_endpoint';
  end if;
  insert into push_subs (endpoint, user_id, p256dh, auth, session_id) values (p_endpoint, u, p_p256dh, p_auth, sid)
  on conflict (endpoint) do update set user_id = u, p256dh = excluded.p256dh, auth = excluded.auth, session_id = excluded.session_id, created_at = now();
  -- keep the newest 5 devices per person
  delete from push_subs where user_id = u and endpoint not in (select endpoint from push_subs where user_id = u order by created_at desc limit 5);
end $$;

/** Server: the notifications to push now, claimed so two runs don't send the same one. */
create or replace function push_claim(p_limit int default 200) returns setof notifications
language plpgsql security definer set search_path = public as $$
begin
  -- too old to be useful as a push: stop trying
  update notifications set failed_at = now()
  where sent_at is null and failed_at is null and created_at < now() - interval '30 minutes';
  -- devices that were signed out: only the people about to be notified are looked at
  if to_regclass('auth.sessions') is not null then
    delete from push_subs d
    where d.user_id in (select w.user_id from notifications w where w.sent_at is null and w.failed_at is null)
      and not exists (select 1 from auth.sessions s where s.user_id = d.user_id and (d.session_id is null or s.id = d.session_id));
    delete from push_tokens d
    where d.user_id in (select w.user_id from notifications w where w.sent_at is null and w.failed_at is null)
      and not exists (select 1 from auth.sessions s where s.user_id = d.user_id);
  end if;
  return query
    update notifications n set claimed_at = now(), attempts = n.attempts + 1
    where n.id in (select x.id from notifications x
                   where x.sent_at is null and x.failed_at is null
                     and (x.claimed_at is null or x.claimed_at < now() - interval '50 seconds')
                   order by x.id limit least(greatest(coalesce(p_limit, 200), 1), 500)
                   for update skip locked)
    returning n.*;
end $$;
