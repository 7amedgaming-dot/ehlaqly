-- Commercial phase 8 (#501): the admin edits a V2 plan's limits (customers a month, staff, chairs).
-- Like a V2 price edit, a change makes a new immutable plan version and selects it: shops on a trial
-- follow it at once, a paid shop keeps the version it paid for until its next payment.
-- Names are not edited here: most screens read the name from the shared plans table.
-- Same rules as admin_set_plan_limits / admin_set_plan for legacy plans; empty = no limit.

create function admin_v2_set_offer_limits(p_plan text, p_monthly_tickets int, p_max_staff int, p_max_chairs int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o subscription_v2.offer_versions; v subscription_v2.plan_versions; next_rev int; patch jsonb;
begin
  if not platform_can('plans.edit', true) then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select * into o from subscription_v2.offer_versions where plan_key = p_plan for update;
  if not found then raise exception 'الباقة دي مش موجودة.' using errcode = 'P0001', hint = 'plan_not_found'; end if;
  if p_monthly_tickets is not null and p_monthly_tickets not between 1 and 1000000 then
    raise exception 'عدد العملاء في الشهر لازم يكون رقم موجب، أو فاضي يعني من غير حد.' using errcode = 'P0001', hint = 'bad_limit';
  end if;
  if p_max_staff is not null and p_max_staff not between 0 and 10000 then raise exception 'عدد العمال مش مظبوط.' using errcode = 'P0001', hint = 'bad_limit'; end if;
  if p_max_chairs is not null and p_max_chairs not between 1 and 10000 then raise exception 'عدد الكراسي مش مظبوط.' using errcode = 'P0001', hint = 'bad_limit'; end if;
  select * into v from subscription_v2.plan_versions where plan_key = o.plan_key and revision = o.revision;
  patch := jsonb_build_object('monthly_tickets', p_monthly_tickets, 'max_staff', p_max_staff, 'max_chairs', p_max_chairs);
  if v.snapshot || patch <> v.snapshot then
    select max(revision) + 1 into next_rev from subscription_v2.plan_versions where plan_key = p_plan;
    insert into subscription_v2.plan_versions (plan_key, revision, source_key, state, snapshot, included_shops, annual_months, quota_basis)
    values (v.plan_key, next_rev, v.source_key, v.state, v.snapshot || patch, v.included_shops, v.annual_months, v.quota_basis);
    update subscription_v2.offer_versions set revision = next_rev, selected_at = statement_timestamp() where plan_key = p_plan;
  end if;
  return (select x from jsonb_array_elements(admin_v2_offers()->'offers') x where x->>'key' = p_plan);
end $$;

revoke all on function admin_v2_set_offer_limits(text, int, int, int) from public, anon, authenticated;
grant execute on function admin_v2_set_offer_limits(text, int, int, int) to authenticated;
