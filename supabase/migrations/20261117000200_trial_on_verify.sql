-- The 7-day free trial starts when the team activates the shop, not at sign-up,
-- so days spent waiting for review don't eat into the barber's trial.
create or replace function admin_set_verified(p_shop uuid, p_verified boolean) returns void
language plpgsql security definer set search_path = public as $$
declare was boolean;
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select is_verified into was from shops where id = p_shop for update;
  update shops set is_verified = p_verified where id = p_shop;
  if p_verified and not coalesce(was, false) then
    update subscriptions set trial_ends_at = greatest(coalesce(trial_ends_at, now()), now() + interval '7 days'), updated_at = now()
    where shop_id = p_shop and status = 'trial';
  end if;
end $$;
