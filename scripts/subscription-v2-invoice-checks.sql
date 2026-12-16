-- Staging only, within an isolated rollback transaction; simulates the hard-disabled gate.

do $test$
declare sid uuid; iid uuid; r text; original jsonb;
begin
 if (select v2_enabled from subscription_v2.release_gate where singleton) then raise exception 'gate unexpectedly enabled'; end if;
 -- Snapshots outlive the pending state. Add-ons have their own immutable order.
 if exists(select 1 from public.invoices i
           where i.status='pending' and i.kind is distinct from 'quota_addon'
             and not exists(select 1 from subscription_v2.invoice_versions v where v.invoice_id=i.id))
 then raise exception 'missing pending invoice snapshot'; end if;
 if exists(select 1 from public.invoices i
           where i.status='pending' and i.kind='quota_addon'
             and not exists(select 1 from subscription_v2.quota_addon_orders o
                            where o.invoice_id=i.id and o.shop_id=i.shop_id and o.egp=i.egp))
 then raise exception 'missing or inconsistent pending add-on order'; end if;
 if exists(select 1 from subscription_v2.invoice_versions v where v.quote_core ?| array['payer','payer_ref','pay_to','provider_ref','period_start','period_end']) then raise exception 'unexpected payment detail'; end if;
 select shop_id into sid from public.subscriptions where plan='pro' order by shop_id limit 1;
 if sid is null then raise exception 'no staging fixture'; end if;
 insert into public.invoices(shop_id,plan,cycle,usd,egp_per_usd,rate_date,egp,status,provider)
 values(sid,'pro','month',20,50,now(),1000,'pending','instapay') returning id into iid;
 select quote_core into original from subscription_v2.invoice_versions where invoice_id=iid and source='checkout_observed';
 if (original->>'egp')::int is distinct from 1000 then raise exception 'quote not captured'; end if;
 begin
   update subscription_v2.invoice_versions set quote_core='{}'::jsonb where invoice_id=iid;
   raise exception 'immutable update unexpectedly allowed';
 exception when sqlstate '55000' then null;
 end;
 update public.invoices set egp=1001 where id=iid;
 if (select quote_core from subscription_v2.invoice_versions where invoice_id=iid) is distinct from original then raise exception 'quote overwritten'; end if;
 -- Gate remains OFF in actual deployment. Only this rollback test simulates ON.
 alter table subscription_v2.release_gate drop constraint release_gate_v2_enabled_check;
 update subscription_v2.release_gate set v2_enabled=true;
 begin
   update public.invoices set status='paid' where id=iid;
   raise exception 'modified quote unexpectedly accepted';
 exception when sqlstate 'P0001' then
   if sqlerrm not like 'راجع شروط%' then raise; end if;
 end;
 if (select status from public.invoices where id=iid)<>'pending' then raise exception 'failed settlement modified invoice'; end if;
 foreach r in array array['anon','authenticated','service_role'] loop
   if has_table_privilege(r,'subscription_v2.invoice_versions','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege(r,'subscription_v2.capture_invoice_version()','EXECUTE') or has_function_privilege(r,'subscription_v2.guard_invoice_version()','EXECUTE') then raise exception 'invoice version exposed'; end if;
 end loop;
 if not (select relrowsecurity from pg_class where oid='subscription_v2.invoice_versions'::regclass) then raise exception 'RLS missing'; end if;
end $test$;
