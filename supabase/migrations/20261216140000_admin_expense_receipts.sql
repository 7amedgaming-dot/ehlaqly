-- Phase 15 / Admin OS 4.0, A4-05: a private receipt picture for a platform expense (one-off or fixed monthly).
-- The expense row itself stays write-once. A new picture replaces the one shown; the old one is kept with who replaced it.

create table platform_expense_receipts (
  id uuid primary key default gen_random_uuid(),
  expense_id uuid not null references platform_expenses (id),
  mime text not null check (mime in ('image/jpeg', 'image/png')),
  image bytea not null check (octet_length(image) between 8 and 1048576),
  created_by uuid references profiles (id),
  created_at timestamptz not null default now(),
  replaced_by uuid references profiles (id),
  replaced_at timestamptz
);
create unique index platform_expense_receipts_current on platform_expense_receipts (expense_id) where replaced_at is null;
alter table platform_expense_receipts enable row level security;
revoke all on platform_expense_receipts from public, anon, authenticated;

/** Books admin: attach or replace the picture. Sending the same picture again changes nothing. */
create function admin_expense_receipt_set(p_expense uuid, p_mime text, p_image text) returns void
language plpgsql security definer set search_path = public as $$
declare e platform_expenses; cur platform_expense_receipts; img bytea;
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  select * into e from platform_expenses where id = p_expense for update;
  if e.id is null then raise exception 'المصروف مش موجود.' using errcode = 'P0001'; end if;
  if e.voided_at is not null then raise exception 'المصروف ده ملغي، فمينفعش تضيفله إيصال.' using errcode = 'P0001'; end if;
  if coalesce(p_image, '') = '' or length(p_image) > 1398104 or p_mime is null or p_mime not in ('image/jpeg', 'image/png') then
    raise exception 'ارفع صورة JPG أو PNG بحجم لحد ١ ميجابايت.' using errcode = 'P0001';
  end if;
  begin
    img := decode(p_image, 'base64');
  exception when invalid_parameter_value then
    raise exception 'صورة الإيصال مش مظبوطة.' using errcode = 'P0001';
  end;
  if octet_length(img) not between 8 and 1048576
    or (p_mime = 'image/jpeg' and substring(img from 1 for 3) <> decode('ffd8ff', 'hex'))
    or (p_mime = 'image/png' and substring(img from 1 for 8) <> decode('89504e470d0a1a0a', 'hex')) then
    raise exception 'صورة الإيصال مش مظبوطة.' using errcode = 'P0001';
  end if;
  select * into cur from platform_expense_receipts where expense_id = e.id and replaced_at is null;
  if cur.image = img then return; end if;
  update platform_expense_receipts set replaced_at = now(), replaced_by = auth.uid() where id = cur.id;
  insert into platform_expense_receipts (expense_id, mime, image, created_by) values (e.id, p_mime, img, auth.uid());
end $$;

/** Books admin: the picture shown for an expense, or null. A voided expense keeps its picture. */
create function admin_expense_receipt(p_expense uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  return (select jsonb_build_object('mime', mime, 'image', replace(encode(image, 'base64'), chr(10), ''))
          from platform_expense_receipts where expense_id = p_expense and replaced_at is null);
end $$;
revoke all on function admin_expense_receipt_set(uuid, text, text), admin_expense_receipt(uuid) from public, anon;
grant execute on function admin_expense_receipt_set(uuid, text, text), admin_expense_receipt(uuid) to authenticated;

-- live version: 20261215050134_platform_treasuries_ui.sql; each expense says whether it has a receipt (the picture itself is read on demand)
create or replace function admin_books(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare t0 timestamptz := (p_from::timestamp at time zone 'Africa/Cairo'); t1 timestamptz := ((p_to + 1)::timestamp at time zone 'Africa/Cairo');
        -- the period just before, the same number of days, for «compared with before»
        days int := p_to - p_from + 1;
        p0 timestamptz := ((p_from - (p_to - p_from + 1))::timestamp at time zone 'Africa/Cairo');
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_to < p_from or p_to - p_from > 800 then raise exception 'المدة مش مظبوطة.' using errcode = 'P0001'; end if;
  return (with paid as (
      select i.*, pl.name as plan_name from invoices i join plans pl on pl.key = i.plan
      where i.status = 'paid' and coalesce(i.settled_at, i.created_at) >= t0 and coalesce(i.settled_at, i.created_at) < t1
    ), exp as (
      select * from platform_expenses where voided_at is null and day between p_from and p_to
    ), refunds as (
      select r.* from plan_refunds r where r.created_at >= t0 and r.created_at < t1
    ), led as (   -- written by hand in the ledger: other income and transfer fees (a reversal takes them back)
      select coalesce(-sum(l.amount) filter (where l.account like 'revenue:other:%'), 0) / 100.0 as other,
             coalesce(sum(l.amount) filter (where l.account = 'fee'), 0) / 100.0 as fees
      from platform_journal_lines l join platform_journal j on j.id = l.journal_id where j.day between p_from and p_to
    ), led0 as (
      select coalesce(-sum(l.amount) filter (where l.account like 'revenue:other:%'), 0) / 100.0 as other,
             coalesce(sum(l.amount) filter (where l.account = 'fee'), 0) / 100.0 as fees
      from platform_journal_lines l join platform_journal j on j.id = l.journal_id where j.day between p_from - days and p_from - 1
    ), mrr as (
      select coalesce(sum(case when su.cycle = 'year' then (plan_quote(su.plan, 'month')->>'egp')::numeric * 10 / 12
                               else (plan_quote(su.plan, 'month')->>'egp')::numeric end), 0)::int as egp
      from subscriptions su join shops s on s.id = su.shop_id join plans pl on pl.key = su.plan and pl.active
      where s.deleted_at is null and sub_state(s.id) = 'active'
    )
    select jsonb_build_object(
      'from', p_from, 'to', p_to,
      'revenue_egp', (select coalesce(sum(egp), 0) from paid),
      'revenue_usd', (select coalesce(sum(usd), 0) from paid),
      'invoices', (select count(*) from paid),
      'discounts_egp', (select coalesce(sum(greatest(coalesce(usd_full, usd) - usd, 0) * egp_per_usd), 0)::int from paid),
      'by_month', coalesce((select jsonb_agg(jsonb_build_object('month', m, 'egp', e, 'usd', u, 'n', n) order by m) from (
          select to_char(coalesce(settled_at, created_at) at time zone 'Africa/Cairo', 'YYYY-MM') m, sum(egp) e, sum(usd) u, count(*) n from paid group by 1) x), '[]'::jsonb),
      'by_plan', coalesce((select jsonb_agg(jsonb_build_object('plan', plan_name, 'egp', e, 'n', n) order by e desc) from (
          select plan_name, sum(egp) e, count(*) n from paid group by 1) x), '[]'::jsonb),
      'by_method', coalesce((select jsonb_agg(jsonb_build_object('method', provider, 'egp', e, 'n', n) order by e desc) from (
          select provider, sum(egp) e, count(*) n from paid group by 1) x), '[]'::jsonb),
      'mrr_egp', (select egp from mrr),
      'arr_egp', (select egp * 12 from mrr),
      'refunds_egp', (select coalesce(sum(egp), 0) from refunds),
      'net_revenue_egp', (select coalesce(sum(egp), 0) from paid) - (select coalesce(sum(egp), 0) from refunds),
      'other_revenue_egp', (select other from led),
      'fees_egp', (select fees from led),
      'branches_egp', (select coalesce(sum(egp), 0) from paid where kind = 'branches'),
      -- not money in hand: paying shops whose period ends in the next 30 days, at today's price for their cycle
      'renewals_30d', (select jsonb_build_object('shops', count(*), 'egp', coalesce(sum((plan_quote(su.plan, su.cycle)->>'egp')::int), 0))
                  from subscriptions su join shops s on s.id = su.shop_id join plans pl on pl.key = su.plan and pl.active
                  where s.deleted_at is null and sub_state(s.id) = 'active'
                    and su.period_end >= now() and su.period_end < now() + interval '30 days'),
      'previous', jsonb_build_object('from', p_from - days, 'to', p_from - 1,
        'revenue_egp', (select coalesce(sum(egp), 0) from invoices where status = 'paid'
                          and coalesce(settled_at, created_at) >= p0 and coalesce(settled_at, created_at) < t0),
        'refunds_egp', (select coalesce(sum(egp), 0) from plan_refunds where created_at >= p0 and created_at < t0),
        'expenses', (select coalesce(sum(amount), 0) from platform_expenses where voided_at is null and day between p_from - days and p_from - 1),
        'other_revenue_egp', (select other from led0), 'fees_egp', (select fees from led0)),
      'shops', (select jsonb_object_agg(st, n) from (select sub_state(s.id) st, count(*) n from shops s where s.deleted_at is null group by 1) x),
      'unpaid', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'shop', s.name, 'plan', pl.name, 'egp', i.egp, 'created_at', i.created_at,
                                                              'submitted', i.submitted_at is not null, 'days', (now()::date - i.created_at::date)) order by i.created_at)
                          from invoices i join shops s on s.id = i.shop_id join plans pl on pl.key = i.plan
                          where i.status = 'pending' and s.deleted_at is null), '[]'::jsonb),
      'overdue', coalesce((select jsonb_agg(jsonb_build_object('id', s.id, 'shop', s.name, 'state', sub_state(s.id), 'plan', pl.name,
                                                               'until', coalesce(su.period_end, su.trial_ends_at)) order by coalesce(su.period_end, su.trial_ends_at))
                           from shops s join subscriptions su on su.shop_id = s.id join plans pl on pl.key = su.plan
                           where s.deleted_at is null and sub_state(s.id) in ('grace', 'ended')), '[]'::jsonb),
      'expenses', (select coalesce(sum(amount), 0) from exp),
      'expenses_by_category', coalesce((select jsonb_agg(jsonb_build_object('category', category, 'amount', a) order by a desc) from (
          select category, sum(amount) a from exp group by 1) x), '[]'::jsonb),
      'expense_list', coalesce((select jsonb_agg(to_jsonb(e) || jsonb_build_object('has_receipt', exists (
          select 1 from platform_expense_receipts r where r.expense_id = e.id and r.replaced_at is null)) order by e.day desc, e.created_at desc) from (
          select * from platform_expenses where day between p_from and p_to order by day desc limit 300) e), '[]'::jsonb),
      -- profit = what was collected plus other income, less money sent back, the platform's own expenses and transfer fees
      'profit_egp', (select coalesce(sum(egp), 0) from paid) - (select coalesce(sum(egp), 0) from refunds)
                    - (select coalesce(sum(amount), 0) from exp) + (select other - fees from led)));
end $$;
