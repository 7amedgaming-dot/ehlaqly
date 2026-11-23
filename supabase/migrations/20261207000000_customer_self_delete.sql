-- #18: a CUSTOMER deletes their own account. Barbers, shop owners and admins can't: their deletion goes through
-- the احلقلي management dashboard (product decision), because a shop, its bookings, team and invoices must be
-- handled on purpose.
--
-- The account is anonymised, not physically removed: shops' booking history, reviews and invoices point at it
-- and stay correct (reviews show «زبون»). Everything personal is wiped. The login itself is disabled and the phone
-- freed by the server route /api/account/delete right after this runs.

alter table profiles add column if not exists deleted_at timestamptz;

create or replace function delete_my_account() returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); p profiles; t record; h record;
begin
  select * into p from profiles where id = u for update;
  if p.id is null or p.deleted_at is not null then return; end if;   -- nothing to do, or already done: safe to repeat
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
