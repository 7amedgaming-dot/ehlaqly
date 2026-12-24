-- Admin 4.0 (4.5ب): the customer rates the support after the ticket is closed, and the admin sees where customers book, grouped.

-- 1. one rating per ticket, by the person who opened it, only after the team answered and the ticket is closed.
alter table support_tickets add column if not exists rating smallint check (rating between 1 and 5);

create or replace function support_can_rate(p_ticket uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from support_tickets t where t.id = p_ticket and t.status = 'resolved'
    and exists (select 1 from support_ticket_messages m where m.ticket_id = t.id and m.from_staff));
$$;
revoke all on function support_can_rate(uuid) from public, anon, authenticated;

create or replace function support_ticket_rate(p_ticket uuid, p_rating int) returns void
language plpgsql security definer set search_path = public as $$
declare u uuid := require_user();
begin
  if p_rating is null or p_rating not between 1 and 5 then raise exception 'اختار من نجمة لـ 5 نجوم.' using errcode = 'P0001'; end if;
  update support_tickets set rating = p_rating where id = p_ticket and requester = u and support_can_rate(id);
  if not found then raise exception 'التقييم بيتفتح بعد ما الطلب يتحل.' using errcode = 'P0001', hint = 'not_allowed'; end if;
end $$;
revoke all on function support_ticket_rate(uuid, int) from public, anon;
grant execute on function support_ticket_rate(uuid, int) to authenticated;

-- the same three functions as before (20261212000258, 20261212000347), with the rating added
create or replace function support_ticket_read(p_ticket uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare u uuid := require_user(); ticket support_tickets;
begin
  select * into ticket from support_tickets where id = p_ticket and (requester = u or platform_can('support.tickets'));
  if not found then raise exception 'طلب الدعم مش متاح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return jsonb_build_object('id', ticket.id, 'subject', ticket.subject, 'status', ticket.status, 'updated_at', ticket.updated_at,
    'rating', case when ticket.requester = u then ticket.rating end, 'can_rate', ticket.requester = u and support_can_rate(ticket.id),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'body', body, 'from_staff', from_staff, 'created_at', created_at)
      order by created_at, id), '[]'::jsonb) from support_ticket_messages where ticket_id = ticket.id));
end $$;

create or replace function admin_ticket_detail(p_ticket uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t support_tickets;
begin
  if not platform_can('support.tickets') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  select * into t from support_tickets where id = p_ticket;
  if t.id is null then raise exception 'طلب الدعم مش موجود.' using errcode = 'P0001'; end if;
  return jsonb_build_object('id', t.id, 'no', t.ticket_no, 'subject', t.subject, 'stage', t.stage, 'status', t.status, 'priority', t.priority,
    'category', t.category, 'assignee', t.assignee, 'requester_id', t.requester, 'created_at', t.created_at, 'updated_at', t.updated_at,
    'first_response_at', t.first_response_at, 'resolved_at', t.resolved_at, 'rating', t.rating,
    'requester', (select jsonb_build_object('name', coalesce(nullif(full_name, ''), 'زبون'), 'role', role) from profiles where id = t.requester),
    'shop', support_requester_shop(t.requester),
    'messages', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'body', m.body, 'from_staff', m.from_staff, 'at', m.created_at,
                   'by', case when m.from_staff then coalesce(p.full_name, '') end) order by m.created_at, m.id), '[]'::jsonb)
                 from support_ticket_messages m left join profiles p on p.id = m.sender where m.ticket_id = t.id),
    'notes', (select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'body', n.body, 'at', n.created_at, 'by', coalesce(p.full_name, ''))
                 order by n.created_at), '[]'::jsonb) from support_ticket_notes n left join profiles p on p.id = n.author where n.ticket_id = t.id));
end $$;

create or replace function admin_support_report(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t0 timestamptz := (p_from::timestamp at time zone 'Africa/Cairo'); t1 timestamptz := ((p_to + 1)::timestamp at time zone 'Africa/Cairo');
begin
  if not platform_can('support.tickets') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_to < p_from or p_to - p_from > 400 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  return (with t as (select * from support_tickets where created_at >= t0 and created_at < t1)
    select jsonb_build_object('opened', (select count(*) from t), 'resolved', (select count(*) from t where resolved_at is not null),
      'first_response_min', (select round(avg(extract(epoch from first_response_at - created_at) / 60)::numeric, 0) from t where first_response_at is not null),
      'resolution_hours', (select round(avg(extract(epoch from resolved_at - created_at) / 3600)::numeric, 1) from t where resolved_at is not null),
      'rated', (select count(rating) from t), 'rating_avg', (select round(avg(rating), 1) from t),
      'waiting_first_reply', (select count(*) from support_tickets where first_response_at is null and stage not in ('resolved', 'closed')),
      'by_category', (select coalesce(jsonb_object_agg(category, n), '{}'::jsonb) from (select category, count(*) n from t group by 1) x)));
end $$;

-- 2. customers by governorate and city: who asked for a booking in the last 90 days, by the shop's place (never the
-- customer's own). 1 to 4 customers come back as null, so a small place never points at a person.
create or replace function admin_customer_areas() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('shops.read') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  return (with s as (
      select x.id, x.governorate, x.city_id, shop_listed(x.id) as live from shops x
      where x.deleted_at is null and not is_test_profile(x.owner_id)
    ), c as (
      select s.governorate, s.city_id, count(distinct t.customer_id) as n
      from tickets t join s on s.id = t.shop_id join profiles p on p.id = t.customer_id
      where t.created_at > now() - interval '90 days' and p.deleted_at is null and not is_test_profile(p.id)
      group by 1, 2
    ), r as (
      select s.governorate, s.city_id, count(*) filter (where s.live) as live, coalesce(max(c.n), 0) as n
      from s left join c on c.governorate is not distinct from s.governorate and c.city_id is not distinct from s.city_id
      group by 1, 2
    )
    select coalesce(jsonb_agg(jsonb_build_object('gov', g.name, 'gov_en', g.name_en, 'city', y.name, 'city_en', y.name_en, 'live', r.live,
             'customers', case when r.n = 0 or r.n >= 5 then r.n end)
             order by case when r.n >= 5 then r.n when r.n > 0 then 1 else 0 end desc, g.sort nulls last, y.sort nulls last, y.name), '[]'::jsonb)
    from r left join eg_governorates g on g.code = r.governorate left join eg_cities y on y.id = r.city_id
    where r.n > 0 or r.live > 0);
end $$;
revoke all on function admin_customer_areas() from public, anon;
grant execute on function admin_customer_areas() to authenticated;
