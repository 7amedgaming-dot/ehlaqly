-- Move a waiting customer to another chair, or to «any free chair» (owner's master plan R11.4: «نقل بين الكراسي»).
-- It sets the ticket's preferred chair; the queue logic (fill_shop) already gives a preferred chair's customer
-- to that chair, and falls back to any chair when the preferred one is on a break. Staff only.

create or replace function shop_queue_move(p_ticket uuid, p_chair uuid) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets;
begin
  select * into t from tickets where id = p_ticket;
  if t.id is null or t.status <> 'queued' then raise exception 'الزبون ده مش في الدور.' using errcode = 'P0001'; end if;
  perform require_staff(t.shop_id);
  if p_chair is not null and not exists (select 1 from chairs where id = p_chair and shop_id = t.shop_id) then
    raise exception 'الكرسي ده مش في محلك.' using errcode = 'P0001';
  end if;
  perform lock_shop(t.shop_id);
  update tickets set preferred_chair_id = p_chair where id = t.id;
  perform settle_shop(t.shop_id, now());
end $$;

do $$
begin
  revoke all on function shop_queue_move(uuid, uuid) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function shop_queue_move(uuid, uuid) from anon; end if;
  if exists (select 1 from pg_roles where rolname = 'authenticated') then grant execute on function shop_queue_move(uuid, uuid) to authenticated; end if;
end $$;
