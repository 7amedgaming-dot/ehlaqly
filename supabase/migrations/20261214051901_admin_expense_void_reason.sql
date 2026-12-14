-- Admin OS 4.0 (A4-05): platform expenses keep their history. A void needs a reason and fails loudly when
-- the expense is missing or already voided; a client request id makes a retried add return the same row;
-- an expense row never changes after it is written, except the one-time void. platform_audit_row already logs
-- every change to this table (20261212000221_platform_roles_mfa_audit.sql).

alter table platform_expenses add column if not exists void_reason text
  check (void_reason is null or length(void_reason) between 3 and 160);
alter table platform_expenses add column if not exists request_id uuid;
create unique index if not exists platform_expenses_request on platform_expenses (request_id) where request_id is not null;

create or replace function platform_expenses_guard() returns trigger language plpgsql as $$
begin
  if old.voided_at is not null then raise exception 'المصروف ده ملغي ومبيتعدلش.' using errcode = 'P0001'; end if;
  if (new.day, new.category, new.amount, new.note, new.created_by, new.created_at, new.request_id)
     is distinct from (old.day, old.category, old.amount, old.note, old.created_by, old.created_at, old.request_id)
     or new.voided_at is null or new.voided_by is null or new.void_reason is null then
    raise exception 'المصروف مبيتعدلش. تقدر تلغيه بسبب.' using errcode = 'P0001';
  end if;
  return new;
end $$;
drop trigger if exists platform_expenses_guard on platform_expenses;
create trigger platform_expenses_guard before update on platform_expenses for each row execute function platform_expenses_guard();

drop function if exists admin_expense_add(text, numeric, text, date);
-- live version before this: 20261212000221_platform_roles_mfa_audit.sql (+ p_request)
create or replace function admin_expense_add(p_category text, p_amount numeric, p_note text default '', p_day date default null,
                                             p_request uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare id_ uuid; by_ uuid;
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if p_category not in ('hosting', 'messaging', 'ads', 'domain', 'tools', 'salaries', 'other') then raise exception 'اختار النوع.' using errcode = 'P0001'; end if;
  if p_amount is null or p_amount <= 0 or p_amount > 100000000 or p_amount <> round(p_amount, 2) then
    raise exception 'اكتب المبلغ.' using errcode = 'P0001';
  end if;
  insert into platform_expenses (day, category, amount, note, created_by, request_id)
  values (coalesce(p_day, (now() at time zone 'Africa/Cairo')::date), p_category, p_amount, left(trim(coalesce(p_note, '')), 160), auth.uid(), p_request)
  on conflict (request_id) where request_id is not null do nothing
  returning id into id_;
  if id_ is null then   -- the same request was saved before: hand back that row, never a second expense
    select id, created_by into id_, by_ from platform_expenses where request_id = p_request;
    if by_ is distinct from auth.uid() then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  end if;
  return id_;
end $$;

drop function if exists admin_expense_void(uuid);
-- live version before this: 20261212000221_platform_roles_mfa_audit.sql (+ p_reason, errors instead of a silent no-op)
create or replace function admin_expense_void(p_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r text := trim(coalesce(p_reason, ''));
begin
  if not platform_can('books') then raise exception 'مش مسموح.' using errcode = 'P0001'; end if;
  if length(r) < 3 or length(r) > 160 then raise exception 'اكتب سبب الإلغاء.' using errcode = 'P0001'; end if;
  perform 1 from platform_expenses where id = p_id for update;
  if not found then raise exception 'المصروف مش موجود.' using errcode = 'P0001'; end if;
  update platform_expenses set voided_at = now(), voided_by = auth.uid(), void_reason = r where id = p_id and voided_at is null;
  if not found then raise exception 'المصروف ده ملغي قبل كده.' using errcode = 'P0001'; end if;
end $$;

do $$
declare f text;
begin
  revoke all on function platform_expenses_guard() from public;
  if exists (select 1 from pg_roles where rolname = 'anon') then revoke all on function platform_expenses_guard() from anon, authenticated; end if;
  foreach f in array array['admin_expense_add(text, numeric, text, date, uuid)', 'admin_expense_void(uuid, text)'] loop
    execute format('revoke all on function %s from public', f);
    if exists (select 1 from pg_roles where rolname = 'anon') then
      execute format('revoke all on function %s from anon', f);
      execute format('grant execute on function %s to authenticated', f);
    end if;
  end loop;
end $$;
