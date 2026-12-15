-- Admin OS 4.0 A4-05 part 2: treasuries the owner names himself, opening balances, transfers, other income and
-- reversals, on the ledger of 20261214205326_platform_ledger.sql (docs/ADMIN_LEDGER_DESIGN.md).
-- Owner decisions 2026-12-15: Paymob money waits in its own clearing treasury, reports stay cash basis,
-- only the super admin closes a month (A4-07). No treasury or balance is invented here.
-- Money lands by itself in the treasury of its payment method when exactly one active treasury has that kind;
-- none or several (nobody can tell which) stays in «unassigned» until someone transfers it.

insert into platform_treasuries (key, name, kind) values ('paymob_clearing', 'Paymob (فلوس لسه ما وصلتش)', 'paymob_clearing')
  on conflict (key) do nothing;
alter table platform_expenses add column if not exists treasury text references platform_treasuries (key);

/** Internal: the treasury key of a payment method ('vodafone_cash', 'instapay', 'bank', 'cash', 'paymob'). */
create or replace function platform_treasury_route(p_method text) returns text
language sql stable security definer set search_path = public as $$
  select case when count(*) = 1 then min(key) else 'unassigned' end from platform_treasuries
  where active and kind = case when p_method = 'paymob' then 'paymob_clearing' else p_method end
$$;

/** Internal: refuses a treasury that is missing or closed. Holds the row so it can't be closed meanwhile. */
create or replace function platform_treasury_usable(p_key text) returns uuid
language plpgsql security definer set search_path = public as $$
declare id_ uuid;
begin
  select id into id_ from platform_treasuries where key = p_key and active for share;
  if id_ is null then raise exception 'الخزنة مش موجودة أو مقفولة.' using errcode = 'P0001'; end if;
  return id_;
end $$;

/** Internal: EGP from a form to piasters. Refuses more than two decimals instead of rounding. */
create or replace function platform_piasters(p_amount numeric, p_zero boolean default false) returns bigint
language plpgsql immutable set search_path = public as $$
begin
  if p_amount is null or p_amount < 0 or (p_amount = 0 and not p_zero) or p_amount > 50000000 or p_amount <> round(p_amount, 2) then
    raise exception 'اكتب المبلغ.' using errcode = 'P0001';
  end if;
  return (p_amount * 100)::bigint;
end $$;

/** Internal: books permission, a request id, and a day that is not in the future (today in Cairo by default). */
create or replace function platform_ledger_day(p_day date, p_request uuid) returns date
language plpgsql stable security definer set search_path = public as $$
declare today date := (now() at time zone 'Africa/Cairo')::date;
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_request is null then raise exception 'حدّث الصفحة وجرّب تاني.' using errcode = 'P0001'; end if;
  if coalesce(p_day, today) > today then raise exception 'التاريخ ده لسه ما جاش.' using errcode = 'P0001'; end if;
  return coalesce(p_day, today);
end $$;

-- live version before this: 20261214212419_platform_ledger_posting.sql (treasury by payment method)
create or replace function platform_ledger_on_invoice() returns trigger
language plpgsql security definer set search_path = public as $$
declare amt bigint := new.egp::bigint * 100;
begin
  if new.status <> 'paid' or (tg_op = 'UPDATE' and old.status = 'paid') or new.egp <= 0 or new.provider = 'coupon' then
    return null;
  end if;
  perform platform_ledger_post(
    (coalesce(new.settled_at, now()) at time zone 'Africa/Cairo')::date, 'revenue',
    jsonb_build_array(jsonb_build_object('account', 'treasury', 'treasury', platform_treasury_route(new.provider), 'amount', amt),
                      jsonb_build_object('account', case when new.kind = 'branches' then 'revenue:branches' else 'revenue:subscriptions' end,
                                         'amount', -amt)),
    'invoice', new.id::text, null, format('فاتورة اشتراك %s · %s', coalesce(new.number::text, '-'), new.provider));
  return null;
end $$;

-- live version before this: 20261214212419_platform_ledger_posting.sql (treasury by refund method)
create or replace function platform_ledger_on_refund() returns trigger
language plpgsql security definer set search_path = public as $$
declare amt bigint := new.egp::bigint * 100;
begin
  perform platform_ledger_post((new.created_at at time zone 'Africa/Cairo')::date, 'refund',
    jsonb_build_array(jsonb_build_object('account', 'contra_revenue:refunds', 'amount', amt),
                      jsonb_build_object('account', 'treasury', 'treasury', platform_treasury_route(new.method), 'amount', -amt)),
    'refund', new.id::text, null, format('استرداد · %s', new.method));
  return null;
end $$;

-- live version before this: 20261214212419_platform_ledger_posting.sql (treasury chosen on the expense)
create or replace function platform_ledger_on_expense() returns trigger
language plpgsql security definer set search_path = public as $$
declare amt bigint := round(new.amount * 100)::bigint; orig uuid;
begin
  if tg_op = 'INSERT' then
    perform platform_ledger_post(new.day, 'expense',
      jsonb_build_array(jsonb_build_object('account', 'expense:' || new.category, 'amount', amt),
                        jsonb_build_object('account', 'treasury', 'treasury', coalesce(new.treasury, 'unassigned'), 'amount', -amt)),
      'expense', new.id::text, null, new.note);
    if new.voided_at is null then return null; end if;   -- backfill: a row already voided also gets its reversal
  elsif old.voided_at is not null or new.voided_at is null then
    return null;
  end if;
  select id into orig from platform_journal where source_type = 'expense' and source_id = new.id::text;
  perform platform_ledger_post((new.voided_at at time zone 'Africa/Cairo')::date, 'reversal',
    jsonb_build_array(jsonb_build_object('account', 'expense:' || new.category, 'amount', -amt),
                      jsonb_build_object('account', 'treasury', 'treasury', coalesce(new.treasury, 'unassigned'), 'amount', amt)),
    'expense_void', new.id::text, null, new.note, coalesce(new.void_reason, 'إلغاء مصروف قديم'), orig);
  return null;
end $$;

-- live version before this: 20261214051901_admin_expense_void_reason.sql (+ treasury)
create or replace function platform_expenses_guard() returns trigger language plpgsql as $$
begin
  if old.voided_at is not null then raise exception 'المصروف ده ملغي ومبيتعدلش.' using errcode = 'P0001'; end if;
  if (new.day, new.category, new.amount, new.note, new.created_by, new.created_at, new.request_id, new.treasury)
     is distinct from (old.day, old.category, old.amount, old.note, old.created_by, old.created_at, old.request_id, old.treasury)
     or new.voided_at is null or new.voided_by is null or new.void_reason is null then
    raise exception 'المصروف مبيتعدلش. تقدر تلغيه بسبب.' using errcode = 'P0001';
  end if;
  return new;
end $$;

drop function if exists admin_expense_add(text, numeric, text, date, uuid);
-- live version before this: 20261214051901_admin_expense_void_reason.sql (+ p_treasury)
create or replace function admin_expense_add(p_category text, p_amount numeric, p_note text default '', p_day date default null,
                                             p_request uuid default null, p_treasury text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare id_ uuid; by_ uuid;
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_category not in ('hosting', 'messaging', 'ads', 'domain', 'tools', 'salaries', 'other') then raise exception 'اختار النوع.' using errcode = 'P0001'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000000 or p_amount <> round(p_amount, 2) then
    raise exception 'اكتب المبلغ.' using errcode = 'P0001';
  end if;
  if p_treasury is not null then perform platform_treasury_usable(p_treasury); end if;
  insert into platform_expenses (day, category, amount, note, created_by, request_id, treasury)
  values (coalesce(p_day, (now() at time zone 'Africa/Cairo')::date), p_category, p_amount, left(trim(coalesce(p_note, '')), 160), auth.uid(), p_request, p_treasury)
  on conflict (request_id) where request_id is not null do nothing
  returning id into id_;
  if id_ is null then   -- the same request was saved before: hand back that row, never a second expense
    select id, created_by into id_, by_ from platform_expenses where request_id = p_request;
    if by_ is distinct from auth.uid() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  end if;
  return id_;
end $$;

-- live version before this: 20261214205326_platform_ledger.sql (+ opened)
create or replace function admin_ledger(p_from date, p_to date, p_treasury text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 800 then
    raise exception 'المدة مش مظبوطة.' using errcode = 'P0001';
  end if;
  return jsonb_build_object(
    'from', p_from, 'to', p_to,
    'treasuries', coalesce((select jsonb_agg(jsonb_build_object('key', t.key, 'name', t.name, 'kind', t.kind, 'active', t.active,
        'opened', exists (select 1 from platform_journal_lines l join platform_journal j on j.id = l.journal_id
                          where l.treasury_id = t.id and j.kind = 'opening'
                            and not exists (select 1 from platform_journal r where r.reverses = j.id)),
        'balance', coalesce((select sum(l.amount) from platform_journal_lines l join platform_journal j on j.id = l.journal_id
                             where l.treasury_id = t.id and j.day <= p_to), 0)) order by t.created_at)
      from platform_treasuries t), '[]'::jsonb),
    'entries', coalesce((select jsonb_agg(e order by e.day desc, e.ref desc) from (
        select j.id, j.ref, j.day, j.kind, j.source_type, j.source_id, j.memo, j.reason, j.reverses, j.created_at,
          (select r.id from platform_journal r where r.reverses = j.id) as reversed_by,
          (select jsonb_agg(jsonb_build_object('account', l.account, 'treasury', t.key, 'amount', l.amount) order by l.id)
             from platform_journal_lines l left join platform_treasuries t on t.id = l.treasury_id where l.journal_id = j.id) as lines
        from platform_journal j
        where j.day between p_from and p_to
          and (p_treasury is null or exists (select 1 from platform_journal_lines l join platform_treasuries t on t.id = l.treasury_id
                                              where l.journal_id = j.id and t.key = p_treasury))
        order by j.day desc, j.ref desc limit 500) e), '[]'::jsonb));
end $$;

-- live version before this: 20261212000340_admin_finance_and_audit.sql (+ other income and transfer fees)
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
      'expense_list', coalesce((select jsonb_agg(to_jsonb(e) order by e.day desc, e.created_at desc) from (
          select * from platform_expenses where day between p_from and p_to order by day desc limit 300) e), '[]'::jsonb),
      -- profit = what was collected plus other income, less money sent back, the platform's own expenses and transfer fees
      'profit_egp', (select coalesce(sum(egp), 0) from paid) - (select coalesce(sum(egp), 0) from refunds)
                    - (select coalesce(sum(amount), 0) from exp) + (select other - fees from led)));
end $$;

/** The balance a treasury starts with, once; a wrong one is reversed first. */
create or replace function admin_treasury_opening(p_treasury text, p_amount numeric, p_request uuid, p_day date default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare d date := platform_ledger_day(p_day, p_request); amt bigint := platform_piasters(p_amount); tid uuid; id_ uuid;
begin
  select id into tid from platform_treasuries where key = p_treasury and active and kind not in ('unassigned', 'paymob_clearing') for update;
  if tid is null then raise exception 'الخزنة مش موجودة أو مقفولة.' using errcode = 'P0001'; end if;
  select id into id_ from platform_journal where request_id = p_request;
  if id_ is not null then return id_; end if;
  if exists (select 1 from platform_journal_lines l join platform_journal j on j.id = l.journal_id
             where l.treasury_id = tid and j.kind = 'opening' and not exists (select 1 from platform_journal r where r.reverses = j.id)) then
    raise exception 'رصيد البداية متسجل قبل كده. اعكسه الأول.' using errcode = 'P0001';
  end if;
  return platform_ledger_post(d, 'opening',
    jsonb_build_array(jsonb_build_object('account', 'treasury', 'treasury', p_treasury, 'amount', amt),
                      jsonb_build_object('account', 'equity:opening', 'amount', -amt)), null, null, p_request, 'رصيد البداية');
end $$;

/** A new treasury. The key comes from the request id, so a retried call returns the same one. */
create or replace function admin_treasury_add(p_name text, p_kind text, p_request uuid) returns text
language plpgsql security definer set search_path = public as $$
declare k text; nm text := trim(coalesce(p_name, ''));
begin
  perform platform_ledger_day(null, p_request);
  k := 't_' || replace(p_request::text, '-', '');
  if exists (select 1 from platform_treasuries where key = k) then return k; end if;
  if length(nm) not between 2 and 60 then raise exception 'اكتب اسم الخزنة.' using errcode = 'P0001'; end if;
  if p_kind is null or p_kind not in ('cash', 'vodafone_cash', 'instapay', 'bank', 'other') then raise exception 'اختار النوع.' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtext('platform_treasuries'));
  if exists (select 1 from platform_treasuries where name = nm and key <> k) then raise exception 'فيه خزنة بنفس الاسم.' using errcode = 'P0001'; end if;
  insert into platform_treasuries (key, name, kind, created_by) values (k, nm, p_kind, auth.uid()) on conflict (key) do nothing;
  return k;
end $$;

/** Rename, close or reopen a treasury. One with money in it can't be closed. */
create or replace function admin_treasury_set(p_treasury text, p_name text, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
declare tr platform_treasuries; nm text := trim(coalesce(p_name, ''));
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  perform pg_advisory_xact_lock(hashtext('platform_treasuries'));
  select * into tr from platform_treasuries where key = p_treasury and kind not in ('unassigned', 'paymob_clearing') for update;
  if tr.id is null then raise exception 'الخزنة مش موجودة.' using errcode = 'P0001'; end if;
  if length(nm) not between 2 and 60 then raise exception 'اكتب اسم الخزنة.' using errcode = 'P0001'; end if;
  if exists (select 1 from platform_treasuries where name = nm and id <> tr.id) then raise exception 'فيه خزنة بنفس الاسم.' using errcode = 'P0001'; end if;
  if tr.active and not coalesce(p_active, true)
     and coalesce((select sum(amount) from platform_journal_lines where treasury_id = tr.id), 0) <> 0 then
    raise exception 'الخزنة فيها رصيد. حوّله الأول.' using errcode = 'P0001';
  end if;
  update platform_treasuries set name = nm, active = coalesce(p_active, active) where id = tr.id;
end $$;

/** Money moved between two treasuries: never income or expense. The fee, if any, leaves the first one on top. */
create or replace function admin_ledger_transfer(p_from text, p_to text, p_amount numeric, p_request uuid, p_fee numeric default 0,
                                                 p_day date default null, p_memo text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare d date := platform_ledger_day(p_day, p_request); amt bigint := platform_piasters(p_amount);
        fee bigint := platform_piasters(coalesce(p_fee, 0), true); lines jsonb;
begin
  if p_from is null or p_to is null or p_from = p_to then raise exception 'اختار خزنتين مختلفتين.' using errcode = 'P0001'; end if;
  perform platform_treasury_usable(p_from);
  perform platform_treasury_usable(p_to);
  lines := jsonb_build_array(jsonb_build_object('account', 'treasury', 'treasury', p_to, 'amount', amt),
                             jsonb_build_object('account', 'treasury', 'treasury', p_from, 'amount', -(amt + fee)));
  if fee > 0 then lines := lines || jsonb_build_object('account', 'fee', 'amount', fee); end if;
  return platform_ledger_post(d, 'transfer', lines, null, null, p_request, p_memo);
end $$;

/** احلقلي's income that is not a shop plan. Plan payments never go here: they post by themselves. */
create or replace function admin_ledger_revenue(p_treasury text, p_category text, p_amount numeric, p_memo text, p_request uuid,
                                                p_day date default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare d date := platform_ledger_day(p_day, p_request); amt bigint := platform_piasters(p_amount);
begin
  if p_category is null or p_category not in ('marketing', 'services', 'misc') then raise exception 'اختار النوع.' using errcode = 'P0001'; end if;
  if length(trim(coalesce(p_memo, ''))) < 3 then raise exception 'اكتب الفلوس دي من إيه.' using errcode = 'P0001'; end if;
  perform platform_treasury_usable(p_treasury);
  return platform_ledger_post(d, 'revenue',
    jsonb_build_array(jsonb_build_object('account', 'treasury', 'treasury', p_treasury, 'amount', amt),
                      jsonb_build_object('account', 'revenue:other:' || p_category, 'amount', -amt)), null, null, p_request, p_memo);
end $$;

/** Undo an entry written by hand, with a reason. Invoices, refunds and expenses are corrected where they were made. */
create or replace function admin_ledger_reverse(p_entry uuid, p_reason text) returns uuid
language plpgsql security definer set search_path = public as $$
declare j platform_journal; r text := trim(coalesce(p_reason, ''));
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if length(r) not between 3 and 200 then raise exception 'اكتب السبب.' using errcode = 'P0001'; end if;
  select * into j from platform_journal where id = p_entry for update;
  if j.id is null then raise exception 'القيد مش موجود.' using errcode = 'P0001'; end if;
  if j.source_type is not null or j.kind = 'reversal' then raise exception 'القيد ده مبيتعكسش من هنا.' using errcode = 'P0001'; end if;
  if exists (select 1 from platform_journal where reverses = j.id) then raise exception 'القيد ده معكوس قبل كده.' using errcode = 'P0001'; end if;
  return platform_ledger_post((now() at time zone 'Africa/Cairo')::date, 'reversal',
    (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('account', l.account, 'treasury', t.key, 'amount', -l.amount)) order by l.id)
       from platform_journal_lines l left join platform_treasuries t on t.id = l.treasury_id where l.journal_id = j.id),
    null, null, null, j.memo, r, j.id);
end $$;

do $$
declare f text; has_roles boolean := exists (select 1 from pg_roles where rolname = 'anon');
begin
  foreach f in array array['platform_treasury_route(text)', 'platform_treasury_usable(text)', 'platform_piasters(numeric, boolean)',
    'platform_ledger_day(date, uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if has_roles then execute format('revoke all on function %s from anon, authenticated', f); end if;
  end loop;
  foreach f in array array['admin_expense_add(text, numeric, text, date, uuid, text)', 'admin_treasury_add(text, text, uuid)',
    'admin_treasury_opening(text, numeric, uuid, date)', 'admin_treasury_set(text, text, boolean)',
    'admin_ledger_transfer(text, text, numeric, uuid, numeric, date, text)', 'admin_ledger_revenue(text, text, numeric, text, uuid, date)',
    'admin_ledger_reverse(uuid, text)'] loop
    execute format('revoke all on function %s from public', f);
    if has_roles then
      execute format('revoke all on function %s from anon', f);
      execute format('grant execute on function %s to authenticated', f);
    end if;
  end loop;
end $$;
