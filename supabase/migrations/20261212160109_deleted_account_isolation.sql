-- #356: fail closed for a deleted profile even when the JWT still has a live Auth session.
-- No user rows or Auth identities are changed by this migration.
create or replace function public.session_alive() returns boolean
language plpgsql stable security definer set search_path = public as $$
declare sid text := nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id';
begin
  if auth.uid() is not null and exists (
    select 1 from public.profiles where id = auth.uid() and deleted_at is not null
  ) then return false; end if;
  if sid is null or to_regclass('auth.sessions') is null then return true; end if;
  if sid !~ '^[0-9a-fA-F-]{36}$' then return false; end if;
  return exists (select 1 from auth.sessions s where s.id = sid::uuid);
end $$;

-- Restrictive policies supplement, not replace, the existing ownership/visibility policies.
-- Anonymous visitors and service-role maintenance remain unchanged.
create policy live_account_guard on public.booking_chat_events as restrictive for all to authenticated
  using ((select public.session_alive())) with check ((select public.session_alive()));
create policy live_account_guard on public.chairs as restrictive for all to authenticated
  using ((select public.session_alive())) with check ((select public.session_alive()));
create policy live_account_guard on public.invoices as restrictive for all to authenticated
  using ((select public.session_alive())) with check ((select public.session_alive()));
create policy live_account_guard on public.listing_requests as restrictive for all to authenticated
  using ((select public.session_alive())) with check ((select public.session_alive()));
create policy live_account_guard on public.notifications as restrictive for all to authenticated
  using ((select public.session_alive())) with check ((select public.session_alive()));
create policy live_account_guard on public.profiles as restrictive for all to authenticated
  using ((select public.session_alive())) with check ((select public.session_alive()));
create policy live_account_guard on public.push_tokens as restrictive for all to authenticated
  using ((select public.session_alive())) with check ((select public.session_alive()));
create policy live_account_guard on public.recovery_emails as restrictive for all to authenticated
  using ((select public.session_alive())) with check ((select public.session_alive()));
create policy live_account_guard on public.reviews as restrictive for all to authenticated
  using ((select public.session_alive())) with check ((select public.session_alive()));
create policy live_account_guard on public.shop_pay_settings as restrictive for all to authenticated
  using ((select public.session_alive())) with check ((select public.session_alive()));
create policy live_account_guard on public.shop_usage as restrictive for all to authenticated
  using ((select public.session_alive())) with check ((select public.session_alive()));
create policy live_account_guard on public.shops as restrictive for all to authenticated
  using ((select public.session_alive())) with check ((select public.session_alive()));
create policy live_account_guard on public.subscriptions as restrictive for all to authenticated
  using ((select public.session_alive())) with check ((select public.session_alive()));
create policy live_account_guard on public.tickets as restrictive for all to authenticated
  using ((select public.session_alive())) with check ((select public.session_alive()));
create policy live_account_guard on public.user_settings as restrictive for all to authenticated
  using ((select public.session_alive())) with check ((select public.session_alive()));
 
-- Preserve repeat-delete behavior without reopening the retired identity's other RPCs.
create or replace function delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); p profiles; t record; h record;
begin
  if u is null then raise exception 'لازم تسجل دخول الأول.' using errcode = 'P0001'; end if;
  select * into p from profiles where id = u for update;
  -- Allow only an idempotent retry for the already-retired caller. All active-account
  -- deletions still require a live session and the original customer-only authorization.
  if p.deleted_at is not null then return; end if;
  perform require_live_session();
  if p.id is null then return; end if;
  if p.role <> 'customer' or exists (select 1 from shops where owner_id = u) or exists (select 1 from chairs where profile_id = u) then
    raise exception 'حساب الحلاق أو صاحب المحل بيتمسح عن طريق إدارة احلقلي. ابعت طلب المسح من نفس الصفحة.' using errcode = 'P0001';
  end if;

  -- live bookings and home-visit requests are cancelled (the shops are told as usual)
  for t in select distinct on (coalesce(group_id, id)) id from tickets
           where customer_id = u and status in ('requested', 'booked', 'queued', 'called') loop
    begin perform cancel(t.id);
    exception when others then update tickets set status = 'cancelled' where id = t.id;
    end;
  end loop;
  for h in select id from home_requests where customer_id = u and status in ('open', 'booked') loop
    begin perform home_cancel(h.id);
    exception when others then update home_requests set status = 'cancelled' where id = h.id;
    end;
  end loop;

  -- personal data out; records the shops keep stay, without a name or a number
  update tickets set name = 'زبون', phone = null where customer_id = u;
  update home_requests set address = '', notes = '' where customer_id = u;
  update home_messages set body = '—' where sender = u;
  delete from favorites where customer_id = u;
  delete from push_subs where user_id = u;
  delete from push_tokens where user_id = u;
  delete from recovery_emails where user_id = u;
  delete from notifications where user_id = u;
  delete from booking_requests where customer_id = u;
  update profiles set full_name = 'زبون', phone = null, phone_verified = false, deleted_at = now() where id = u;
end $$;

-- Startup and OAuth callback use whoami before loading the profile. Refuse the old
-- session explicitly, rather than treating its newly hidden profile as a fresh signup.
create or replace function public.whoami() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is not null then perform require_live_session(); end if;
  return jsonb_build_object('id', auth.uid(), 'role', (select role from profiles where id = auth.uid()),
                            'is_admin', platform_role(auth.uid()) is not null);
end $$;
