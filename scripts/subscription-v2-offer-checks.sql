-- Isolated staging transaction only; rollback is mandatory.

do $test$
declare k record; r text; old_quote int; sid uuid; iid uuid; p public.plans; old_limit int; pin_limit int;
begin
 if exists(select 1 from subscription_v2.offer_versions) then raise exception 'unexpected selected offer'; end if;
 for k in select * from (values ('startup',300),('start',500),('plus',1000),('pro',2000),('chain',5000),('system',150)) t(key,egp) loop
   if (subscription_v2.quote_version(k.key,2,'month',now())->>'egp')::int<>k.egp or (subscription_v2.quote_version(k.key,2,'year',now())->>'egp')::int<>k.egp*10 then raise exception 'draft quote mismatch: %',k.key; end if;
 end loop;
 old_quote:=(public.plan_quote('pro','month')->>'egp')::int;
 if old_quote<>1000 then raise exception 'legacy quote changed'; end if;
 select x.shop_id,(x.effective_plan->>'monthly_tickets')::int into sid,old_limit from subscription_v2.entitlement_pins x
 left join public.shop_plan_overrides o on o.shop_id=x.shop_id
 where x.plan_key='pro' and o.monthly_tickets is null and x.valid_until>now() order by x.shop_id limit 1;
 if sid is null then raise exception 'no staging fixture'; end if;
 select (jsonb_populate_record(null::public.plans,snapshot)).* into p from subscription_v2.plan_versions where plan_key='pro' and revision=2;
 update public.plans set name=p.name,name_en=p.name_en,usd=p.usd,monthly_tickets=p.monthly_tickets,sort=p.sort,max_staff=p.max_staff,branch_usd=p.branch_usd where key='pro';
 insert into subscription_v2.offer_versions(plan_key,revision) values('pro',2);
 alter table subscription_v2.release_gate drop constraint release_gate_v2_enabled_check;
 update subscription_v2.release_gate set v2_enabled=true;
 if (public.plan_quote('pro','month')->>'egp')::int<>2000 then raise exception 'selected quote incorrect'; end if;
 pin_limit:=(public.plan_for_shop(sid,'pro')).monthly_tickets;
 if pin_limit<>old_limit then raise exception 'legacy pin lost'; end if;
 insert into public.invoices(shop_id,plan,cycle,usd,egp_per_usd,rate_date,egp,status,provider) values(sid,'pro','month',40,50,now(),2000,'pending','instapay') returning id into iid;
 if not exists(select 1 from subscription_v2.invoice_versions where invoice_id=iid and catalog_revision=2 and (observed_plan->>'monthly_tickets')::int=1000 and (quote_core->>'egp')::int=2000) then raise exception 'checkout captured wrong revision'; end if;
 update public.plans set usd=41 where key='pro';
 begin perform public.plan_quote('pro','month'); raise exception 'mismatched offer accepted'; exception when sqlstate 'P0001' then if sqlerrm not like 'راجع إعدادات%' then raise; end if; end;
 foreach r in array array['anon','authenticated','service_role'] loop
 if has_table_privilege(r,'subscription_v2.offer_versions','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege(r,'subscription_v2.quote_version(text,int,text,timestamptz)','EXECUTE') then raise exception 'private offers exposed'; end if;
 end loop;
end $test$;
