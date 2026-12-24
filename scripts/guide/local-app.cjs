#!/usr/bin/env node
/**
 * A local stand-in for Supabase, used only to photograph the app for the user guide and the store listing.
 * The real migrations run on an in-memory Postgres (PGlite) and the app talks to it through a small copy of the
 * REST calls it makes, so every screen shows what the real rules produce, with demo data and no real person's data.
 *
 *   node scripts/guide/local-app.cjs   → http://127.0.0.1:3198 (nothing is saved; it ends with the process)
 *
 * Tokens are not verified: it listens on this machine only. Never point a deployed app at it.
 */
const fs = require('node:fs');
const path = require('node:path');
const { createServer } = require('node:http');
const { PGlite } = require('@electric-sql/pglite');
const seed = require('./demo-data.cjs');

const PORT = 3198;
const DIR = path.join(__dirname, '../../supabase/migrations');
const db = new PGlite();
const quote = (name) => `"${name.replace(/"/g, '""')}"`;

const roleOf = (req) => (req.headers.authorization === 'Bearer service' ? 'service_role' : undefined);
const uidOf = (req) => {
  try { return JSON.parse(Buffer.from((req.headers.authorization ?? '').split('.')[1], 'base64url').toString()).sub ?? ''; } catch { return ''; }
};

/** One request = one transaction, as the role the caller has (so a missing grant or an RLS rule shows here too). */
const asUser = (uid, run, role = uid ? 'authenticated' : 'anon') => db.transaction(async (tx) => {
  await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [uid]);
  await tx.exec(`set local role ${role}`);
  return run(tx);
});

const overloads = new Map();
async function rpc(uid, name, args = {}, role) {
  if (!overloads.has(name)) {
    overloads.set(name, (await db.query(
      `select p.proretset as many, t.typtype = 'c' as record, coalesce(p.proargnames[1:p.pronargs], '{}') as names, p.pronargs - p.pronargdefaults as required,
         (select coalesce(array_agg(format_type(x, null) order by i), '{}') from unnest(p.proargtypes::oid[]) with ordinality u(x, i)) as types
       from pg_proc p join pg_type t on t.oid = p.prorettype where p.proname = $1 and p.pronamespace = 'public'::regnamespace`, [name])).rows);
  }
  const given = Object.keys(args).filter((k) => args[k] !== undefined);
  const fn = overloads.get(name).find((o) => given.every((k) => o.names.includes(k)) && o.names.slice(0, o.required).every((k) => given.includes(k)));
  if (!fn) throw Object.assign(new Error(`no function ${name}(${given})`), { code: 'PGRST202' });
  const values = [];
  const list = given.map((k) => {
    const type = fn.types[fn.names.indexOf(k)], v = args[k];
    const json = type === 'json' || type === 'jsonb', array = type.endsWith('[]') && v !== null;
    values.push(v === null ? null : json || array ? JSON.stringify(v) : String(v));
    const p = `$${values.length}::text`;
    return `${quote(k)} => ${array ? `(select coalesce(array_agg(x), '{}') from jsonb_array_elements_text(${p}::jsonb) x)::${type}` : `${p}::${type}`}`;
  }).join(', ');
  const sql = fn.many ? `select coalesce(jsonb_agg(to_jsonb(r)), '[]') as r from ${quote(name)}(${list}) r` : `select to_jsonb(${quote(name)}(${list})) as r`;
  return asUser(uid, async (tx) => (await tx.query(sql, values)).rows[0].r, role);
}

/** GET /rest/v1/<table>: the few filters the app uses (eq, is, in, order, limit). */
async function read(uid, table, params) {
  const values = [];
  const where = [];
  for (const [k, v] of params) {
    if (['select', 'order', 'limit', 'offset'].includes(k)) continue;
    const [op, ...rest] = v.split('.');
    const x = rest.join('.');
    if (op === 'is') where.push(`${quote(k)} is ${x === 'null' ? 'null' : x === 'true'}`);
    else if (op === 'in') { values.push(x.slice(1, -1).split(',')); where.push(`${quote(k)}::text = any($${values.length}::text[])`); }
    else { values.push(x); where.push(`${quote(k)}::text = $${values.length}`); }
  }
  const cols = (params.get('select') ?? '*').split(',').map((c) => (c.trim() === '*' ? '*' : quote(c.trim()))).join(',');
  const order = params.get('order')?.split(',').map((o) => { const [c, dir] = o.split('.'); return `${quote(c)} ${dir === 'desc' ? 'desc' : 'asc'}`; }).join(',');
  const limit = Number(params.get('limit')) || 1000;
  return asUser(uid, async (tx) => (await tx.query(
    `select coalesce(jsonb_agg(to_jsonb(r)), '[]') as r from (select ${cols} from ${quote(table)}${where.length ? ` where ${where.join(' and ')}` : ''}${order ? ` order by ${order}` : ''} limit ${limit}) r`, values)).rows[0].r);
}

async function start() {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
    create schema auth;
    grant usage on schema auth to anon, authenticated, service_role;
    create table auth.users (id uuid primary key, is_anonymous boolean not null default false);
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create table auth.identities (user_id uuid, provider text);
    create function auth.demo_google() returns trigger language plpgsql as $$ begin insert into auth.identities values (new.id, 'google'); return new; end $$;
    create trigger demo_google after insert on auth.users for each row execute function auth.demo_google();
  `);
  // cron_and_lock needs pg_cron, which PGlite does not have.
  for (const f of fs.readdirSync(DIR).filter((x) => x.endsWith('.sql') && !x.includes('cron_and_lock')).sort()) await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));
  // The admin's numbers leave out 0159999xxxx accounts; here every account is one.
  await db.exec('create or replace function is_test_profile(p_user uuid) returns boolean language sql as $$ select false $$');
  const demo = await seed({ db, rpc });

  createServer((req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', async () => {
      const url = new URL(req.url, 'http://x');
      const send = (code, data) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(data ?? null)); };
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Headers', req.headers['access-control-request-headers'] ?? '*');
      res.setHeader('Access-Control-Allow-Methods', '*');
      if (req.method === 'OPTIONS') return send(200, {});
      const uid = uidOf(req);
      const name = url.pathname.split('/').at(-1);
      try {
        if (url.pathname === '/health') return send(200, demo);
        if (url.pathname === '/auth/v1/user') return send(200, { id: uid, aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, identities: [] });
        if (url.pathname === '/auth/v1/settings') return send(200, { external: { google: true } });
        if (url.pathname.startsWith('/rest/v1/rpc/')) return send(200, await rpc(uid, name, body ? JSON.parse(body) : {}, roleOf(req)));
        if (url.pathname.startsWith('/rest/v1/') && req.method === 'GET') {
          const rows = await read(uid, name, url.searchParams);
          return send(200, (req.headers.accept ?? '').includes('pgrst.object') ? rows[0] : rows);
        }
        return send(404, { message: 'not in the local stand-in' });
      } catch (e) {
        console.error(`${req.method} ${url.pathname}: ${e.message}`);
        return send(e.code === 'PGRST202' ? 404 : 400, { message: e.message, code: e.code, hint: e.hint });
      }
    });
  }).listen(PORT, '127.0.0.1', () => console.log(`ready on ${PORT}`));
}
start().catch((e) => { console.error(e); process.exit(1); });
