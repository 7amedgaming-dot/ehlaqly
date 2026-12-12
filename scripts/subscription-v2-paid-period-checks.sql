-- Isolated staging rollback only; never execute against production.

do $test$
declare sid uuid; iid uuid; p public.plans; boundary timestamptz:=now()+interval '20 days'; old_limit int; r text;
begin
 if exists(select 1 from subscription_v2.paid_periods) then raise exception 'unexpected seeded paid periods'; end if;
 select s.shop_id into sid from public.subscriptions s join public.shops sh on sh.id=s.shop_id
 left join public.shop_plan_overrides o on o.shop_id=s.shop_id
 where s.plan='pro' and sh.main_shop_id is null and sh.deleted_at is null and sh.referred_by is null
 and o.monthly_tickets is null and not exists(select 1 from public.shop_rewards x where x.shop_id=s.shop_id and x.status='pending')
 order by s.shop_id limit 1;
 if sid is null then raise exception 'no staging fixture'; end if;
 update public.subscriptions set status='active',cycle='month',period_end=boundary,next_plan_invoice=null where shop_id=sid;
 old_limit:=(public.plan_for_shop(sid,'pro')).monthly_tickets;
 perform subscription_v2.prepare_legacy_pins();
 update subscription_v2.entitlement_pins set valid_from=now()-interval '1 second' where shop_id=sid;
 select (jsonb_populate_record(null::public.plans,snapshot)).* into p from subscription_v2.plan_versions where plan_key='pro' and revision=2;
 update public.plans set name=p.name,name_en=p.name_en,usd=p.usd,monthly_tickets=p.monthly_tickets,sort=p.sort,max_staff=p.max_staff,branch_usd=p.branch_usd where key='pro';
 insert into subscription_v2.offer_versions(plan_key,revision) values('pro',2);
 alter table subscription_v2.release_gate drop constraint release_gate_v2_enabled_check;
 update subscription_v2.release_gate set v2_enabled=true;
 insert into public.invoices(shop_id,plan,cycle,usd,egp_per_usd,rate_date,egp,status,provider) values(sid,'pro','month',40,50,now(),2000,'pending','instapay') returning id into iid;
 perform public.settle_invoice(iid,true,null);
 if not exists(select 1 from subscription_v2.paid_periods where invoice_id=iid and revision=2 and valid_from=boundary and valid_until=public.add_period(boundary,'month')) then raise exception 'settlement period missing'; end if;
 if public.ticket_limit(sid,now()) is distinct from old_limit then raise exception 'old period lost early'; end if;
 if public.ticket_limit(sid,boundary) is distinct from 1000 then raise exception 'new period not effective'; end if;
 if (subscription_v2.paid_plan_at(sid,'pro',boundary-interval '1 second')).key is not null then raise exception 'prepaid period activated early'; end if;
 if (subscription_v2.paid_plan_at(sid,'start',boundary)).key is not null then raise exception 'wrong plan returned'; end if;
 perform public.settle_invoice(iid,true,null);
 if (select count(*) from subscription_v2.paid_periods where invoice_id=iid)<>1 then raise exception 'duplicate settlement'; end if;
 foreach r in array array['anon','authenticated','service_role'] loop
 if has_table_privilege(r,'subscription_v2.paid_periods','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege(r,'subscription_v2.paid_plan_at(uuid,text,timestamptz)','EXECUTE') or has_function_privilege(r,'subscription_v2.record_paid_period()','EXECUTE') then raise exception 'private paid periods exposed'; end if;
 end loop;
end $test$;
