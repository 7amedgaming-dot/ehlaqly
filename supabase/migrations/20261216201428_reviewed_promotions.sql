-- Commercial Q-06/Q-07. These are separate from shop approval and the permanent badge.
create table subscription_v2.promotion_offers (
 code text primary key, price int not null check(price>0), badge_days int not null, ad_days int not null,
 scope text not null check(scope in ('none','governorate','egypt'))
);
insert into subscription_v2.promotion_offers values
 ('VERIFIED',200,30,0,'none'),('VERIFIED PRO',1000,30,14,'governorate'),('VERIFIED PRO+',5000,30,30,'egypt');

create table subscription_v2.promotions (
 id uuid primary key default gen_random_uuid(), ref bigint generated always as identity unique,
 shop_id uuid not null references public.shops(id), owner_id uuid not null,
 code text not null, price int not null, badge_days int not null, ad_days int not null, scope text not null,
 gov text, creative text, identity_note text not null, social_id uuid references public.marketing_orders(id),
 status text not null default 'identity' check(status in ('identity','content','reserved','proof','live','rejected','cancelled')),
 reason text, identity_by uuid, content_by uuid, payment_by uuid, reserved_at timestamptz, starts_at timestamptz,
 badge_end timestamptz, ad_end timestamptz, created_at timestamptz not null default now(),
 check (scope <> 'governorate' or gov is not null)
);
-- A rejected or cancelled application does not spend the included benefit.
create unique index promotion_social_use on subscription_v2.promotions(social_id)
 where social_id is not null and status not in ('rejected','cancelled');
create index promotions_shop on subscription_v2.promotions(shop_id,status);
create index promotions_scope on subscription_v2.promotions(scope,gov,status,ad_end);
create table subscription_v2.promo_proofs (
 id uuid primary key default gen_random_uuid(), order_id uuid references subscription_v2.promotions(id) not null,
 payer text not null, method text not null, destination text, mime text not null, image bytea not null, digest bytea unique not null,
 sent_at timestamptz not null default clock_timestamp()
);
create index promo_proof_order on subscription_v2.promo_proofs(order_id,sent_at desc);
create table subscription_v2.promo_rotation (
 order_id uuid primary key references subscription_v2.promotions(id), served bigint not null default 0, last_served timestamptz
);
alter table subscription_v2.promotion_offers enable row level security;
alter table subscription_v2.promotions enable row level security;
alter table subscription_v2.promo_proofs enable row level security;
alter table subscription_v2.promo_rotation enable row level security;
revoke all on subscription_v2.promotion_offers, subscription_v2.promotions, subscription_v2.promo_proofs, subscription_v2.promo_rotation from public,anon,authenticated;
create trigger platform_audit after insert or update on subscription_v2.promotions for each row execute function public.platform_audit_row('always','id');

create function subscription_v2.promo_eligible(sid uuid) returns boolean language sql stable set search_path=public as $$
 select exists(select from shops s where s.id=sid and s.deleted_at is null and s.is_verified and not s.admin_hidden and not s.admin_suspended
  and subscription_v2.is_v2_shop(sid) and shop_listed(sid) and sub_state(sid) in ('trial','active','grace') and location_listed(s.location_status))
$$;

create function subscription_v2.promo_badge(sid uuid) returns boolean language sql stable set search_path=public as $$
 select exists(select from subscription_v2.promotions p join shops s on s.id=p.shop_id and s.owner_id=p.owner_id
   where p.shop_id=sid and p.status='live' and now()>=p.starts_at and now()<p.badge_end
   and (p.social_id is null or exists(select from marketing_orders m where m.id=p.social_id and m.payment_status='paid' and m.status<>'cancelled')))
   and subscription_v2.promo_eligible(sid)
$$;

create function public.promotion_panel(p_shop uuid default null, p_payments boolean default false) returns jsonb
language plpgsql stable security definer set search_path=public as $$
declare own boolean:=p_shop is not null; ok boolean;
begin
 if own then
  perform require_owner(p_shop);
  ok:=subscription_v2.promo_eligible(p_shop);
 elsif not platform_can(case when p_payments then 'payments' else 'coupons' end) then
  raise exception 'مش مسموح.' using errcode='P0001';
 end if;
 return jsonb_build_object(
 'eligible',ok,'can_request',ok and not exists(select from subscription_v2.promotions z where z.shop_id=p_shop and
   (z.status in ('identity','content','reserved','proof') or (z.status='live' and coalesce(z.ad_end,z.badge_end)>now()))),'targets',case when own and ok then pay_targets() end,
 'offers',(select jsonb_agg(to_jsonb(f) order by price) from subscription_v2.promotion_offers f),
 'social', (select m.id from marketing_orders m where m.shop_id=p_shop and m.offer_key='social:PRO' and m.payment_status='paid' and m.status<>'cancelled'
   and not exists(select from subscription_v2.promotions p where p.social_id=m.id and p.status not in ('rejected','cancelled')) order by m.created_at limit 1),
 'orders',coalesce((select jsonb_agg((to_jsonb(p)-'owner_id'-'identity_by'-'payment_by'-'content_by') ||
   jsonb_build_object('shop_name',s.name,'gov_name',g.name,'served',coalesce(r.served,0),
   'status',case when p.status='live' and p.badge_end<=now() then 'ended' else p.status end,
   'ad_live',p.status='live' and p.ad_end>now() and s.owner_id=p.owner_id and (p.scope<>'governorate' or s.governorate=p.gov) and subscription_v2.promo_eligible(s.id),
   'badge_live',p.status='live' and p.badge_end>now() and (p.social_id is null or exists(select from marketing_orders mo where mo.id=p.social_id and mo.payment_status='paid' and mo.status<>'cancelled')) and subscription_v2.promo_badge(s.id))
   order by p.created_at desc) from subscription_v2.promotions p join shops s on s.id=p.shop_id left join eg_governorates g on g.code=p.gov
   left join subscription_v2.promo_rotation r on r.order_id=p.id
   where case when own then p.shop_id=p_shop and p.owner_id=auth.uid() when p_payments then p.status='proof' else true end),'[]'::jsonb));
end $$;

create function public.promotion_request(p_shop uuid,p_code text,p_identity text,p_creative text default null,p_social uuid default null) returns uuid
language plpgsql security definer set search_path=public as $$
declare f subscription_v2.promotion_offers; gov_ text; id_ uuid; m marketing_orders;
begin
 perform require_owner(p_shop);
 select governorate into gov_ from shops where id=p_shop for update;
 if not subscription_v2.promo_eligible(p_shop) then raise exception 'المحل غير متاح للترويج.' using errcode='P0001'; end if;
 if exists(select from subscription_v2.promotions where shop_id=p_shop and (status in ('identity','content','reserved','proof') or (status='live' and coalesce(ad_end,badge_end)>now()))) then
  raise exception 'استنى انتهاء الطلب أو المدة الحالية قبل التجديد أو الترقية.' using errcode='P0001';
 end if;
 select * into strict f from subscription_v2.promotion_offers where code=p_code;
 if p_social is not null then
  select * into strict m from marketing_orders where id=p_social and shop_id=p_shop and offer_key='social:PRO' and payment_status='paid' and status<>'cancelled' for update;
  if f.code<>'VERIFIED' then raise exception 'التوثيق المرفق بدون إعلان.' using errcode='P0001'; end if;
 end if;
 if length(trim(coalesce(p_identity,''))) not between 1 and 500 or (f.ad_days>0 and length(trim(coalesce(p_creative,''))) not between 1 and 300) then
  raise exception 'راجع بيانات التوثيق ونص الإعلان.' using errcode='P0001';
 end if;
 if f.scope='governorate' and gov_ is null then raise exception 'سجّل محافظة المحل الأول.' using errcode='P0001';end if;
 insert into subscription_v2.promotions(shop_id,owner_id,code,price,badge_days,ad_days,scope,gov,creative,identity_note,social_id)
 values(p_shop,auth.uid(),f.code,case when p_social is null then f.price else 0 end,f.badge_days,f.ad_days,f.scope,gov_,
  case when f.ad_days>0 then trim(p_creative) end,trim(p_identity),p_social) returning id into id_;
 return id_;
end $$;
create function public.promotion_review(p_order uuid,p_action text,p_reason text default null) returns void
language plpgsql security definer set search_path=public as $$
declare o subscription_v2.promotions; next_ text; why text:=nullif(trim(left(p_reason,500)),''); gov_ text; payment boolean:=p_action in ('confirm','resubmit');
begin
 if p_action<>'cancel' and not platform_can(case when payment then 'payments' else 'coupons' end) then
  raise exception 'مش مسموح.' using errcode='P0001';
 end if;
 select * into strict o from subscription_v2.promotions where id=p_order for update;
 if p_action='cancel' then
  perform require_owner(o.shop_id);
  if o.owner_id=auth.uid() and o.status in ('identity','content','reserved') then next_:='cancelled';end if;
 elsif p_action='reject' and o.status in ('identity','content') and why is not null then next_:='rejected';
 elsif p_action='resubmit' and o.status='proof' and why is not null then next_:='reserved';
 elsif p_action='identity' and o.status='identity' then
  if o.social_id is not null then
   perform 1 from marketing_orders where id=o.social_id and status<>'cancelled' and payment_status='paid' for update;
   if not found then raise exception 'راجع حالة طلب التسويق.' using errcode='P0001'; end if;
   next_:='live';
  elsif o.ad_days>0 then next_:='content';
  else next_:='reserved'; end if;
 elsif p_action='content' and o.status='content' then
  perform pg_advisory_xact_lock(hashtext('promotion:'||case when o.scope='egypt' then 'egypt' else 'gov:'||o.gov end));
  if (select count(*) from subscription_v2.promotions x where x.scope=o.scope and (o.scope='egypt' or x.gov=o.gov)
      and (x.status in ('reserved','proof') or (x.status='live' and x.ad_end>now())))>=5 then
    raise exception 'السعة كاملة. أجّل الحجز قبل طلب الدفع.' using errcode='P0001'; end if;
  next_:='reserved';
 elsif p_action='confirm' and o.status='proof' then next_:='live';
 end if;
 if next_ is null then raise exception 'راجع حالة الطلب وسبب القرار.' using errcode='P0001';end if;
 if next_ in ('content','reserved','live') and p_action<>'resubmit' then
  select governorate into gov_ from shops where id=o.shop_id and owner_id=o.owner_id;
  if not found or not subscription_v2.promo_eligible(o.shop_id) or (o.scope='governorate' and gov_ is distinct from o.gov) then
   raise exception 'راجع أهلية المحل والمحافظة.' using errcode='P0001'; end if;
 end if;
 update subscription_v2.promotions set status=next_,reason=why,
  identity_by=case when p_action='identity' then auth.uid() else identity_by end,
  content_by=case when p_action='content' then auth.uid() else content_by end,
  payment_by=case when p_action='confirm' then auth.uid() else payment_by end,
  reserved_at=case when next_='reserved' then coalesce(reserved_at,now()) else reserved_at end,
  starts_at=case when next_='live' then now() end,
  badge_end=case when next_='live' then now()+badge_days*interval '24 hours' end,
  ad_end=case when next_='live' and ad_days>0 then now()+ad_days*interval '24 hours' end
 where id=o.id;
 if next_='live' and o.ad_days>0 then insert into subscription_v2.promo_rotation(order_id) values(o.id); end if;
 perform notify_user(o.owner_id,o.shop_id,'info','طلب التوثيق V-'||o.ref,
  case next_ when 'live' then 'تم تفعيل التوثيق' when 'reserved' then 'راجع طلبك قبل إرسال إثبات التحويل'
   when 'content' then 'تمت مراجعة الهوية. الإعلان قيد المراجعة' when 'rejected' then 'تم رفض الطلب' else 'تم إلغاء الطلب' end || coalesce(' · '||why,''));
end $$;

create function public.promotion_transfer(p_order uuid,p_method text,p_to text,p_payer text,p_mime text,p_image text) returns void
language plpgsql security definer set search_path=public as $$
declare o subscription_v2.promotions; img bytea; h bytea;
begin
 select * into strict o from subscription_v2.promotions where id=p_order for update;
 perform require_owner(o.shop_id);
 if o.owner_id<>auth.uid() or o.status<>'reserved' or o.identity_by is null or (o.ad_days>0 and o.content_by is null)
   or not subscription_v2.promo_eligible(o.shop_id) or (o.scope='governorate' and o.gov is distinct from (select governorate from shops where id=o.shop_id))
 then raise exception 'الطلب مش جاهز للدفع.' using errcode='P0001';end if;
 if coalesce(p_payer,'') !~ '^01[0125][0-9]{8}$' or not exists(
   select from jsonb_array_elements(pay_accounts()) a where a->>'number'=p_to and
    ((p_method='vodafone_cash' and a->>'vodafone'='true') or (p_method='instapay' and a->>'instapay'='true'))) then
  raise exception 'راجع رقم المحوّل وحساب الاستلام.' using errcode='P0001';end if;
 if coalesce(length(p_image),0) not between 8 and 1398104 then raise exception 'ارفع صورة التحويل.' using errcode='P0001';end if;
 img:=decode(p_image,'base64');
 if octet_length(img) not between 8 and 1048576 or p_mime is null or not (
 (p_mime='image/png' and substring(img from 1 for 8)=decode('89504e470d0a1a0a','hex')) or
 (p_mime='image/jpeg' and substring(img from 1 for 3)=decode('ffd8ff','hex'))) then raise exception 'صورة التحويل غير صالحة.' using errcode='P0001';end if;
 h:=sha256(img);
 perform pg_advisory_xact_lock(hashtext('transfer-receipt:' || encode(h,'hex')));
 if exists(select from subscription_transfer_receipts where sha256=h) or exists(select from subscription_v2.promo_proofs where digest=h) then
  raise exception 'صورة التحويل مستخدمة قبل كده.' using errcode='P0001'; end if;
 insert into subscription_v2.promo_proofs(order_id,payer,method,destination,mime,image,digest) values(o.id,p_payer,p_method,p_to,p_mime,img,h);
 update subscription_v2.promotions set status='proof',reason=null where id=o.id;
end $$;

create function subscription_v2.guard_promo_receipt() returns trigger language plpgsql security definer set search_path=public as $$
begin
 perform pg_advisory_xact_lock(hashtext('transfer-receipt:' || encode(new.sha256,'hex')));
 if exists(select from subscription_v2.promo_proofs where digest=new.sha256) then
  raise exception 'صورة التحويل مستخدمة قبل كده.' using errcode='P0001'; end if;
 return new;
end $$;
create trigger guard_promo_receipt before insert or update of sha256 on public.subscription_transfer_receipts
 for each row execute function subscription_v2.guard_promo_receipt();

create function public.promotion_receipt(p_order uuid) returns jsonb language plpgsql stable security definer set search_path=public as $$
begin
 if not platform_can('payments') then raise exception 'مش مسموح.' using errcode='P0001';end if;
 return (select jsonb_build_object('payer',payer,'method',method,'to',destination,'mime',mime,'image',encode(image,'base64'))
 from subscription_v2.promo_proofs where order_id=p_order order by sent_at desc,id limit 1);
end $$;
-- One separate slot. The cursor is per audience so national traffic elsewhere
-- cannot starve a local campaign. No changes to organic ranking.
create table subscription_v2.promo_cursors (audience text primary key, last_id uuid not null);
alter table subscription_v2.promo_cursors enable row level security;
revoke all on subscription_v2.promo_cursors from public,anon,authenticated;
create function public.promotion_slot(p_lat double precision default null,p_lng double precision default null) returns jsonb
language plpgsql security definer set search_path=public as $$
declare gov_ text; audience_ text; prev uuid; ad record;
begin
 if not exists(select from subscription_v2.promotions where status='live' and ad_end>now()) then return null;end if;
 if p_lat is not null and p_lng is not null then
  select c.governorate into gov_ from eg_cities c join eg_governorates g on g.code=c.governorate
   where c.id=nearest_city(p_lat,p_lng) and p_lat between g.min_lat and g.max_lat and p_lng between g.min_lng and g.max_lng;
  if gov_ is null then return null;end if;
 end if;
 audience_:=coalesce(gov_,'*');
 perform pg_advisory_xact_lock(hashtext('ad-slot:'||audience_));
 select last_id into prev from subscription_v2.promo_cursors where audience=audience_;
 select p.id,p.creative,s.name,s.slug,p.scope,p.ad_end from subscription_v2.promotions p
 join shops s on s.id=p.shop_id and s.owner_id=p.owner_id
 where p.status='live' and p.starts_at<=now() and p.ad_end>now()
 and (p.scope='egypt' or (p.scope='governorate' and p.gov=gov_ and s.governorate=p.gov))
 and subscription_v2.promo_eligible(p.shop_id)
 order by (p.id>prev) desc,p.id limit 1 into ad;
 if not found then return null; end if;
 insert into subscription_v2.promo_cursors values(audience_,ad.id) on conflict(audience) do update set last_id=excluded.last_id;
 update subscription_v2.promo_rotation set served=served+1,last_served=now() where order_id=ad.id;
 return jsonb_build_object('shop',ad.name,'slug',ad.slug,'creative',ad.creative,'scope',ad.scope,'end',ad.ad_end);
end $$;

revoke all on function subscription_v2.promo_badge(uuid),subscription_v2.promo_eligible(uuid),subscription_v2.guard_promo_receipt() from public,anon,authenticated,service_role;
revoke all on function promotion_panel(uuid,boolean),promotion_request(uuid,text,text,text,uuid),promotion_review(uuid,text,text),
 promotion_transfer(uuid,text,text,text,text,text),promotion_receipt(uuid),promotion_slot(double precision,double precision) from public,anon,authenticated;
grant execute on function promotion_panel(uuid,boolean),promotion_request(uuid,text,text,text,uuid),promotion_review(uuid,text,text),
 promotion_transfer(uuid,text,text,text,text,text),promotion_receipt(uuid),promotion_slot(double precision,double precision) to authenticated;
grant execute on function promotion_slot(double precision,double precision) to anon;

-- Preserve the existing manual badge and compute paid badges at read time.
create or replace function shop_public(p_slug text) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', s.id, 'slug', s.slug, 'shop_code', s.shop_code, 'name', s.name, 'area', s.area, 'lat', s.lat, 'lng', s.lng, 'hours', s.hours, 'offer', s.offer,
    'photos', to_jsonb(s.photos), 'rating_avg', s.rating_avg, 'rating_count', s.rating_count, 'is_open', s.is_open,
    'grace_minutes', s.grace_minutes, 'loyalty10', s.loyalty10, 'google_place_id', s.google_place_id, 'badge', (s.badge or subscription_v2.promo_badge(s.id)),
    'featured', coalesce(s.featured_until > now() and (s.featured_from is null or s.featured_from <= now()), false),
    'opens_at', case when s.is_open then null else shop_next_open(s.id) end,
    'bookable', shop_bookable(s.id),
    'bookings_paused_until', case when s.bookings_paused_until > now() then s.bookings_paused_until end, 'mode', shop_mode(s.id), 'home_service', s.home_service, 'chairs_count', (select count(*) from chairs where shop_id = s.id),
    'services', coalesce((select jsonb_agg(jsonb_build_object('key', c.key, 'name', coalesce(ss.display_name, c.name), 'duration_min', svc_minutes(s.id, c.key),
                                                              'price', svc_price(s, c.key), 'category', sg.category) order by c.sort)
                          from service_catalog c left join shop_services ss on ss.shop_id = s.id and ss.key = c.key
                          left join shop_service_categories sg on sg.shop_id = s.id and sg.key = c.key
                          where svc_offered(s.id, c.key)), '[]'::jsonb),
    'chairs', coalesce((select jsonb_agg(jsonb_build_object('id', ch.id, 'barber', ch.barber_name, 'status', ch.status, 'label', ch.label, 'off_reason', ch.off_reason) order by ch.position)
                        from chairs ch where ch.shop_id = s.id), '[]'::jsonb),
    -- true when customers can't see this shop yet: the page is the owner's preview
    'preview', not shop_bookable(s.id),
    'queue_len', s.queue_len, 'free_chairs', s.free_chairs,
    'pay', (select jsonb_build_object('vodafone', p.vodafone is not null, 'instapay', p.instapay is not null, 'card', p.card_pos or p.gateway_ready)
            from shop_pay_settings p where p.shop_id = s.id))
  from shops s
  where s.slug = p_slug and s.deleted_at is null
    and (shop_bookable(s.id) or is_shop_staff(s.id))
$$;
create or replace function nearby_shops_card(p_shop uuid)
returns table (id uuid, slug text, name text, area text, lat double precision, lng double precision,
               rating_avg numeric, rating_count int, is_open boolean, queue_len int, free_chairs int, chairs int,
               photo text, offer text, hours text, min_price int, google_place_id text, everywhere boolean, badge boolean,
               services text[], service_names text[], featured boolean, opens_at timestamptz)
language sql stable security definer set search_path = public as $$
  select s.id, s.slug, s.name, s.area, s.lat, s.lng, s.rating_avg, s.rating_count, s.is_open, s.queue_len, s.free_chairs,
    (select count(*)::int from chairs c where c.shop_id = s.id and c.status <> 'off'),
    s.photos[1], s.offer, s.hours,
    (select min(svc_price(sh, ss.key)) from shop_services ss, shops sh where sh.id = s.id and ss.shop_id = s.id),
    s.google_place_id, s.everywhere, (s.badge or subscription_v2.promo_badge(s.id)),
    coalesce((select array_agg(c.key order by c.sort) from service_catalog c where svc_offered(s.id, c.key)), '{}'),
    coalesce((select array_agg(coalesce(ss.display_name, c.name) order by c.sort)
              from service_catalog c left join shop_services ss on ss.shop_id = s.id and ss.key = c.key
              where svc_offered(s.id, c.key)), '{}'),
    coalesce(s.featured_until > now() and (s.featured_from is null or s.featured_from <= now()), false),
    case when s.is_open then null else shop_next_open(s.id) end
  from shops s where s.id = p_shop
$$;
