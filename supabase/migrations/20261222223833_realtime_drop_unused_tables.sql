-- L04-14: Supabase Realtime decodes every change of every table in the supabase_realtime publication. The app listens
-- only to tickets, notifications and booking_chat_events (src/lib/live.ts); shops and chairs were published by the
-- first migration and never read. shops is the most-updated of the published tables (hours tick, ticket counts), and
-- the realtime poller was 32.5% of all database time on production (pg_stat_statements, 2026-12-22). Nothing else
-- changes: RLS, grants and the three live tables stay as they are.
do $$
declare t text;
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    foreach t in array array['shops', 'chairs'] loop
      if exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
        execute format('alter publication supabase_realtime drop table public.%I', t);
      end if;
    end loop;
  end if;
end $$;
