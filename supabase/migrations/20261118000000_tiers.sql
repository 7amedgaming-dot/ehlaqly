-- احلقلي: shop tiers. Each tier is a subscription:
--   الفئة التالتة · محل بسيط   $10  → 500 customers a month. No computer: requests come to the phone,
--                                     the barber accepts and calls the customer. (mode 'simple')
--   الفئة التانية · محل بسيستم  $20  → 2,000 customers a month. Full system on a computer or phone,
--                                     with auto-accept or confirm-first. (mode 'system')
--   الفئة الأولى · محل كبير     $100 → unlimited. Everything in the system tier. (mode 'system')
-- The old $50 plan is retired (kept only so old invoices still point at it).

alter table plans add column if not exists tier int;
alter table plans add column if not exists mode text not null default 'system';
alter table plans add column if not exists active boolean not null default true;
insert into plans (key, name, usd, monthly_tickets, sort, tier, mode, active) values
  ('start', 'محل بسيط', 10, 500, 1, 3, 'simple', true),
  ('pro', 'محل بسيستم', 20, 2000, 2, 2, 'system', true),
  ('chain', 'محل كبير', 100, null, 3, 1, 'system', true),
  ('salon', 'احتراف (قديمة)', 50, 15000, 9, 2, 'system', false)
on conflict (key) do update set name = excluded.name, usd = excluded.usd, monthly_tickets = excluded.monthly_tickets,
  sort = excluded.sort, tier = excluded.tier, mode = excluded.mode, active = excluded.active;
-- Shops on the retired plan move to the system tier with the same monthly room or more.
update subscriptions set plan = 'chain' where plan = 'salon';

alter table shops add column if not exists auto_accept boolean not null default false;

/** 'simple' (tier 3, phone only) or 'system' (tiers 2 and 1). Anyone may ask; it is shown to customers. */
create or replace function shop_mode(p_shop uuid) returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select pl.mode from subscriptions su join plans pl on pl.key = su.plan where su.shop_id = p_shop), 'simple')
$$;

/** Offered plans only; a retired plan can't be quoted or bought. */
create or replace function plan_quote(p_plan text, p_cycle text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare pl plans; fx fx_rates; usd int;
begin
  select * into pl from plans where key = p_plan and active;
  if pl.key is null then raise exception 'الباقة دي مش موجودة.' using errcode = 'P0001'; end if;
  if p_cycle not in ('month', 'year') then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  select * into fx from fx_rates order by set_at desc limit 1;
  usd := case when p_cycle = 'year' then pl.usd * 10 else pl.usd end;
  return jsonb_build_object('plan', pl.key, 'name', pl.name, 'cycle', p_cycle, 'usd', usd,
    'egp_per_usd', fx.egp_per_usd, 'rate_date', fx.set_at, 'egp', case when fx.id is null then null else round(usd * fx.egp_per_usd)::int end,
    'period_end', add_period(now(), p_cycle));
end $$;

/**
 * Owner picks the tier while on the free trial (paid plans change through checkout). The simple tier
 * doesn't move customers to chairs by itself and can't auto-accept: the barber handles each one by phone.
 */
create or replace function shop_choose_tier(p_shop uuid, p_plan text) returns void
language plpgsql security definer set search_path = public as $$
declare pl plans;
begin
  perform require_owner(p_shop);
  select * into pl from plans where key = p_plan and active;
  if pl.key is null then raise exception 'الفئة دي مش موجودة.' using errcode = 'P0001'; end if;
  if not exists (select 1 from subscriptions where shop_id = p_shop and status = 'trial') then
    raise exception 'غيّر الفئة من «الاشتراك» عشان تدفع الفرق.' using errcode = 'P0001';
  end if;
  update subscriptions set plan = pl.key, updated_at = now() where shop_id = p_shop;
  update shops set auto_advance = (pl.mode = 'system'), auto_accept = case when pl.mode = 'simple' then false else auto_accept end
    where id = p_shop;
end $$;

/** System tiers: accept every booking by itself, or confirm each one first. */
create or replace function shop_set_auto_accept(p_shop uuid, p_on boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  if coalesce(p_on, false) and shop_mode(p_shop) = 'simple' then
    raise exception 'القبول التلقائي في «محل بسيستم» و«محل كبير» بس.' using errcode = 'P0001';
  end if;
  update shops set auto_accept = coalesce(p_on, false) where id = p_shop;
end $$;

/**
 * Gives a whole request its ticket numbers and queue places (counts on the plan). Internal: callers
 * check who is asking. Returns the numbers, or raises the plan-full message.
 */
create or replace function accept_request(p_request uuid) returns int[]
language plpgsql security definer set search_path = public as $$
declare sid uuid; cust uuid; n int; t record; no_ int; full_msg text; s shops; nos int[] := '{}';
begin
  select shop_id, customer_id into sid, cust from tickets where group_id = p_request and status = 'requested' limit 1;
  select count(*) into n from tickets where group_id = p_request and status = 'requested';
  select * into s from shops where id = sid;
  full_msg := take_tickets(sid, n);
  if full_msg is not null then raise exception '%', full_msg using errcode = 'P0001'; end if;
  for t in select id from tickets where group_id = p_request and status = 'requested' order by group_index loop
    update shops set next_ticket_no = next_ticket_no + 1 where id = sid returning next_ticket_no - 1 into no_;
    update tickets set status = 'queued', no = no_, responded_at = now(),
                       queue_pos = (select coalesce(max(queue_pos), 0) + 1 from tickets where shop_id = sid)
      where id = t.id;
    nos := nos || no_;
  end loop;
  update tickets tk set initial_wait_min = greatest(1, ceil(e.start_min))::int
    from shop_estimate(sid) e where e.ticket_id = tk.id and tk.group_id = p_request;
  perform notify_user(cust, sid, 'ok', 'المحل قبل حجزك',
    case when shop_mode(sid) = 'simple'
      then format('رقمك %s في %s. المحل هيكلمك على موبايلك.', array_to_string(array(select '#' || x from unnest(nos) x), ' و'), s.name)
      else format('رقمك %s في %s. هنقولك تتحرك امتى.', array_to_string(array(select '#' || x from unnest(nos) x), ' و'), s.name) end);
  perform settle_shop(sid, now());
  return nos;
end $$;
revoke all on function accept_request(uuid) from public;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'anon') then
    execute 'revoke all on function accept_request(uuid) from anon, authenticated';
  end if;
end $$;

create or replace function shop_respond(p_request uuid, p_accept boolean, p_reason text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare sid uuid; cust uuid; nos int[];
begin
  select shop_id, customer_id into sid, cust from tickets where group_id = p_request and status = 'requested' limit 1;
  if sid is null then
    if exists (select 1 from tickets where group_id = p_request) then return jsonb_build_object('status', 'done'); end if;
    raise exception 'الطلب ده مش موجود.' using errcode = 'P0001';
  end if;
  perform require_staff(sid);
  perform lock_shop(sid);
  if not p_accept then
    update tickets set status = 'rejected', responded_at = now(), reject_reason = nullif(left(trim(coalesce(p_reason, '')), 200), '')
      where group_id = p_request and status = 'requested';
    perform notify_user(cust, sid, 'warn', 'المحل مش هيقدر ياخد حجزك',
      coalesce('السبب: ' || nullif(trim(p_reason), ''), 'جرّب محل تاني قريب أو وقت تاني.'));
    return jsonb_build_object('status', 'rejected');
  end if;
  nos := accept_request(p_request);
  return jsonb_build_object('status', 'accepted', 'numbers', to_jsonb(nos));
end $$;

/** Booking: a request, accepted at once when the shop turned on auto-accept and the plan has room. */
create or replace function book(p_shop uuid, p_members jsonb, p_pref_chair uuid default null,
                                p_mode text default 'walk', p_travel_min int default 10, p_request_id text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  u uuid := require_user(); p profiles; s shops; grp uuid := gen_random_uuid();
  m jsonb; k text; keys text[]; dur int; price int; n int; i int := 0; t tickets; out_ids uuid[] := '{}';
  prev jsonb; res jsonb; nos int[]; auto boolean := false;
begin
  select * into p from profiles where id = u for update;     -- one booking at a time per customer
  if p.id is null then raise exception 'لازم تسجل دخول الأول.' using errcode = 'P0001'; end if;
  if coalesce(p.phone, '') = '' or length(trim(p.full_name)) < 2 then
    raise exception 'اكتب اسمك ورقم موبايلك الأول.' using errcode = 'P0001';
  end if;
  if p_request_id is not null then
    select result into prev from booking_requests where request_id = p_request_id and customer_id = u;
    if prev is not null then return prev; end if;
  end if;
  if exists (select 1 from tickets where customer_id = u and status in ('requested', 'queued', 'called', 'serving', 'done')) then
    raise exception 'عندك حجز شغال بالفعل.' using errcode = 'P0001';
  end if;
  if jsonb_typeof(p_members) <> 'array' or jsonb_array_length(p_members) not between 1 and 5 then
    raise exception 'عدد الأفراد من 1 لـ 5.' using errcode = 'P0001';
  end if;
  if p_mode not in ('walk', 'car') then raise exception 'طريقة المجي مش مظبوطة.' using errcode = 'P0001'; end if;
  s := lock_shop(p_shop);
  if not shop_bookable(p_shop) then raise exception 'المحل ده مش بياخد حجوزات من احلقلي دلوقتي.' using errcode = 'P0001'; end if;
  if not s.is_open then raise exception 'المحل مقفول دلوقتي.' using errcode = 'P0001'; end if;
  if p_pref_chair is not null and not exists (select 1 from chairs where id = p_pref_chair and shop_id = p_shop) then
    raise exception 'الحلاق ده مش في المحل.' using errcode = 'P0001';
  end if;
  n := jsonb_array_length(p_members);
  for m in select value from jsonb_array_elements(p_members) loop
    i := i + 1;
    if jsonb_typeof(m) <> 'array' or jsonb_array_length(m) = 0 then raise exception 'اختار خدمة لكل فرد.' using errcode = 'P0001'; end if;
    select array_agg(distinct x) into keys from jsonb_array_elements_text(m) x;
    dur := 0; price := 0;
    foreach k in array keys loop
      if not svc_offered(p_shop, k) then raise exception 'الخدمة دي مش موجودة في المحل.' using errcode = 'P0001'; end if;
      dur := dur + (select duration_min from service_catalog where key = k);
      price := price + svc_price(s, k);
    end loop;
    insert into tickets (shop_id, customer_id, group_id, group_index, group_size, no, name, phone, source, services,
                         duration_min, price, preferred_chair_id, queue_pos, travel_mode, travel_min, checked_in, status, requested_at)
    values (p_shop, u, grp, i, n, null,
            case when n > 1 then p.full_name || ' · فرد ' || i else p.full_name end, p.phone, 'app', keys,
            dur, price, p_pref_chair, null, p_mode, greatest(0, least(240, p_travel_min)), false, 'requested', now())
    returning * into t;
    out_ids := out_ids || t.id;
  end loop;

  if s.auto_accept and shop_mode(p_shop) = 'system' then
    begin
      nos := accept_request(grp);
      auto := true;
    exception when others then auto := false;   -- plan full: stays a request for the barber to decide
    end;
  end if;

  if auto then
    perform notify_user(s.owner_id, p_shop, 'bell', 'حجز جديد اتقبل تلقائي',
      format('%s حجز%s. رقم %s.', p.full_name, case when n > 1 then format(' لـ %s أفراد', n) else '' end,
             array_to_string(array(select '#' || x from unnest(nos) x), ' و')));
    res := jsonb_build_object('request_id', grp, 'ticket_ids', to_jsonb(out_ids), 'status', 'accepted', 'numbers', to_jsonb(nos));
  else
    perform notify_user(s.owner_id, p_shop, 'bell', 'طلب حجز جديد',
      format('%s عايز يحجز%s. اقبل أو ارفض من «الطلبات».', p.full_name, case when n > 1 then format(' لـ %s أفراد', n) else '' end));
    perform notify_user(u, p_shop, 'info', 'طلبك اتبعت للمحل', 'الطلب قيد التأكيد لحد ما الحلاق يرد. هنبلغك أول ما يرد.');
    res := jsonb_build_object('request_id', grp, 'ticket_ids', to_jsonb(out_ids), 'status', 'requested');
  end if;
  if p_request_id is not null then
    insert into booking_requests (request_id, customer_id, result) values (p_request_id, u, res);
  end if;
  return res;
end $$;

/**
 * Simple tier (and anyone): close one accepted customer from the list. 'done' = served and paid at the
 * shop (cash or the shop's own numbers); 'no_show' = didn't come. Frees the chair if they were on one.
 */
create or replace function shop_close_ticket(p_ticket uuid, p_outcome text) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets;
begin
  select * into t from tickets where id = p_ticket;
  if t.id is null then raise exception 'الحجز ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_staff(t.shop_id);
  if p_outcome not in ('done', 'no_show') then raise exception 'طلب مش مظبوط.' using errcode = 'P0001'; end if;
  perform lock_shop(t.shop_id);
  select * into t from tickets where id = p_ticket;
  if t.status not in ('queued', 'called', 'serving') then return; end if;
  update chairs set status = 'free', ticket_id = null, ends_at = null, grace_until = null where ticket_id = t.id;
  if p_outcome = 'done' then
    update tickets set status = 'paid', finished_at = now(), pay_method = 'cash', paid_total = t.price, chair_id = null where id = t.id;
    perform notify_user(t.customer_id, t.shop_id, 'ok', 'نعيمًا!', 'خلصت الحلاقة. قيّم المحل من الأبليكيشن.');
  else
    update tickets set status = 'no_show', chair_id = null where id = t.id;
    update profiles set no_shows = no_shows + 1 where id = t.customer_id;
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'المحل سجلك غياب', 'الحجز اتلغى عشان مجتش.');
  end if;
  perform settle_shop(t.shop_id, now());
end $$;

/** Accepted customers still to serve, with their phone (staff only). For the simple tier's list. */
create or replace function shop_accepted(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'no', t.no, 'name', t.name, 'phone', coalesce(p.phone, t.phone),
                                        'services', to_jsonb(t.services), 'price', t.price, 'status', t.status,
                                        'accepted_at', t.responded_at) order by t.queue_pos)
    from tickets t left join profiles p on p.id = t.customer_id
    where t.shop_id = p_shop and t.status in ('queued', 'called', 'serving')), '[]'::jsonb);
end $$;

/** The signed-in owner's / worker's shops, with tier and settings (for the barber screen). */
create or replace function my_shops() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'slug', s.slug, 'name', s.name, 'is_verified', s.is_verified,
                                               'is_open', s.is_open, 'owner', s.owner_id = auth.uid(), 'state', sub_state(s.id),
                                               'plan', su.plan, 'tier', pl.tier, 'mode', pl.mode, 'plan_name', pl.name,
                                               'limit', pl.monthly_tickets, 'auto_accept', s.auto_accept,
                                               'used', coalesce((select tickets from shop_usage where shop_id = s.id and month = month_key(now())), 0))
                            order by s.created_at), '[]'::jsonb)
  from shops s
  left join subscriptions su on su.shop_id = s.id
  left join plans pl on pl.key = su.plan
  where s.owner_id = auth.uid() or exists (select 1 from chairs c where c.shop_id = s.id and c.profile_id = auth.uid())
$$;

/** Admin list shows each pending shop's tier too. */
create or replace function admin_pending_shops() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'area', s.area, 'lat', s.lat, 'lng', s.lng,
      'owner', p.full_name, 'phone', p.phone, 'chairs', (select count(*) from chairs c where c.shop_id = s.id),
      'created_at', s.created_at, 'google_place_id', s.google_place_id,
      'plan_name', (select pl.name from subscriptions su join plans pl on pl.key = su.plan where su.shop_id = s.id)) order by s.created_at)
    from shops s join profiles p on p.id = s.owner_id
    where not s.is_verified), '[]'::jsonb);
end $$;

-- New shops start on the simple tier's trial until the owner picks; simple shops don't auto-move the queue.
create or replace function shops_after_insert() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into subscriptions (shop_id, plan, cycle, status, trial_ends_at) values (new.id, 'start', 'month', 'trial', now() + interval '7 days')
  on conflict (shop_id) do nothing;
  insert into shop_pay_settings (shop_id) values (new.id) on conflict (shop_id) do nothing;
  update shops set auto_advance = false where id = new.id;
  return new;
end $$;
