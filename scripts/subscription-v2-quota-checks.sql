-- Staging only inside an isolated transaction after pending paid-period and quota migrations. Rollback mandatory. Cycles follow the subscription anniversary day (20261214054128).

do $test$
declare sid uuid; other_sid uuid; purchase uuid:=gen_random_uuid(); r text; mk text:=public.month_key(now()); cs date;
begin
 if (select count(*) from subscription_v2.quota_addon_options)<>6 or exists(select 1 from subscription_v2.quota_addon_options where state<>'draft') then raise exception 'draft options mismatch'; end if;
 select s.shop_id into sid from public.subscriptions s join public.shops sh on sh.id=s.shop_id where s.plan='pro' and sh.deleted_at is null and sh.main_shop_id is null order by s.shop_id limit 1;
 select s.shop_id into other_sid from public.subscriptions s join public.shops sh on sh.id=s.shop_id where s.plan='pro' and sh.deleted_at is null and sh.main_shop_id is null and s.shop_id<>sid order by s.shop_id limit 1;
 if sid is null or other_sid is null then raise exception 'no fixture'; end if;
 update public.subscriptions set status='active',period_end=now()+interval '40 days',next_plan_invoice=null where shop_id in(sid,other_sid);
 insert into public.shop_plan_overrides(shop_id,monthly_tickets,reason,set_by)
 select id,30,'isolated quota test',owner_id from public.shops where id in(sid,other_sid)
 on conflict(shop_id) do update set monthly_tickets=30;
 insert into public.shop_usage(shop_id,month,tickets) values(sid,mk,20),(other_sid,mk,0)
 on conflict(shop_id,month) do update set tickets=excluded.tickets;
 cs:=subscription_v2.quota_cycle_start(sid,now());
 insert into subscription_v2.quota_usage(shop_id,cycle_start,tickets) values(sid,cs,20),(other_sid,subscription_v2.quota_cycle_start(other_sid,now()),0)
 on conflict(shop_id,cycle_start) do update set tickets=excluded.tickets;
 alter table subscription_v2.release_gate drop constraint release_gate_v2_enabled_check;
 update subscription_v2.release_gate set v2_enabled=true;
 if subscription_v2.quota_capacity(sid,now())<>30 then raise exception 'base cap'; end if;
 if not subscription_v2.quota_available(sid,10,now()) or subscription_v2.quota_available(sid,11,now()) then raise exception 'group capacity'; end if;
 if public.take_tickets(sid,1,now()) is not null then raise exception '70 refusal'; end if;
 if public.take_tickets(sid,6,now()) is not null then raise exception '90 refusal'; end if;
 if public.take_tickets(sid,3,now()) is not null then raise exception '100 refusal'; end if;
 if (select count(*) from subscription_v2.quota_alerts where shop_id=sid and cycle_start=cs)<>3 then raise exception 'thresholds missing'; end if;
 if public.take_tickets(sid,1,now()) is null or subscription_v2.quota_available(sid,1,now()) then raise exception 'exhaustion not enforced'; end if;
 if (select tickets from subscription_v2.quota_usage where shop_id=sid and cycle_start=cs)<>30 or (select tickets from public.shop_usage where shop_id=sid and month=mk)<>30 then raise exception 'failed request counted'; end if;
 insert into subscription_v2.quota_credit_grants(purchase_id,shop_id,cycle_start,quantity) values(purchase,sid,cs,10);
 if subscription_v2.quota_capacity(sid,now())<>40 or subscription_v2.quota_capacity(other_sid,now())<>30 then raise exception 'credit isolation'; end if;
 if subscription_v2.quota_capacity(sid,now()+interval '1 month')<>30 then raise exception 'credit rollover'; end if;
 if public.take_tickets(sid,11,now()) is null or public.take_tickets(sid,10,now()) is not null then raise exception 'extra group bounds'; end if;
 if (select count(*) from subscription_v2.quota_alerts where shop_id=sid and cycle_start=cs)<>3 then raise exception 'duplicate alerts'; end if;
 begin insert into subscription_v2.quota_credit_grants(purchase_id,shop_id,cycle_start,quantity) values(purchase,sid,cs,10); raise exception 'duplicate grant'; exception when unique_violation then null; end;
 foreach r in array array['anon','authenticated','service_role'] loop
 if has_table_privilege(r,'subscription_v2.quota_credit_grants','SELECT,INSERT,UPDATE,DELETE') or has_function_privilege(r,'subscription_v2.take_quota(uuid,int,timestamptz)','EXECUTE') then raise exception 'grant exposed'; end if;
 end loop;
end $test$;
