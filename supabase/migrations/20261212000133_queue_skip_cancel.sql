-- Queue actions for the shop (owner's master plan R11.4: «تخطي لآخر الدور … إلغاء بسبب»):
--   * shop_queue_skip(ticket): a waiting customer goes to the end of the queue (they are told).
--   * shop_queue_cancel(ticket, reason): the shop cancels a waiting turn or a confirmed appointment with a reason
--     the customer sees; a chair that was waiting for them is freed. A reason is required.
-- Staff only; the shop row is locked and the queue settled afterwards, like the other desk actions.

create or replace function shop_queue_skip(p_ticket uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets; last_ int;
begin
  select * into t from tickets where id = p_ticket;
  if t.id is null or t.status <> 'queued' then raise exception 'الزبون ده مش في الدور.' using errcode = 'P0001'; end if;
  perform require_staff(t.shop_id);
  perform lock_shop(t.shop_id);
  select coalesce(max(queue_pos), 0) into last_ from tickets where shop_id = t.shop_id and status = 'queued';
  update tickets set queue_pos = last_ + 1 where id = t.id;
  if t.customer_id is not null then
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'دورك اتأخر', 'المحل رجّع دورك لآخر الدور. تابع وقتك من صفحة الحجز.');
  end if;
  perform settle_shop(t.shop_id, now());
end $$;

create or replace function shop_queue_cancel(p_ticket uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets; why text := nullif(left(trim(coalesce(p_reason, '')), 200), '');
begin
  select * into t from tickets where id = p_ticket;
  if t.id is null or t.status not in ('queued', 'called', 'booked') then raise exception 'الدور ده مش شغال.' using errcode = 'P0001'; end if;
  perform require_staff(t.shop_id);
  if why is null then raise exception 'اكتب سبب الإلغاء.' using errcode = 'P0001'; end if;
  perform lock_shop(t.shop_id);
  update tickets set status = 'cancelled', reject_reason = why, responded_at = coalesce(responded_at, now()) where id = t.id;
  update chairs set status = 'free', ticket_id = null, ends_at = null, grace_until = null where ticket_id = t.id;
  if t.customer_id is not null then
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'المحل لغى دورك', 'السبب: ' || why);
  end if;
  perform settle_shop(t.shop_id, now());
end $$;

do $$
declare f text;
begin
  foreach f in array array['shop_queue_skip(uuid)', 'shop_queue_cancel(uuid,text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
