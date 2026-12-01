-- Phase 10, part 4 (master plan R17.7, R17.8):
-- * Pay slips (staff_payslips): the owner approves a worker's month; the statement is frozen as it is then.
--   Paying it writes a payout from the money account picked (the drawer by default) for what is still due, once.
--   The worker and the owner can print it or save it as PDF.
-- * Final settlement: approve and pay what is due up to today, and mark the worker as left (status 'left').
-- * The worker's own account (R17.8): their own statement and slips only (acc_staff_statement now lets the
--   worker read their own chair), their leaves, and two requests: a leave, an advance. The owner is notified
--   and decides; an approved advance is paid from the account the owner picks.

create table if not exists staff_payslips (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  chair_id uuid not null references chairs (id) on delete cascade,
  month text not null check (month ~ '^\d{4}-\d{2}$'),
  snapshot jsonb not null,
  due numeric(12, 2) not null,
  final boolean not null default false,
  approved_by uuid references profiles (id),
  approved_at timestamptz not null default now(),
  paid_at timestamptz,
  paid_by uuid references profiles (id),
  paid_move uuid references acc_staff_moves (id),
  unique (chair_id, month)
);
alter table staff_payslips enable row level security;

create table if not exists staff_advance_requests (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references shops (id) on delete cascade,
  chair_id uuid not null references chairs (id) on delete cascade,
  amount numeric(12, 2) not null check (amount > 0 and amount <= 1000000),
  note text not null default '' check (length(note) <= 200),
  status text not null default 'requested' check (status in ('requested', 'approved', 'refused')),
  decided_by uuid references profiles (id),
  decided_at timestamptz,
  decide_note text not null default '' check (length(decide_note) <= 200),
  move_id uuid references acc_staff_moves (id),
  created_at timestamptz not null default now()
);
alter table staff_advance_requests enable row level security;

/** Internal: the caller's own chair in a shop (a worker linked to it). */
create or replace function my_chair_id(p_shop uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select id from chairs where shop_id = p_shop and profile_id = auth.uid() order by position limit 1
$$;

-- live version: 20261212000157_staff_pay_types_commissions; the worker may read their own
create or replace function acc_staff_statement(p_chair uuid, p_month text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c chairs; st acc_staff; v acc_staff_pay; mk text := coalesce(p_month, month_key(now())); m0 date; m1 date;
        sales numeric; svc_sales numeric; svc_n numeric; comm numeric; adv numeric; ded numeric; bon numeric; paid numeric;
        days int; weeks int; base numeric; tier_pct numeric; svc_pct numeric; ptype text;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الحلاق ده مش موجود.' using errcode = 'P0001'; end if;
  -- the owner, or the worker for their own chair (R17.8)
  if not (is_shop_owner(c.shop_id) or is_admin() or (c.profile_id is not null and c.profile_id = auth.uid())) then
    raise exception 'مش مسموح.' using errcode = 'P0001';
  end if;
  perform require_tier(c.shop_id, 2);
  if mk !~ '^\d{4}-\d{2}$' then raise exception 'الشهر مش مظبوط.' using errcode = 'P0001'; end if;
  select * into st from acc_staff where chair_id = c.id;
  v := acc_staff_pay_for(c.id, mk);
  ptype := coalesce(v.pay_type, 'fixed_pct');
  m0 := (mk || '-01')::date; m1 := (m0 + interval '1 month')::date;

  select coalesce(sum(amount * share), 0), coalesce(sum(amount * share) filter (where kind = 'service'), 0),
         coalesce(sum(share * sign(amount)) filter (where kind = 'service'), 0)
  into sales, svc_sales, svc_n from acc_staff_lines(c.id, m0, m1, coalesce(v.after_discount, true));

  -- tiers: the highest tier reached by the month's sales sets the service %
  select (t->>'pct')::numeric into tier_pct from jsonb_array_elements(coalesce(v.tiers, '[]'::jsonb)) t
  where (t->>'from')::numeric <= sales order by (t->>'from')::numeric desc limit 1;

  if ptype in ('pct', 'fixed_pct') then
    select coalesce(sum(case kind
             when 'service' then amount * share * coalesce(tier_pct, (st.rates->>k)::numeric, v.service_pct, c.commission_pct) / 100
             when 'product' then amount * share * coalesce(v.product_pct, 0) / 100
             when 'drink' then amount * share * coalesce(v.drink_pct, 0) / 100
             else 0 end), 0)
    into comm from acc_staff_lines(c.id, m0, m1, coalesce(v.after_discount, true));
  elsif ptype = 'per_service' then
    comm := svc_n * coalesce(v.per_service, 0);
  else
    comm := 0;
  end if;
  comm := round(comm, 2);

  -- days and weeks worked: attendance of a linked worker, else days with an invoice of theirs
  select count(distinct (a.in_at at time zone 'Africa/Cairo')::date), count(distinct date_trunc('week', a.in_at at time zone 'Africa/Cairo'))
  into days, weeks from attendance a
  where a.shop_id = c.shop_id and c.profile_id is not null and a.profile_id = c.profile_id
    and (a.in_at at time zone 'Africa/Cairo')::date >= m0 and (a.in_at at time zone 'Africa/Cairo')::date < m1;
  if coalesce(days, 0) = 0 then
    select count(distinct (r.created_at at time zone 'Africa/Cairo')::date), count(distinct date_trunc('week', r.created_at at time zone 'Africa/Cairo'))
    into days, weeks from receipts r
    where r.shop_id = c.shop_id and r.voided_at is null and r.kind = 'sale' and r.barber = c.barber_name
      and (r.created_at at time zone 'Africa/Cairo')::date >= m0 and (r.created_at at time zone 'Africa/Cairo')::date < m1;
  end if;

  base := case
    when v.id is null then coalesce(st.salary_monthly, 0)
    when ptype in ('monthly', 'fixed_pct') then v.salary
    when ptype = 'daily' then v.daily * days
    when ptype = 'weekly' then v.weekly * weeks
    else 0 end;

  select coalesce(sum(amount) filter (where kind = 'advance'), 0), coalesce(sum(amount) filter (where kind = 'deduction'), 0),
         coalesce(sum(amount) filter (where kind = 'bonus'), 0), coalesce(sum(amount) filter (where kind = 'payout'), 0)
  into adv, ded, bon, paid from acc_staff_moves where chair_id = c.id and month = mk and voided_at is null;
  svc_pct := coalesce(tier_pct, v.service_pct, c.commission_pct);
  return jsonb_build_object('chair_id', c.id, 'barber', c.barber_name, 'month', mk, 'sales', round(sales, 2), 'commission', comm,
    'commission_pct', c.commission_pct, 'rates', coalesce(st.rates, '{}'::jsonb),
    'salary', base, 'bonus', bon, 'advances', adv, 'deductions', ded, 'paid', paid,
    'due', base + comm + bon - adv - ded - paid,
    'pay', case when v.id is null then null else to_jsonb(v) - 'created_by' end,
    'pay_type', ptype, 'days_worked', coalesce(days, 0), 'weeks_worked', coalesce(weeks, 0), 'services_done', svc_n,
    'service_pct_now', svc_pct, 'tier_pct', tier_pct,
    'moves', coalesce((select jsonb_agg(to_jsonb(m) order by m.created_at desc) from acc_staff_moves m where m.chair_id = c.id and m.month = mk), '[]'::jsonb));
end $$;

/** Owner: approve a worker's month; the statement is frozen. Approving again refreshes it until it is paid. */
create or replace function acc_payslip_approve(p_chair uuid, p_month text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c chairs; st jsonb; x staff_payslips;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الحلاق ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(c.shop_id);
  st := acc_staff_statement(p_chair, p_month);
  select * into x from staff_payslips where chair_id = c.id and month = p_month for update;
  if x.paid_at is not null then raise exception 'القسيمة دي اتقبضت خلاص.' using errcode = 'P0001'; end if;
  insert into staff_payslips (shop_id, chair_id, month, snapshot, due, approved_by)
  values (c.shop_id, c.id, p_month, st, (st->>'due')::numeric, auth.uid())
  on conflict (chair_id, month) do update set snapshot = excluded.snapshot, due = excluded.due, approved_by = excluded.approved_by, approved_at = now()
  returning * into x;
  perform audit_write(c.shop_id, 'payslip.approve', 'staff_payslips', x.id::text, null, jsonb_build_object('worker', c.barber_name, 'month', p_month, 'due', x.due), '');
  return to_jsonb(x);
end $$;

/** Owner: pay an approved slip (what is still due), once, from a money account. */
create or replace function acc_payslip_pay(p_slip uuid, p_account uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare x staff_payslips; mv uuid;
begin
  select * into x from staff_payslips where id = p_slip for update;
  if x.id is null then raise exception 'القسيمة دي مش موجودة.' using errcode = 'P0001'; end if;
  perform require_owner(x.shop_id);
  if x.paid_at is not null then return to_jsonb(x); end if;
  if x.due > 0 then
    mv := acc_staff_move(x.chair_id, 'payout', x.due, x.month, p_account, 'قبض قسيمة ' || x.month);
  end if;
  update staff_payslips set paid_at = now(), paid_by = auth.uid(), paid_move = mv where id = x.id returning * into x;
  perform notify_user((select profile_id from chairs where id = x.chair_id), x.shop_id, 'ok', 'قسيمة القبض', 'قسيمة شهر ' || x.month || ' اتقبضت.');
  return to_jsonb(x);
end $$;

/** Owner: final settlement: approve and pay what is due this month, and mark the worker as left. */
create or replace function acc_staff_final_settlement(p_chair uuid, p_account uuid default null, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare c chairs; x jsonb;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الحلاق ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(c.shop_id);
  x := acc_payslip_approve(p_chair, month_key(now()));
  update staff_payslips set final = true where id = (x->>'id')::uuid;
  x := acc_payslip_pay((x->>'id')::uuid, p_account);
  insert into acc_staff (chair_id, shop_id) values (c.id, c.shop_id) on conflict (chair_id) do nothing;
  update acc_staff set status = 'left', status_since = (now() at time zone 'Africa/Cairo')::date, updated_at = now() where chair_id = c.id;
  perform audit_write(c.shop_id, 'staff.final', 'acc_staff', c.id::text, null, jsonb_build_object('worker', c.barber_name, 'paid', x->'due'), left(trim(coalesce(p_note, '')), 200));
  return x;
end $$;

/** Owner, or the worker for their own chair: the slips. */
create or replace function staff_payslips_list(p_chair uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c chairs;
begin
  select * into c from chairs where id = p_chair;
  if c.id is null then raise exception 'الحلاق ده مش موجود.' using errcode = 'P0001'; end if;
  if not (is_shop_owner(c.shop_id) or is_admin() or (c.profile_id is not null and c.profile_id = auth.uid())) then
    raise exception 'مش مسموح.' using errcode = 'P0001';
  end if;
  return coalesce((select jsonb_agg(to_jsonb(x) - 'approved_by' - 'paid_by' order by x.month desc) from staff_payslips x where x.chair_id = c.id), '[]'::jsonb);
end $$;

/** The worker: request a leave (R17.8). */
create or replace function staff_request_leave(p_shop uuid, p_kind text, p_from date, p_to date, p_note text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid := my_chair_id(p_shop); id_ uuid;
begin
  if cid is null then raise exception 'إنت مش متسجل على كرسي في المحل ده.' using errcode = 'P0001'; end if;
  if p_kind not in ('annual', 'sick', 'unpaid', 'other') then raise exception 'نوع الإجازة مش مظبوط.' using errcode = 'P0001'; end if;
  if p_from is null or p_to is null or p_to < p_from or p_to - p_from > 90 then raise exception 'التواريخ مش مظبوطة.' using errcode = 'P0001'; end if;
  if (select count(*) from staff_leaves where chair_id = cid and status = 'requested') >= 3 then raise exception 'عندك طلبات مستنية رد.' using errcode = 'P0001'; end if;
  insert into staff_leaves (shop_id, chair_id, kind, from_day, to_day, note, requested_by)
  values (p_shop, cid, p_kind, p_from, p_to, left(trim(coalesce(p_note, '')), 200), auth.uid()) returning id into id_;
  perform notify_user((select owner_id from shops where id = p_shop), p_shop, 'info', 'طلب إجازة',
    (select barber_name from chairs where id = cid) || format(': من %s لـ %s', p_from, p_to));
  return id_;
end $$;

/** The worker: request an advance (R17.8). */
create or replace function staff_request_advance(p_shop uuid, p_amount numeric, p_note text default '') returns uuid
language plpgsql security definer set search_path = public as $$
declare cid uuid := my_chair_id(p_shop); id_ uuid;
begin
  if cid is null then raise exception 'إنت مش متسجل على كرسي في المحل ده.' using errcode = 'P0001'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 1000000 then raise exception 'اكتب المبلغ.' using errcode = 'P0001'; end if;
  if exists (select 1 from staff_advance_requests where chair_id = cid and status = 'requested') then raise exception 'عندك طلب سلفة مستني رد.' using errcode = 'P0001'; end if;
  insert into staff_advance_requests (shop_id, chair_id, amount, note) values (p_shop, cid, round(p_amount, 2), left(trim(coalesce(p_note, '')), 200)) returning id into id_;
  perform notify_user((select owner_id from shops where id = p_shop), p_shop, 'info', 'طلب سلفة',
    (select barber_name from chairs where id = cid) || ': ' || round(p_amount, 2) || ' جنيه');
  return id_;
end $$;

/** Owner: approve (paid now, from an account) or refuse (with a reason) an advance request. */
create or replace function staff_advance_decide(p_req uuid, p_ok boolean, p_account uuid default null, p_note text default '') returns void
language plpgsql security definer set search_path = public as $$
declare q staff_advance_requests; mv uuid;
begin
  select * into q from staff_advance_requests where id = p_req for update;
  if q.id is null then raise exception 'الطلب ده مش موجود.' using errcode = 'P0001'; end if;
  perform require_owner(q.shop_id);
  if q.status <> 'requested' then raise exception 'الطلب ده اتردّ عليه.' using errcode = 'P0001'; end if;
  if not p_ok and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'اكتب سبب الرفض.' using errcode = 'P0001'; end if;
  if p_ok then mv := acc_staff_move(q.chair_id, 'advance', q.amount, month_key(now()), p_account, coalesce(nullif(trim(q.note), ''), 'سلفة بطلب')); end if;
  update staff_advance_requests set status = case when p_ok then 'approved' else 'refused' end, decided_by = auth.uid(), decided_at = now(),
    decide_note = left(trim(coalesce(p_note, '')), 200), move_id = mv where id = q.id;
  perform notify_user((select profile_id from chairs where id = q.chair_id), q.shop_id, case when p_ok then 'ok' else 'warn' end,
    case when p_ok then 'السلفة اتوافق عليها' else 'السلفة اترفضت' end, case when p_ok then '' else trim(p_note) end);
end $$;

/** Owner: the advance requests waiting. */
create or replace function staff_advance_requests_list(p_shop uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  perform require_owner(p_shop);
  return coalesce((select jsonb_agg(jsonb_build_object('id', q.id, 'barber', c.barber_name, 'amount', q.amount, 'note', q.note, 'at', q.created_at) order by q.created_at)
    from staff_advance_requests q join chairs c on c.id = q.chair_id where q.shop_id = p_shop and q.status = 'requested'), '[]'::jsonb);
end $$;

/** The worker: everything about their own pay and leave, for a month (their data only). */
create or replace function staff_me_pay(p_shop uuid, p_month text default null) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare cid uuid := my_chair_id(p_shop);
begin
  if cid is null then raise exception 'إنت مش متسجل على كرسي في المحل ده.' using errcode = 'P0001'; end if;
  return jsonb_build_object('statement', acc_staff_statement(cid, coalesce(p_month, month_key(now()))),
    'slips', staff_payslips_list(cid),
    'leaves', coalesce((select jsonb_agg(jsonb_build_object('kind', l.kind, 'from', l.from_day, 'to', l.to_day, 'status', l.status, 'decide_note', l.decide_note) order by l.from_day desc)
      from staff_leaves l where l.chair_id = cid and l.to_day >= current_date - 120), '[]'::jsonb),
    'advances', coalesce((select jsonb_agg(jsonb_build_object('amount', q.amount, 'status', q.status, 'at', q.created_at, 'decide_note', q.decide_note) order by q.created_at desc)
      from staff_advance_requests q where q.chair_id = cid and q.created_at > now() - interval '120 days'), '[]'::jsonb));
end $$;

do $$
declare f text;
begin
  foreach f in array array['my_chair_id(uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('revoke all on function %s from authenticated', f); end if;
  end loop;
  foreach f in array array['acc_payslip_approve(uuid, text)', 'acc_payslip_pay(uuid, uuid)', 'acc_staff_final_settlement(uuid, uuid, text)',
                           'staff_payslips_list(uuid)', 'staff_request_leave(uuid, text, date, date, text)', 'staff_request_advance(uuid, numeric, text)',
                           'staff_advance_decide(uuid, boolean, uuid, text)', 'staff_advance_requests_list(uuid)', 'staff_me_pay(uuid, text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon', f); end if;
    if exists (select 1 from pg_roles where rolname = 'authenticated') then execute format('grant execute on function %s to authenticated', f); end if;
  end loop;
end $$;
