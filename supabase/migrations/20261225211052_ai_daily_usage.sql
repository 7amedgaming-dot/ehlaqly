-- R24.4: the admin sees how much «حمادة» is used and when he fails. A daily count only (Cairo day, whose assistant, how it
-- ended, the engine and its tokens): no question, answer, account or shop. Counting starts with this migration.
create table ai_daily (
  day date not null,
  role text not null check (role in ('admin', 'barber', 'customer')),
  result text not null check (result in ('saved', 'model', 'backup', 'failed', 'limit')),
  engine text not null default '' check (char_length(engine) <= 120),
  asked integer not null default 0,
  tokens bigint not null default 0,
  primary key (day, role, result, engine)
);
alter table ai_daily enable row level security;
revoke all on ai_daily from public, anon, authenticated;

-- The server counts one question. saved: a ready answer. model: the engine answered. backup: no engine answered, a fixed
-- text from the real numbers did. failed: nobody answered. limit: the person used up the day's questions.
create function ai_count(p_role text, p_result text, p_engine text default '', p_tokens integer default 0) returns void
language sql security definer set search_path = public as $$
  insert into ai_daily as a (day, role, result, engine, asked, tokens)
  values ((now() at time zone 'Africa/Cairo')::date, p_role, p_result, left(coalesce(p_engine, ''), 120), 1, greatest(coalesce(p_tokens, 0), 0))
  on conflict (day, role, result, engine) do update set asked = a.asked + 1, tokens = a.tokens + excluded.tokens;
$$;
revoke all on function ai_count(text, text, text, integer) from public, anon, authenticated;
grant execute on function ai_count(text, text, text, integer) to service_role;

create function admin_ai_usage(p_from date, p_to date) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not platform_can('stats') then raise exception 'مش مسموح.' using errcode = 'P0001', hint = 'not_allowed'; end if;
  if p_from is null or p_to is null or p_from > p_to then raise exception 'الفترة غير صالحة.' using errcode = '22023'; end if;
  return jsonb_build_object(
    'since', (select min(day) from ai_daily),
    'rows', coalesce((select jsonb_agg(to_jsonb(x) order by x.role, x.result, x.engine) from (
      select role, result, engine, sum(asked)::int as asked, sum(tokens)::bigint as tokens
      from ai_daily where day between p_from and p_to group by role, result, engine) x), '[]'::jsonb));
end $$;
revoke all on function admin_ai_usage(date, date) from public, anon;
grant execute on function admin_ai_usage(date, date) to authenticated;
