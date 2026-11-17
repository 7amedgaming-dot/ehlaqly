-- Haircut style per person (فيد، أندركت، …) with a note for the barber, and a visible loyalty card:
-- in shops that switch it on (shops.loyalty10), every 10th finished visit is free (the first service).

alter table tickets add column if not exists style text check (style is null or style ~ '^[a-z_]{2,24}$');
alter table tickets add column if not exists style_note text check (style_note is null or length(style_note) <= 200);

/**
 * The customer adds the haircut style (and a note) to each person of their own request, right after
 * booking. p_items = [{"style": "fade", "note": "..."}] in the same order as the people (group_index 1..n).
 */
create or replace function set_request_style(p_request uuid, p_items jsonb) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user(); it jsonb; i int := 0; st text; nt text;
begin
  if not exists (select 1 from tickets where group_id = p_request and customer_id = u) then
    raise exception 'الحجز ده مش بتاعك.' using errcode = 'P0001';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then return; end if;
  for it in select * from jsonb_array_elements(p_items) loop
    i := i + 1;
    st := nullif(trim(coalesce(it->>'style', '')), '');
    nt := nullif(left(trim(coalesce(it->>'note', '')), 200), '');
    if st is not null and st !~ '^[a-z_]{2,24}$' then raise exception 'شكل القصة مش مظبوط.' using errcode = 'P0001'; end if;
    update tickets set style = st, style_note = nt
      where group_id = p_request and customer_id = u and group_index = i and status in ('requested', 'booked', 'queued');
  end loop;
end $$;

/** Finished (paid) visits of a customer at a shop. */
create or replace function visits_at(p_shop uuid, p_customer uuid) returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from tickets where shop_id = p_shop and customer_id = p_customer and status = 'paid'
$$;

/** This visit is the free one (loyalty on, and 9, 19, 29 … visits already paid). */
create or replace function loyalty_free_next(p_shop uuid, p_customer uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select loyalty10 from shops where id = p_shop), false) and p_customer is not null
         and visits_at(p_shop, p_customer) % 10 = 9
$$;

/** The signed-in customer's loyalty cards: shops with the card on where they have visits. */
create or replace function my_loyalty() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('shop', s.name, 'slug', s.slug, 'visits', v.n, 'stamps', v.n % 10,
                                               'free_next', v.n % 10 = 9) order by v.last desc), '[]'::jsonb)
  from (select shop_id, count(*)::int n, max(finished_at) last from tickets
        where customer_id = auth.uid() and status = 'paid' group by shop_id) v
  join shops s on s.id = v.shop_id
  where s.loyalty10
$$;

/** Loyalty card on one shop's page for the signed-in customer (null when the shop doesn't run one). */
create or replace function shop_loyalty(p_shop uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select case when s.loyalty10 then jsonb_build_object('stamps', visits_at(s.id, auth.uid()) % 10,
              'free_next', auth.uid() is not null and visits_at(s.id, auth.uid()) % 10 = 9) end
  from shops s where s.id = p_shop
$$;

-- Requests now carry each person's style and whether this visit is the free one.
create or replace function shop_requests(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((
    select jsonb_agg(r order by r->>'requested_at') from (
      select jsonb_build_object('request_id', t.group_id, 'name', min(p.full_name), 'phone', min(p.phone), 'people', count(*),
                                'requested_at', min(t.requested_at), 'scheduled_at', min(t.scheduled_at),
                                'price', sum(t.price), 'duration_min', sum(t.duration_min),
                                'no_shows', coalesce(max(p.no_shows), 0),
                                'visits', visits_at(p_shop, (array_agg(t.customer_id))[1]),
                                'free_visit', loyalty_free_next(p_shop, (array_agg(t.customer_id))[1]),
                                'members', jsonb_agg(jsonb_build_object('services', to_jsonb(t.services), 'price', t.price,
                                                                        'style', t.style, 'note', t.style_note) order by t.group_index)) as r
      from tickets t left join profiles p on p.id = t.customer_id
      where t.shop_id = p_shop and t.status = 'requested'
      group by t.group_id) x), '[]'::jsonb);
end $$;

create or replace function shop_accepted(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_shop);
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', t.id, 'no', t.no, 'name', t.name, 'phone', coalesce(p.phone, t.phone),
                                        'services', to_jsonb(t.services), 'price', t.price, 'status', t.status,
                                        'scheduled_at', t.scheduled_at, 'accepted_at', t.responded_at,
                                        'style', t.style, 'note', t.style_note,
                                        'free_visit', coalesce(t.group_index, 1) = 1 and loyalty_free_next(t.shop_id, t.customer_id))
                     order by (t.status = 'booked'), coalesce(t.scheduled_at, t.responded_at), t.queue_pos)
    from tickets t left join profiles p on p.id = t.customer_id
    where t.shop_id = p_shop and t.status in ('booked', 'queued', 'called', 'serving')), '[]'::jsonb);
end $$;

/** Closing a visit by hand now applies the loyalty discount (same rule as pay()). */
create or replace function shop_close_ticket(p_ticket uuid, p_outcome text) returns void
language plpgsql security definer set search_path = public as $$
declare t tickets; s shops; disc int := 0;
begin
  select * into t from tickets where id = p_ticket;
  if t.id is null then raise exception 'الحجز ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_staff(t.shop_id);
  if p_outcome not in ('done', 'no_show', 'cancel') then raise exception 'طلب مش مظبوط.' using errcode = 'P0001'; end if;
  s := lock_shop(t.shop_id);
  select * into t from tickets where id = p_ticket;
  if p_outcome = 'cancel' then
    if t.status <> 'booked' then return; end if;
    update tickets set status = 'cancelled' where id = t.id;
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'المحل لغى ميعادك', 'كلّم المحل أو احجز ميعاد تاني.');
    return;
  end if;
  if t.status not in ('queued', 'called', 'serving') then return; end if;
  update chairs set status = 'free', ticket_id = null, ends_at = null, grace_until = null where ticket_id = t.id;
  if p_outcome = 'done' then
    if loyalty_free_next(t.shop_id, t.customer_id) then disc := least(t.price, svc_price(s, t.services[1])); end if;
    update tickets set status = 'paid', finished_at = now(), pay_method = 'cash', pay_discount = disc, paid_total = t.price - disc, chair_id = null
      where id = t.id;
    perform notify_user(t.customer_id, t.shop_id, 'ok', 'نعيمًا!',
      case when disc > 0 then 'الحلاقة دي كانت ببلاش من كارت الولاء. قيّم المحل من الأبليكيشن.' else 'خلصت الحلاقة. قيّم المحل من الأبليكيشن.' end);
  else
    update tickets set status = 'no_show', chair_id = null where id = t.id;
    update profiles set no_shows = no_shows + 1 where id = t.customer_id;
    perform notify_user(t.customer_id, t.shop_id, 'warn', 'المحل سجلك غياب', 'الحجز اتلغى عشان مجتش.');
  end if;
  perform settle_shop(t.shop_id, now());
end $$;

do $$
declare f text;
begin
  foreach f in array array['visits_at(uuid,uuid)', 'loyalty_free_next(uuid,uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
end $$;
