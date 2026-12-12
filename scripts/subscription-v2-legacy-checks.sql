-- Run ONLY inside an isolated test transaction after the two V2 migrations; rollback afterward.

do $test$
declare r text; t text; report jsonb;
begin
 if (select v2_enabled from subscription_v2.release_gate where singleton) then raise exception 'gate enabled'; end if;
 if (select count(*) from subscription_v2.legacy_subscription_candidates) <> (select count(*) from public.shops sh cross join lateral public.effective_subscription(sh.id,statement_timestamp()) s where sh.deleted_at is null and s.plan is not null) then raise exception 'candidate count mismatch'; end if;
 if exists(select 1 from subscription_v2.legacy_subscription_candidates c where c.effective_terms->'plan' is distinct from to_jsonb(public.plan_for_shop(c.shop_id,c.plan_key))) then raise exception 'entitlement mismatch'; end if;
 if (select count(*) from public.invoices where status='pending') <> (select count(*) from subscription_v2.legacy_pending_invoice_terms) then raise exception 'pending invoice count mismatch'; end if;
 perform set_config('TimeZone','Africa/Cairo',true);
 if exists(select 1 from public.invoices i join subscription_v2.legacy_pending_invoice_terms q on q.invoice_id=i.id where q.quoted_terms is distinct from subscription_v2.invoice_terms(i) or q.quoted_terms ?| array['payer','payer_ref','pay_to','provider_ref']) then raise exception 'quote mismatch or private payment details'; end if;
 report:=subscription_v2.capture_legacy_candidates();
 if (report->>'new_pending_quotes')::int<>0 or (report->>'changed_pending_quotes')::int<>0 then raise exception 'repeat capture mismatch'; end if;
 foreach r in array array['anon','authenticated','service_role'] loop
   if has_function_privilege(r,'subscription_v2.capture_legacy_candidates()','EXECUTE') or has_function_privilege(r,'subscription_v2.invoice_terms(public.invoices)','EXECUTE') then raise exception 'function exposed'; end if;
   foreach t in array array['release_gate','legacy_subscription_candidates','legacy_pending_invoice_terms'] loop
     if has_table_privilege(r,'subscription_v2.'||t,'SELECT,INSERT,UPDATE,DELETE') then raise exception 'table exposed'; end if;
   end loop;
 end loop;
 if (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='subscription_v2' and c.relkind='r' and c.relrowsecurity)<>4 then raise exception 'RLS missing'; end if;
 begin update subscription_v2.release_gate set v2_enabled=true; raise exception 'activation possible'; exception when check_violation then null; end;
end $test$;
