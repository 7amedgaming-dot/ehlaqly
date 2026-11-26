-- «إلغي الطلب»: the owner cancels a plan order before sending the payment (T-A1).
-- Only a pending plan invoice with no payment sent; one already sent waits for the admin.
create or replace function plan_order_cancel(p_shop uuid) returns void
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform require_owner(p_shop);
  perform 1 from shops where id = p_shop for update;
  if exists (select 1 from invoices where shop_id = p_shop and status = 'pending' and submitted_at is not null) then
    raise exception 'بعت الدفعة بالفعل، وهي بتتراجع. استنى التأكيد.' using errcode = 'P0001', hint = 'payment_sent';
  end if;
  update invoices set status = 'void' where shop_id = p_shop and status = 'pending' and submitted_at is null;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'مفيش طلب اشتراك مفتوح.' using errcode = 'P0001', hint = 'no_order'; end if;
end $$;

do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function plan_order_cancel(uuid) from public, anon;
    grant execute on function plan_order_cancel(uuid) to authenticated;
  end if;
end $$;
