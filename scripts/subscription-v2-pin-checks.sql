-- Run only in an isolated rollback transaction after all three V2 migrations.

do $test$
declare r text; p record; report jsonb; n integer;
begin
 if (select v2_enabled from subscription_v2.release_gate where singleton) then raise exception 'gate enabled'; end if;
 report:=subscription_v2.prepare_legacy_pins();
 select count(*) into n from subscription_v2.entitlement_pins;
 if n=0 or n<>(report->>'prepared_pins')::int then raise exception 'unexpected pin count'; end if;
 for p in select * from subscription_v2.entitlement_pins loop
   if to_jsonb(subscription_v2.pinned_plan(p.shop_id,p.plan_key,p.valid_from)) is distinct from p.effective_plan then raise exception 'pin snapshot mismatch'; end if;
   if (subscription_v2.pinned_plan(p.shop_id,p.plan_key,p.valid_until)).key is not null then raise exception 'expired pin accepted'; end if;
   if (subscription_v2.pinned_plan(p.shop_id,'not-the-plan',p.valid_from)).key is not null then raise exception 'wrong plan accepted'; end if;
   if to_jsonb(public.plan_for_shop(p.shop_id,p.plan_key)) is distinct from p.effective_plan then raise exception 'gate-off lookup differs'; end if;
 end loop;
 foreach r in array array['anon','authenticated','service_role'] loop
   if has_table_privilege(r,'subscription_v2.entitlement_pins','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege(r,'subscription_v2.pinned_plan(uuid,text,timestamptz)','EXECUTE') or has_function_privilege(r,'subscription_v2.prepare_legacy_pins()','EXECUTE') then raise exception 'private pins exposed'; end if;
 end loop;
 if has_function_privilege('anon','public.plan_for_shop(uuid,text)','EXECUTE') or has_function_privilege('authenticated','public.plan_for_shop(uuid,text)','EXECUTE') then raise exception 'public lookup widened'; end if;
 if not (select relrowsecurity from pg_class where oid='subscription_v2.entitlement_pins'::regclass) then raise exception 'RLS missing'; end if;
end $test$;
