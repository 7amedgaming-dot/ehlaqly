-- Pin search_path on internal immutable helpers after the staging advisor identified mutable paths.
-- These helpers remain inaccessible to browser roles; only the owner-executed setter calls them.
create or replace function public.home_module_keys() returns text[] language sql immutable set search_path = public as $$
  select array['summary', 'next', 'quick', 'numbers', 'attention', 'chairs', 'unbilled', 'timeline', 'favorites', 'sections']
$$;

create or replace function public.home_module_hide_keys() returns text[] language sql immutable set search_path = public as $$
  select array['summary', 'next', 'quick', 'numbers', 'attention', 'chairs', 'unbilled', 'timeline', 'favorites']
$$;

revoke all on function public.home_module_keys() from public, anon, authenticated;
revoke all on function public.home_module_hide_keys() from public, anon, authenticated;
