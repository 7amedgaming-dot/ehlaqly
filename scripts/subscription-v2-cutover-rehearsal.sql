-- STAGING ONLY: rehearse a fresh, locked legacy snapshot without activating V2.
-- The deliberate private SQLSTATE rolls back the inner transaction, including
-- capture writes and locks. Never remove the rollback or run on production.
do $rehearsal$
declare
  at_ timestamptz := statement_timestamp();
  report jsonb;
  expected_count int;
  before_state jsonb;
  after_state jsonb;
  role_ text;
begin
  if (select v2_enabled from subscription_v2.release_gate where singleton) is distinct from false then
    raise exception 'V2 gate must be OFF';
  end if;
  select jsonb_build_array(
    (select to_jsonb(g) from subscription_v2.release_gate g where singleton),
    (select coalesce(jsonb_agg(to_jsonb(p) order by p.shop_id),'[]') from subscription_v2.entitlement_pins p),
    (select coalesce(jsonb_agg(to_jsonb(c) order by c.shop_id),'[]') from subscription_v2.legacy_subscription_candidates c),
    (select coalesce(jsonb_agg(to_jsonb(q) order by q.invoice_id),'[]') from subscription_v2.legacy_pending_invoice_terms q)
  ) into before_state;
  begin
    perform set_config('lock_timeout','2s',true);
    -- NOWAIT: never hold up an active staging billing writer.
    lock table public.plans, public.shops, public.subscriptions,
      public.shop_plan_overrides, public.invoices in share mode nowait;
    if exists (
      select 1 from public.invoices i
      left join subscription_v2.invoice_versions v on v.invoice_id=i.id
      where i.status='pending' and (v.invoice_id is null or v.catalog_revision is null
        or v.quote_core is distinct from subscription_v2.invoice_quote_core(i))
    ) then raise exception 'Pending invoice requires reconciliation'; end if;
    report := subscription_v2.prepare_legacy_pins();
    select count(*) into expected_count
    from public.shops sh
    cross join lateral public.effective_subscription(sh.id,at_) s
    where sh.deleted_at is null and s.plan is not null
      and public.sub_state(sh.id,at_) in ('active','trial','grace');
    if (report->>'prepared_pins')::int is distinct from expected_count
       or (select count(*) from subscription_v2.entitlement_pins) <> expected_count
    then raise exception 'Fresh pin count does not match eligible shops'; end if;
    if exists (
      select 1 from public.shops sh
      cross join lateral public.effective_subscription(sh.id,at_) s
      left join subscription_v2.entitlement_pins p on p.shop_id=sh.id
      where sh.deleted_at is null and s.plan is not null
        and public.sub_state(sh.id,at_) in ('active','trial','grace')
        and (p.shop_id is null or p.main_shop_id is distinct from coalesce(sh.main_shop_id,sh.id)
          or p.plan_key is distinct from s.plan or p.valid_from>at_ or p.valid_until<=at_
          or p.effective_plan is distinct from to_jsonb(public.plan_for_shop(sh.id,s.plan)))
    ) then raise exception 'Fresh pin terms do not match effective legacy plan'; end if;
    foreach role_ in array array['anon','authenticated','service_role'] loop
      if has_function_privilege(role_,'subscription_v2.prepare_legacy_pins()','EXECUTE')
        or has_table_privilege(role_,'subscription_v2.entitlement_pins','SELECT,INSERT,UPDATE,DELETE')
      then raise exception 'Private snapshot exposed'; end if;
    end loop;
    raise exception using errcode='ZV201', message='Expected rehearsal rollback';
  exception when sqlstate 'ZV201' then
    null;
  end;
  select jsonb_build_array(
    (select to_jsonb(g) from subscription_v2.release_gate g where singleton),
    (select coalesce(jsonb_agg(to_jsonb(p) order by p.shop_id),'[]') from subscription_v2.entitlement_pins p),
    (select coalesce(jsonb_agg(to_jsonb(c) order by c.shop_id),'[]') from subscription_v2.legacy_subscription_candidates c),
    (select coalesce(jsonb_agg(to_jsonb(q) order by q.invoice_id),'[]') from subscription_v2.legacy_pending_invoice_terms q)
  ) into after_state;
  if before_state is distinct from after_state then raise exception 'Rehearsal leaked changes'; end if;
end $rehearsal$;
