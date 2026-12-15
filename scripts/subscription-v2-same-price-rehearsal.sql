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
  matched_count bigint;
  invalid_count bigint;
  mismatch_count bigint;
  review_count bigint;
begin
  if (select v2_enabled from subscription_v2.release_gate where singleton) is distinct from false then
    raise exception 'V2 gate must be OFF';
  end if;
  select jsonb_build_array(
    (select coalesce(jsonb_agg(to_jsonb(s) order by s.shop_id),'[]') from public.subscriptions s),
    (select coalesce(jsonb_agg(to_jsonb(i) order by i.id),'[]') from public.invoices i),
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
    lock table subscription_v2.plan_versions, subscription_v2.release_gate,
      subscription_v2.offer_versions, subscription_v2.invoice_versions in share mode nowait;
    if (select v2_enabled from subscription_v2.release_gate where singleton) is distinct from false
       or exists (select 1 from subscription_v2.offer_versions)
    then raise exception 'Offers already selected or V2 enabled'; end if;
    select coalesce(sum(shops),0), coalesce(sum(unmatched_or_invalid),0),
      coalesce(sum(source_mismatch),0), coalesce(sum(rights_review_required),0)
    into matched_count, invalid_count, mismatch_count, review_count
    from (
      -- Q-02 same-price transition preflight. Read-only; never publish or migrate.
      -- Use the full standard recurring quote, never the introductory/discounted invoice.
      with at_time as (select statement_timestamp() as quote_at),
      latest as (
       select distinct on (plan_key) plan_key, revision, source_key, snapshot
       from subscription_v2.plan_versions where state='draft' order by plan_key,revision desc
      ), target as (
       select l.*, (subscription_v2.quote_version(plan_key,revision,'month',quote_at)->>'egp_full')::numeric as month_egp,
       (subscription_v2.quote_version(plan_key,revision,'year',quote_at)->>'egp_full')::numeric as year_egp
       from latest l cross join at_time
      ), eligible as (
       select sh.id, coalesce(sh.main_shop_id,sh.id) as main_id,s.plan,s.cycle,
       p.active as legacy_active, to_jsonb(public.plan_for_shop(sh.id,s.plan)) as terms,
       case when p.active then (public.plan_quote(s.plan,'month')->>'egp_full')::numeric end as month_egp,
       case when p.active then (public.plan_quote(s.plan,'year')->>'egp_full')::numeric end as year_egp
       from public.shops sh cross join at_time
       cross join lateral public.effective_subscription(sh.id,quote_at) s
       left join public.plans p on p.key=s.plan
       where sh.deleted_at is null and s.plan is not null
       and public.sub_state(sh.id,quote_at) in ('active','trial','grace')
      ), matched as (
       select e.*, m.n, m.target_key, m.target_revision, m.source_key, m.target_terms
       from eligible e cross join lateral (
       select count(*) as n, min(t.plan_key) as target_key, min(t.revision) as target_revision,
       min(t.source_key) as source_key, (jsonb_agg(t.snapshot order by t.plan_key,t.revision)->0) as target_terms
       from target t where t.month_egp=e.month_egp and t.year_egp=e.year_egp
       ) m
      )
      select plan as legacy_plan,month_egp,year_egp,
       case when n=1 then target_key end as target_plan,
       case when n=1 then target_revision end as target_revision,
       count(*) as shops,count(*) filter(where id=main_id) as main_shops,
       count(*) filter(where n<>1 or legacy_active is distinct from true or cycle not in ('month','year') or cycle is null) as unmatched_or_invalid,
       count(*) filter(where n=1 and source_key is distinct from plan) as source_mismatch,
       count(*) filter(where n=1 and (
        ((target_terms->>'monthly_tickets') is not null and ((terms->>'monthly_tickets') is null or (terms->>'monthly_tickets')::int>(target_terms->>'monthly_tickets')::int))
        or ((target_terms->>'max_staff') is not null and ((terms->>'max_staff') is null or (terms->>'max_staff')::int>(target_terms->>'max_staff')::int))
        or ((target_terms->>'max_chairs') is not null and ((terms->>'max_chairs') is null or (terms->>'max_chairs')::int>(target_terms->>'max_chairs')::int))
        or not coalesce((target_terms->'features') @> (terms->'features'),false)
       )) as rights_review_required,
       (select v2_enabled from subscription_v2.release_gate where singleton) as gate_enabled
      from matched group by plan,month_egp,year_egp,n,target_key,target_revision
      order by month_egp nulls last,plan
    ) matches;
    if matched_count=0 or invalid_count<>0 or mismatch_count<>0
    then raise exception 'Same-price mapping incomplete or ambiguous'; end if;
    report := subscription_v2.prepare_legacy_pins();
    select count(*) into expected_count
    from public.shops sh
    cross join lateral public.effective_subscription(sh.id,at_) s
    where sh.deleted_at is null and s.plan is not null
      and public.sub_state(sh.id,at_) in ('active','trial','grace');
    if matched_count is distinct from expected_count::bigint
       or (report->>'prepared_pins')::int is distinct from expected_count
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
    raise notice 'Matched % eligible shops, % require rights review (no migration)',matched_count,review_count;
    raise exception using errcode='ZV201', message='Expected rehearsal rollback';
  exception when sqlstate 'ZV201' then
    null;
  end;
  select jsonb_build_array(
    (select coalesce(jsonb_agg(to_jsonb(s) order by s.shop_id),'[]') from public.subscriptions s),
    (select coalesce(jsonb_agg(to_jsonb(i) order by i.id),'[]') from public.invoices i),
    (select to_jsonb(g) from subscription_v2.release_gate g where singleton),
    (select coalesce(jsonb_agg(to_jsonb(p) order by p.shop_id),'[]') from subscription_v2.entitlement_pins p),
    (select coalesce(jsonb_agg(to_jsonb(c) order by c.shop_id),'[]') from subscription_v2.legacy_subscription_candidates c),
    (select coalesce(jsonb_agg(to_jsonb(q) order by q.invoice_id),'[]') from subscription_v2.legacy_pending_invoice_terms q)
  ) into after_state;
  if before_state is distinct from after_state then raise exception 'Rehearsal leaked changes'; end if;
end $rehearsal$;
