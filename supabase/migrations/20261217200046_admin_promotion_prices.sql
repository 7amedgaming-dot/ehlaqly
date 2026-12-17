-- Commercial phase 8 (#501): the admin edits the verification / advertising prices (Q-06/Q-07).
-- An order copies the price when it is made, so a change applies to new orders only.
-- Durations, scope and capacity stay owner decisions in code; only the price is editable here.

create function admin_set_promotion_price(p_code text, p_price int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare f subscription_v2.promotion_offers;
begin
  if not platform_can('plans.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_price is null or p_price not between 50 and 100000 or p_price % 50 <> 0 then
    raise exception 'السعر لازم يكون من 50 لـ 100000 جنيه ومن مضاعفات الـ 50.' using errcode = 'P0001', hint = 'bad_price';
  end if;
  update subscription_v2.promotion_offers set price = p_price where code = p_code returning * into f;
  if not found then raise exception 'العرض ده مش موجود.' using errcode = 'P0001', hint = 'plan_not_found'; end if;
  return to_jsonb(f);
end $$;

create trigger platform_audit after update on subscription_v2.promotion_offers
  for each row execute function public.platform_audit_row('always', 'code');

revoke all on function admin_set_promotion_price(text, int) from public, anon, authenticated;
grant execute on function admin_set_promotion_price(text, int) to authenticated;
