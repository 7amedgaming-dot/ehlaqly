#!/usr/bin/env bash
# Restores a dump into a throwaway Postgres and compares it with the dump (L06-05). Used by backup.yml.
# Usage: restore-drill.sh FILE.dump
# The container has no network, so nothing restored can call out. The logs are public: they show object
# names and counts of objects only, never a row, a row count or the text of a database error.
set -euo pipefail
umask 077
dump=$1
image='supabase/postgres:17.12.0.013@sha256:1609fec2bcbc10119c7d67684ac7f8e673c32eab4abdf04e3603bb6cfe844138'
bin=/usr/lib/postgresql/17/bin
box=restore-drill
work=$(mktemp -d)
trap 'docker rm -f -v $box > /dev/null 2>&1 || true; rm -rf "$work"' EXIT

fail() { echo "::error::restore drill: $1"; exit 1; }
sql() { docker exec -i -e PGPASSWORD=drill "$box" psql -h 127.0.0.1 -U "$1" -d postgres -X -q -At -v ON_ERROR_STOP=1 "${@:2}" 2> "$work/sql.err"; }
bad=0
problem() { echo "::error::restore drill: $1"; bad=1; }
# restore STEP USER pg_restore-options…: names the objects that failed; an error text is cut before any quoted value
restore() {
  local step=$1 user=$2; shift 2
  if ! docker exec -i -e PGPASSWORD=drill "$box" pg_restore -h 127.0.0.1 -U "$user" -d postgres "$@" < "$dump" 2> "$work/err"; then
    grep -E 'from TOC entry|error:' "$work/err" | sed -E 's/"[^"]*".*//' | cut -c1-160 | sed -n 1,40p || true
    problem "$step: $(grep -c 'error:' "$work/err" || true) errors"
  else
    echo "ok: $step"
  fi
}

docker pull -q "$image" > /dev/null
docker run -d --name "$box" --network none -e POSTGRES_PASSWORD=drill "$image" > /dev/null
for i in $(seq 60); do
  # the image restarts once while it sets itself up: wait for the final server
  docker logs "$box" 2>&1 | grep -q 'init process complete' && sql supabase_admin -c 'select 1' > /dev/null && break
  [ "$i" -lt 60 ] || fail 'the throwaway database did not start'
  sleep 2
done

# A new Supabase project brings its own auth and storage; here they come from the dump.
sql supabase_admin -c 'drop schema if exists auth cascade; drop schema if exists storage cascade; create schema auth; create schema storage; grant usage on schema auth, storage to postgres, anon, authenticated, service_role;
  create extension if not exists pg_net; create extension if not exists pg_cron; grant all on all tables in schema auth, storage to postgres;' || fail 'preparing the throwaway database failed'
# our own triggers on auth.users call functions of public, so they come after it
"$bin/pg_restore" --list "$dump" > "$work/all.list"
grep -E '^[0-9]+; [0-9]+ [0-9]+ TRIGGER auth ' "$work/all.list" > "$work/auth-triggers.list" || fail 'the dump has no trigger on auth.users'
grep -vxFf "$work/auth-triggers.list" "$work/all.list" > "$work/base.list"
grep -E '^[0-9]+; [0-9]+ [0-9]+ (DEFAULT ACL public .* postgres$|ACL (public|subscription_v2|- SCHEMA (public|subscription_v2)) )' "$work/all.list" > "$work/acl.list"
for l in base auth-triggers acl; do docker exec -i "$box" sh -c "cat > /tmp/$l.list" < "$work/$l.list"; done
restore 'auth and storage' supabase_admin --no-owner --schema=auth --schema=storage -L /tmp/base.list
sql supabase_admin -c 'grant all on all tables in schema auth, storage to postgres' || fail 'preparing the throwaway database failed'

# From here on: the steps of docs/ROLLBACK_PLAN.md, as the same user.
sql postgres -c 'create schema if not exists subscription_v2' || fail 'creating subscription_v2 failed'
restore 'public and subscription_v2' postgres --no-owner --no-privileges --schema=public --schema=subscription_v2
restore 'triggers on auth' postgres --no-owner -L /tmp/auth-triggers.list
sql postgres < "$(dirname "$0")/restore-grants.sql" || fail 'scripts/restore-grants.sql failed'
restore 'grants' postgres --no-owner -L /tmp/acl.list

# 1. every table holds as many rows as the dump
"$bin/pg_restore" --data-only -f - "$dump" | awk '/^COPY .* FROM stdin;$/ && !t { t = $2; n = 0; next } t && $0 == "\\." { print t "|" n; t = ""; next } t { n++ }' | sort > "$work/rows.dump"
sql supabase_admin > "$work/rows.db" <<'Q' || fail 'counting the restored rows failed'
select format('select %L, count(*) from %I.%I', format('%I.%I', n.nspname, c.relname), n.nspname, c.relname)
from pg_class c join pg_namespace n on n.oid = c.relnamespace
where c.relkind = 'r' and n.nspname in ('public', 'auth', 'storage', 'subscription_v2') \gexec
Q
sort -o "$work/rows.db" "$work/rows.db"
tables=$(wc -l < "$work/rows.dump")
[ "$tables" -ge 100 ] || fail "only $tables tables have data in the dump"
comm -23 "$work/rows.dump" "$work/rows.db" | cut -d'|' -f1 > "$work/rows.bad"
if [ -s "$work/rows.bad" ]; then
  head -20 "$work/rows.bad"; problem "$(wc -l < "$work/rows.bad") tables do not match the dump"
else
  echo "ok: rows of all $tables tables"
fi

# 2. tables, functions, rules and grants read back the same as in the dump
# left out: lines about the schemas themselves, and the brackets of checks (Postgres rewrites them)
clean() { grep -vE '^(--|\\(un)?restrict |SET |SELECT pg_catalog|$|CREATE SCHEMA |COMMENT ON SCHEMA |GRANT USAGE ON SCHEMA )' | sed '/ CHECK /s/[()]//g' | sort; }
"$bin/pg_restore" --schema-only --no-owner --schema=public --schema=subscription_v2 -f - "$dump" | clean > "$work/schema.dump"
docker exec -e PGPASSWORD=drill "$box" pg_dump -h 127.0.0.1 -U supabase_admin -d postgres --schema-only --no-owner --schema=public --schema=subscription_v2 2> /dev/null | clean > "$work/schema.db"
diff "$work/schema.dump" "$work/schema.db" | grep '^[<>]' | grep -vE '^> REVOKE ALL ON FUNCTION .* FROM PUBLIC;$' > "$work/schema.diff" || true   # that one is only stricter
if [ -s "$work/schema.diff" ]; then
  cut -c1-160 "$work/schema.diff" | sed -n 1,30p
  problem "$(wc -l < "$work/schema.diff") lines of the schema differ from the dump"
else
  echo "ok: schema and grants ($(wc -l < "$work/schema.dump") lines, $(grep -c '^GRANT' "$work/schema.dump") grants)"
fi

# 3. a function made after the restore is closed to visitors, and a visitor can search
[ "$(sql postgres -c "create function public.drill_new() returns int language sql as 'select 1'; select has_function_privilege('anon', 'public.drill_new()', 'execute')")" = f ] \
  && echo 'ok: new functions are closed to visitors' || problem 'a new function is open to visitors'
[ "$(sql postgres -c "set role anon; select shops_search() ? 'total'")" = t ] && echo 'ok: a visitor can search' || problem 'a visitor cannot search the restored database'
exit $bad
