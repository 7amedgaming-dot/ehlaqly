-- Admin OS 4.0 A4-04b: احلقلي's own double-entry ledger (docs/ADMIN_LEDGER_DESIGN.md).
-- Company money only: shop receipts, POS and shop accounts never enter it.
-- Amounts in piasters (bigint). Lines of one entry sum to 0 (debit +, credit -), checked at commit.
-- Entries and lines never change or disappear; a correction is a reversal entry with a reason.
-- No foreign key to invoices or shops: source_id is a text snapshot, so purging a shop keeps the history.
-- This part only adds the tables, the internal posting function and a read RPC. Nothing posts yet
-- (A4-04c hooks settle_invoice, refunds and expenses), and the only treasury is «unassigned» until the
-- owner names the real accounts and their opening balances.

create table if not exists platform_treasuries (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z0-9_]{2,40}$'),
  name text not null check (length(name) between 2 and 60),
  kind text not null check (kind in ('cash', 'vodafone_cash', 'instapay', 'bank', 'paymob_clearing', 'unassigned', 'other')),
  currency text not null default 'EGP' check (currency = 'EGP'),
  active boolean not null default true,
  created_by uuid references profiles (id) on delete set null,
  created_at timestamptz not null default now()
);
insert into platform_treasuries (key, name, kind) values ('unassigned', 'غير محددة', 'unassigned') on conflict (key) do nothing;

create table if not exists platform_journal (
  id uuid primary key default gen_random_uuid(),
  ref bigint generated always as identity unique,
  day date not null,
  kind text not null check (kind in ('revenue', 'refund', 'expense', 'transfer', 'fee', 'adjustment', 'opening', 'reversal')),
  source_type text check (source_type is null or source_type ~ '^[a-z_]{2,30}$'),
  source_id text check (source_id is null or length(source_id) between 1 and 80),
  request_id uuid unique,
  reverses uuid unique references platform_journal (id),
  memo text not null default '' check (length(memo) <= 200),
  reason text check (reason is null or length(reason) between 3 and 200),
  created_by uuid,   -- no FK: a profile delete must never rewrite (or be blocked by) a write-once entry
  created_at timestamptz not null default now(),
  check ((source_type is null) = (source_id is null)),
  check (kind not in ('adjustment', 'reversal') or reason is not null),
  check ((kind = 'reversal') = (reverses is not null))
);
create unique index if not exists platform_journal_source on platform_journal (source_type, source_id) where source_type is not null;
create index if not exists platform_journal_day on platform_journal (day desc, ref desc);

create table if not exists platform_journal_lines (
  id bigint generated always as identity primary key,
  journal_id uuid not null references platform_journal (id),
  account text not null check (account ~ '^(treasury|revenue:(subscriptions|branches|other:[a-z_]{2,30})|contra_revenue:refunds|expense:[a-z_]{2,30}|fee|equity:(opening|partner)|liability:client_funds|suspense)$'),
  treasury_id uuid references platform_treasuries (id),
  amount bigint not null check (amount <> 0 and abs(amount) <= 10000000000),
  check ((account = 'treasury') = (treasury_id is not null))
);
create index if not exists platform_journal_lines_journal on platform_journal_lines (journal_id);
create index if not exists platform_journal_lines_treasury on platform_journal_lines (treasury_id) where treasury_id is not null;

alter table platform_treasuries enable row level security;
alter table platform_journal enable row level security;
alter table platform_journal_lines enable row level security;
revoke all on table platform_treasuries, platform_journal, platform_journal_lines from public, anon, authenticated;

-- write-once: entries and lines never change; treasuries may be renamed or closed, never deleted
create or replace function platform_ledger_immutable() returns trigger language plpgsql as $$
begin
  raise exception 'القيد المالي مبيتعدلش ولا بيتمسح. اعمل قيد عكسي.' using errcode = 'P0001';
end $$;
drop trigger if exists platform_journal_immutable on platform_journal;
create trigger platform_journal_immutable before update or delete on platform_journal
  for each row execute function platform_ledger_immutable();
drop trigger if exists platform_journal_lines_immutable on platform_journal_lines;
create trigger platform_journal_lines_immutable before update or delete on platform_journal_lines
  for each row execute function platform_ledger_immutable();
drop trigger if exists platform_treasuries_no_delete on platform_treasuries;
create trigger platform_treasuries_no_delete before delete on platform_treasuries
  for each row execute function platform_ledger_immutable();
create or replace function platform_ledger_no_truncate() returns trigger language plpgsql as $$
begin
  raise exception 'الدفتر المالي مبيتمسحش.' using errcode = 'P0001';
end $$;
drop trigger if exists platform_journal_no_truncate on platform_journal;
create trigger platform_journal_no_truncate before truncate on platform_journal
  for each statement execute function platform_ledger_no_truncate();
drop trigger if exists platform_journal_lines_no_truncate on platform_journal_lines;
create trigger platform_journal_lines_no_truncate before truncate on platform_journal_lines
  for each statement execute function platform_ledger_no_truncate();

-- at commit: every entry has at least two lines and they sum to zero
create or replace function platform_journal_balanced() returns trigger language plpgsql as $$
declare j uuid; n int; total numeric;
begin
  if tg_table_name = 'platform_journal' then j := new.id; else j := new.journal_id; end if;
  select count(*), coalesce(sum(amount), 0) into n, total from platform_journal_lines where journal_id = j;
  if n < 2 or total <> 0 then
    raise exception 'القيد مش متوازن.' using errcode = 'P0001', hint = 'ledger_unbalanced';
  end if;
  return null;
end $$;
drop trigger if exists platform_journal_balanced on platform_journal;
create constraint trigger platform_journal_balanced after insert on platform_journal
  deferrable initially deferred for each row execute function platform_journal_balanced();
drop trigger if exists platform_journal_lines_balanced on platform_journal_lines;
create constraint trigger platform_journal_lines_balanced after insert on platform_journal_lines
  deferrable initially deferred for each row execute function platform_journal_balanced();

do $$
declare t text;
begin
  foreach t in array array['platform_treasuries', 'platform_journal', 'platform_journal_lines'] loop
    execute format('drop trigger if exists platform_audit on %I', t);
    execute format('create trigger platform_audit after insert or update or delete on %I for each row execute function platform_audit_row(%L, %L)',
                   t, 'always', 'id');
  end loop;
end $$;

/**
 * Internal: posts one balanced entry. p_lines = [{account, treasury (key, for account 'treasury'), amount (piasters)}].
 * The same source, or the same request id, returns the entry already posted instead of a second one.
 * Called only by other SECURITY DEFINER functions (never granted to browser roles); they check the permission.
 */
create or replace function platform_ledger_post(p_day date, p_kind text, p_lines jsonb, p_source_type text default null,
  p_source_id text default null, p_request uuid default null, p_memo text default '', p_reason text default null,
  p_reverses uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare id_ uuid; l jsonb; tid uuid; acc text;
begin
  if p_day is null then raise exception 'اختار تاريخ القيد.' using errcode = 'P0001'; end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) < 2 then
    raise exception 'القيد مش متوازن.' using errcode = 'P0001', hint = 'ledger_unbalanced';
  end if;
  if p_source_type is not null then
    select id into id_ from platform_journal where source_type = p_source_type and source_id = p_source_id;
    if id_ is not null then return id_; end if;
  end if;
  if p_request is not null then
    select id into id_ from platform_journal where request_id = p_request;
    if id_ is not null then return id_; end if;
  end if;
  insert into platform_journal (day, kind, source_type, source_id, request_id, reverses, memo, reason, created_by)
  values (p_day, p_kind, p_source_type, p_source_id, p_request, p_reverses, left(trim(coalesce(p_memo, '')), 200),
          nullif(left(trim(coalesce(p_reason, '')), 200), ''), auth.uid())
  on conflict do nothing
  returning id into id_;
  if id_ is null then   -- a concurrent call posted the same source or request first
    select id into id_ from platform_journal
    where (p_source_type is not null and source_type = p_source_type and source_id = p_source_id)
       or (p_request is not null and request_id = p_request);
    if id_ is null then raise exception 'القيد ده اتسجل قبل كده.' using errcode = 'P0001'; end if;
    return id_;
  end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    acc := l ->> 'account';
    tid := null;
    if acc = 'treasury' then
      select id into tid from platform_treasuries where key = l ->> 'treasury';
      if tid is null then raise exception 'الخزنة مش موجودة.' using errcode = 'P0001'; end if;
    end if;
    insert into platform_journal_lines (journal_id, account, treasury_id, amount) values (id_, acc, tid, (l ->> 'amount')::bigint);
  end loop;
  return id_;
end $$;

/** احلقلي's ledger for a period (Cairo days): entries with their lines, and the balance of every treasury up to p_to. */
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

do $$
declare f text;
begin
  foreach f in array array['platform_ledger_immutable()', 'platform_ledger_no_truncate()', 'platform_journal_balanced()',
    'platform_ledger_post(date, text, jsonb, text, text, uuid, text, text, uuid)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then execute format('revoke all on function %s from anon, authenticated', f); end if;
  end loop;
  revoke all on function admin_ledger(date, date, text) from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then
    revoke all on function admin_ledger(date, date, text) from anon;
    grant execute on function admin_ledger(date, date, text) to authenticated;
  end if;
end $$;
