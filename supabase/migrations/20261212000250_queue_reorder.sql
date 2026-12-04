-- Phase 07, R11.4: drag and drop in the queue.
-- Appointment priority, «آخر الدور», «انقله لكرسي» and «الغي» with a reason already exist (133, 134). This adds
-- shop_queue_reorder(ticket, before): staff put a waiting customer right before another waiting one, or at the end
-- (before = null). The waiting customers are renumbered inside their current range of queue_pos, so a new arrival
-- (max + 1) still joins at the end. A customer moved later is told, like «آخر الدور».

create or replace function shop_queue_reorder(p_ticket uuid, p_before uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets; b tickets; ids uuid[]; old_i int; new_i int; base bigint;
begin
  select * into t from tickets where id = p_ticket;
  if t.id is null or t.status <> 'queued' then raise exception 'الزبون ده مش في الدور.' using errcode = 'P0001'; end if;
  perform require_staff(t.shop_id);
  if p_before = p_ticket then raise exception 'طلب مش مظبوط.' using errcode = 'P0001'; end if;
  perform lock_shop(t.shop_id);
  if p_before is not null then
    select * into b from tickets where id = p_before;
    if b.id is null or b.shop_id <> t.shop_id or b.status <> 'queued' then
      raise exception 'الزبون التاني مش في الدور.' using errcode = 'P0001';
    end if;
  end if;

  select array_agg(id order by queue_pos, id), min(queue_pos) into ids, base
    from tickets where shop_id = t.shop_id and status = 'queued';
  old_i := array_position(ids, t.id);
  ids := array_remove(ids, t.id);
  if p_before is null then ids := ids || t.id;
  else
    new_i := array_position(ids, p_before);
    ids := ids[1:new_i - 1] || t.id || ids[new_i:];
  end if;
  new_i := array_position(ids, t.id);

  update tickets k set queue_pos = base + o.i - 1
    from unnest(ids) with ordinality as o(id, i) where k.id = o.id and k.queue_pos is distinct from base + o.i - 1;

  if new_i > old_i and t.customer_id is not null then
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'دورك اتأخر', 'المحل غيّر ترتيب الدور. تابع وقتك من صفحة الحجز.');
  end if;
  perform settle_shop(t.shop_id, now());
end $$;

do $$ begin
  revoke all on function shop_queue_reorder(uuid, uuid) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function shop_queue_reorder(uuid, uuid) from anon;
    grant execute on function shop_queue_reorder(uuid, uuid) to authenticated;
  end if;
end $$;
