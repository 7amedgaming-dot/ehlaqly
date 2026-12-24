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
    grep -E 'from TOC entry|error:' "$work/err" | sed -E 's/"[^"]*".*//' | cut -c1-160 | head -40 || true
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
restore 'auth and storage' supabase_admin --no-owner --schema=auth --schema=storage
sql supabase_admin -c 'grant all on all tables in schema auth, storage to postgres' || fail 'preparing the throwaway database failed'

# From here on: the steps of docs/ROLLBACK_PLAN.md, as the same user.
sql postgres -c 'create schema if not exists subscription_v2' || fail 'creating subscription_v2 failed'
restore 'public and subscription_v2' postgres --no-owner --no-privileges --schema=public --schema=subscription_v2
sql postgres -c "do \$\$ declare s text; k text; begin
  foreach s in array array['public', 'subscription_v2'] loop foreach k in array array['tables', 'sequences', 'functions'] loop
    execute format('revoke all on all %s in schema %I from anon, authenticated, service_role, public', k, s); end loop; end loop; end \$\$" || fail 'revoking the default grants failed'
"$bin/pg_restore" --list "$dump" | grep -E '^[0-9]+; [0-9]+ [0-9]+ ACL (public|subscription_v2|- SCHEMA (public|subscription_v2)) ' > "$work/acl.list"
docker cp "$work/acl.list" "$box:/tmp/acl.list" > /dev/null
docker exec -u root "$box" chmod 644 /tmp/acl.list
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
clean() { grep -vE '^(--|\\(un)?restrict |SET |SELECT pg_catalog|$)' | sort; }
"$bin/pg_restore" --schema-only --no-owner --schema=public --schema=subscription_v2 -f - "$dump" | clean > "$work/schema.dump"
docker exec -e PGPASSWORD=drill "$box" pg_dump -h 127.0.0.1 -U supabase_admin -d postgres --schema-only --no-owner --schema=public --schema=subscription_v2 2> /dev/null | clean > "$work/schema.db"
diff "$work/schema.dump" "$work/schema.db" > "$work/schema.diff" || true
if grep -q '^[<>]' "$work/schema.diff"; then
  grep '^[<>]' "$work/schema.diff" | head -30 | cut -c1-160
  problem "$(grep -c '^[<>]' "$work/schema.diff") lines of the schema differ from the dump"
else
  echo "ok: schema and grants ($(wc -l < "$work/schema.dump") lines, $(grep -c '^GRANT' "$work/schema.dump") grants)"
fi

# 3. a visitor can search
[ "$(sql postgres -c "set role anon; select shops_search() ? 'total'")" = t ] && echo 'ok: a visitor can search' || problem 'a visitor cannot search the restored database'
exit $bad
