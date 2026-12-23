/**
 * Subscriptions, ticket limits and paying the shop, on a real Postgres (PGlite) with the real
 * migrations. auth.uid() is stubbed the same way as in db.test.ts.
 */
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';
import { schemaFunctions } from './test/schema-functions';
import { MAX_PEOPLE, SERVICES } from './catalog';
import { deskAllows, type DeskSection } from './desk-access';
import { CUSTOM_PERMS, TEAM_ROLES } from './shop-roles';

const DIR = path.resolve(__dirname, '../../supabase/migrations');
// The cron/lock file needs Supabase's pg_cron and the migrations log, which PGlite does not have.
// The V2 launch opens new-shop enrollment; the suite starts before it and runs it inside a rolled-back test.
const LAUNCH = '20261216055527_subscription_v2_launch_new_shops.sql';
// Moving every existing shop to V2 (with the tiered discounts) comes after the launch: also run only inside a rolled-back test.
const MOVE = '20261217211307_subscription_v2_tier_discounts_move_existing_shops.sql';
const FILES = fs.readdirSync(DIR).filter((f) => f.endsWith('.sql') && !f.includes('cron_and_lock') && f !== LAUNCH && f !== MOVE).sort();

const OWNER = '00000000-0000-0000-0000-00000000000a';
const WORKER = '00000000-0000-0000-0000-00000000000b';
const C1 = '00000000-0000-0000-0000-0000000000c1';
const C2 = '00000000-0000-0000-0000-0000000000c2';
const C3 = '00000000-0000-0000-0000-0000000000c3';
const ADMIN = '00000000-0000-0000-0000-0000000000ad';
// Use Cairo's business date: CI can run after Cairo midnight while PostgreSQL current_date is still UTC yesterday.
const CAIRO_TODAY = "(now() at time zone 'Africa/Cairo')::date";

let db: PGlite;
let shop = '';
let chair0 = '';

const as = (uid: string | null) => db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
async function one<T = Record<string, unknown>>(sql: string, params: unknown[] = []) { return (await db.query<T>(sql, params)).rows[0]; }
async function fails(sql: string, params: unknown[] = []) {
  try { await db.query(sql, params); } catch (e) { return (e as Error).message; }
  return null;
}
const used = async () => (await one<{ n: number }>(`select coalesce((select tickets from shop_usage where shop_id = $1 and month = month_key(now())), 0) as n`, [shop]))!.n;
const setUsed = (n: number) => db.query(
  `insert into shop_usage (shop_id, month, tickets) values ($1, month_key(now()), $2) on conflict (shop_id, month) do update set tickets = $2`, [shop, n]);
const clearQueue = async () => {
  await db.query(`update tickets set status = 'cancelled' where shop_id = $1 and status in ('requested','queued','called','serving','done')`, [shop]);
  await db.query(`update chairs set status = 'free', ticket_id = null, ends_at = null, grace_until = null where shop_id = $1`, [shop]);
};

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role;
    -- Supabase's default privileges: every new table, function and sequence in public is granted to the API
    -- roles. Migrations must take away what the browser must not have, so the tests start from the same place.
    alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
    alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
    alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
    create schema auth;
    create table auth.users (id uuid primary key, is_anonymous boolean not null default false);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    -- Supabase's ways in per user. Test users get a linked Google by default (barbers need a Gmail);
    -- tests that need an account without one delete it.
    create table auth.identities (user_id uuid, provider text);
    create function auth.test_google() returns trigger language plpgsql as
      $$ begin insert into auth.identities values (new.id, 'google'); return new; end $$;
    create trigger test_google after insert on auth.users for each row execute function auth.test_google();
  `);
  for (const f of FILES) await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));
  // Real barbers link a phone before opening a shop (has_linked_phone). A test owner without one gets one when the shop
  // is made ("a_" fires before shops_no_anonymous); the phone tests turn this off with test_no_default_phone.
  await db.exec(`
    create function public.test_default_phone() returns trigger language plpgsql as $$
    begin
      if coalesce(current_setting('test.no_default_phone', true), '') = '' then
        update public.profiles set phone = '+2019' || lpad((abs(hashtext(id::text)) % 100000000)::text, 8, '0')
         where id = coalesce(auth.uid(), new.owner_id) and coalesce(phone, '') = '';
      end if;
      return new;
    end $$;
    create trigger a_test_default_phone before insert on public.shops for each row execute function public.test_default_phone();
  `);
  for (const id of [OWNER, WORKER, C1, C2, C3, ADMIN]) await db.query('insert into auth.users values ($1)', [id]);
  await as(ADMIN); await one(`select ensure_profile('الإدارة', '01000000000')`);
  await db.query(`update profiles set role = 'admin' where id = $1`, [ADMIN]);
  for (const [id, name, phone] of [[C1, 'عمر', '01011111111'], [C2, 'كريم', '01022222222'], [C3, 'مينا', '01033333333']]) {
    await as(id); await one(`select ensure_profile($1, $2)`, [name, phone]);
  }
  await as(OWNER);
  shop = (await one<{ id: string }>(
    `select register_owner('سيد', '01055555555', 'صالون التجربة', 'المعادي', 29.96, 31.25, '10 ص – 12', array['سيد','كريم'], '{"hair":80,"beard":40,"kids":60}'::jsonb) as id`,
  ))!.id;
  chair0 = (await one<{ id: string }>(`select id from chairs where shop_id = $1 order by position limit 1`, [shop]))!.id;
  await db.query(`select shop_choose_tier($1, 'pro')`, [shop]);   // «محل بسيستم»: chairs and queue move by themselves
  await as(ADMIN); await db.query(`select admin_set_verified($1, true)`, [shop]);
}, 30_000); // Apply the full migration history before timing individual tests.


describe('Subscription V2 private draft catalog (R19/R20)', () => {
  it('keeps the legacy public catalog intact and stores exact historic plan snapshots', async () => {
    const row = await one<{ mismatch: number; legacy_count: number; plan_count: number }>(`
      select
        (select count(*)::int from plans p left join subscription_v2.plan_versions v
          on v.plan_key=p.key and v.revision=1
          where v.snapshot is distinct from to_jsonb(p) or v.state is distinct from 'legacy_snapshot') as mismatch,
        (select count(*)::int from subscription_v2.plan_versions where revision=1) as legacy_count,
        (select count(*)::int from plans) as plan_count
    `);
    expect(row?.mismatch).toBe(0);
    expect(row?.legacy_count).toBe(row?.plan_count);
    const publicPlans = await one<{ keys: string[] }>(`select array_agg(p->>'key' order by p->>'key') as keys from jsonb_array_elements(plans_public()) p`);
    expect(publicPlans?.keys).toEqual(['chain', 'pro', 'start', 'system']);
    expect(await fails(`select plan_quote('startup', 'month')`)).not.toBeNull();
    expect(await fails(`select plan_quote('plus', 'month')`)).not.toBeNull();
  });

  it('seeds exactly six non-orderable proposals with correct prices, quotas and branch count', async () => {
    const result = await db.query<{ plan_key: string; monthly_egp: number; tickets: number | null; staff: number; included_shops: number; extra_branch_egp: number | null; active: boolean; hidden: boolean; annual_months: number; quota_basis: string; state: string }>(`
      select plan_key, (snapshot->>'usd')::int * 50 as monthly_egp,
        (snapshot->>'monthly_tickets')::int as tickets, (snapshot->>'max_staff')::int as staff,
        included_shops, (snapshot->>'branch_usd')::int * 50 as extra_branch_egp,
        (snapshot->>'active')::boolean as active, (snapshot->>'signup_hidden')::boolean as hidden,
        annual_months, quota_basis, state
      from subscription_v2.plan_versions where revision=2 order by plan_key
    `);
    expect(result.rows.map(({plan_key, monthly_egp, tickets, staff, included_shops, extra_branch_egp}) =>
      [plan_key, monthly_egp, tickets, staff, included_shops, extra_branch_egp])).toEqual([
      ['chain', 5000, 1000, 50, 3, 1500],
      ['plus', 1000, 300, 10, 1, null],
      ['pro', 2000, 1000, 15, 1, null],
      ['start', 500, 100, 5, 1, null],
      ['startup', 300, 30, 2, 1, null],
      ['system', 150, null, 5, 1, null],
    ]);
    for (const row of result.rows) expect(row).toMatchObject({
      active: false, hidden: true, annual_months: 10, quota_basis: 'pending_approval', state: 'draft',
    });
    const system = await one<{ listed: boolean; requests: boolean }>(`
      select (snapshot->>'public_listing')::boolean as listed,
        (snapshot->'features') ? 'requests' as requests
      from subscription_v2.plan_versions where plan_key='system' and revision=2
    `);
    expect(system).toEqual({ listed: false, requests: false });
    // Owner 2026-12-14: System Only draft revision 3 = 20 staff, 20 chairs; the rest of revision 2 kept.
    const system3 = await one<{ staff: number; chairs: number; same: boolean; state: string; live_staff: number }>(`
      select (v3.snapshot->>'max_staff')::int as staff, (v3.snapshot->>'max_chairs')::int as chairs,
        v3.snapshot - 'max_staff' - 'max_chairs' = v2.snapshot - 'max_staff' - 'max_chairs' as same, v3.state,
        (select max_staff from public.plans where key='system') as live_staff
      from subscription_v2.plan_versions v3
      join subscription_v2.plan_versions v2 on v2.plan_key='system' and v2.revision=2
      where v3.plan_key='system' and v3.revision=3
    `);
    expect(system3).toEqual({ staff: 20, chairs: 20, same: true, state: 'draft', live_staff: 5 });
  });

  it('denies direct API-role access and rejects in-place revision edits', async () => {
    for (const role of ['anon', 'authenticated', 'service_role']) {
      const acl = await one<{ schema_usage: boolean; can_read: boolean; can_write: boolean; can_execute: boolean }>(`
        select has_schema_privilege($1, 'subscription_v2', 'USAGE') as schema_usage,
          has_table_privilege($1, 'subscription_v2.plan_versions', 'SELECT') as can_read,
          has_table_privilege($1, 'subscription_v2.plan_versions', 'INSERT,UPDATE,DELETE') as can_write,
          has_function_privilege($1, 'subscription_v2.reject_version_edit()', 'EXECUTE') as can_execute
      `, [role]);
      expect(acl).toEqual({ schema_usage: false, can_read: false, can_write: false, can_execute: false });
    }
    const rls = await one<{ enabled: boolean }>(`select relrowsecurity as enabled from pg_class where oid='subscription_v2.plan_versions'::regclass`);
    expect(rls?.enabled).toBe(true);
    expect(await fails(`update subscription_v2.plan_versions set included_shops=2 where plan_key='chain' and revision=2`)).toContain('immutable');
    expect(await fails(`delete from subscription_v2.plan_versions where plan_key='chain' and revision=2`)).toContain('immutable');
    expect(await fails(`insert into subscription_v2.plan_versions
      (plan_key, revision, source_key, state, snapshot, included_shops, annual_months, quota_basis)
      select plan_key, 3, source_key, 'draft', snapshot || '{"active":true}'::jsonb, included_shops, annual_months, quota_basis
      from subscription_v2.plan_versions where plan_key='chain' and revision=2`)).not.toBeNull();
  });
});


describe('Subscription V2 legacy entitlement candidates (R19/R20)', () => {
  it('captures effective shop overrides and original pending quotes without activating V2', async () => {
    await db.query('begin');
    try {
      await db.query(`insert into shop_plan_overrides(shop_id, monthly_tickets, reason, set_by)
        values ($1, 777, 'test', $2) on conflict(shop_id) do update set monthly_tickets=777`, [shop, ADMIN]);
      const inv = (await one<{ id: string }>(`insert into invoices
        (shop_id,plan,cycle,usd,egp_per_usd,rate_date,egp,status)
        values($1,'pro','month',10,50,now(),500,'pending') returning id`,[shop]))!.id;
      const result = await one<{ report: { new_pending_quotes: number; changed_pending_quotes: number; v2_enabled: boolean } }>(
        `select subscription_v2.capture_legacy_candidates() as report`);
      expect(result?.report).toMatchObject({ new_pending_quotes: 1, changed_pending_quotes: 0, v2_enabled: false });
      const snap = await one<{ tickets: number; plan_key: string }>(`
        select (effective_terms->'plan'->>'monthly_tickets')::int as tickets, plan_key
        from subscription_v2.legacy_subscription_candidates where shop_id=$1`,[shop]);
      expect(snap).toEqual({ tickets: 777, plan_key: 'pro' });
      expect(await one(`select (quoted_terms->>'egp')::int as egp, quoted_terms ? 'payer' as payer
        from subscription_v2.legacy_pending_invoice_terms where invoice_id=$1`,[inv])).toEqual({egp:500,payer:false});
      await db.query(`set local timezone='Africa/Cairo'`);
      expect((await one<{ report: { new_pending_quotes: number; changed_pending_quotes: number } }>(
        `select subscription_v2.capture_legacy_candidates() as report`))?.report)
        .toMatchObject({new_pending_quotes:0,changed_pending_quotes:0});
      // A synthetic quote drift is detected, rather than replacing captured terms.
      await db.query(`update invoices set egp=501 where id=$1`, [inv]);
      expect((await one<{ report: { changed_pending_quotes: number } }>(
        `select subscription_v2.capture_legacy_candidates() as report`))?.report.changed_pending_quotes).toBe(1);
      expect(await one(`select (quoted_terms->>'egp')::int as egp from subscription_v2.legacy_pending_invoice_terms where invoice_id=$1`,[inv])).toEqual({egp:500});
      expect(await one(`select v2_enabled from subscription_v2.release_gate`)).toEqual({v2_enabled:false});
    } finally { await db.query('rollback'); }
  });
  it('keeps candidates private and activation disabled', async () => {
    for (const role of ['anon','authenticated','service_role']) {
      const p = await one(`select has_function_privilege($1,'subscription_v2.capture_legacy_candidates()','EXECUTE') as can_capture,
        has_table_privilege($1,'subscription_v2.release_gate','UPDATE') as can_enable,
        has_table_privilege($1,'subscription_v2.legacy_pending_invoice_terms','SELECT') as can_read`,[role]);
      expect(p).toEqual({can_capture:false,can_enable:false,can_read:false});
    }
    expect(await fails(`update subscription_v2.release_gate set v2_enabled=true`)).not.toBeNull();
  });
});


describe('Subscription V2 period-bounded entitlement pins (R19/R20)', () => {
  it('uses legacy catalog while OFF, and retains a pinned limit during a simulated cutover', async () => {
    await db.query('begin');
    try {
      await db.query(`delete from shop_plan_overrides where shop_id=$1`, [shop]);
      await db.query(`update subscriptions set plan='pro',status='active',period_end=now()+interval '30 days'
        where shop_id=$1`, [shop]);
      const before = (await one<{ n: number }>(`select (plan_for_shop($1,'pro')).monthly_tickets as n`, [shop]))!.n;
      expect(before).toBeGreaterThan(1);
      await one(`select subscription_v2.prepare_legacy_pins()`);
      const pin = await one<{ n: number }>(`select (effective_plan->>'monthly_tickets')::int as n
        from subscription_v2.entitlement_pins where shop_id=$1`, [shop]);
      expect(pin?.n).toBe(before);
      // PGlite only: make the pin visible at the transaction's fixed now().
      await db.query(`update subscription_v2.entitlement_pins set valid_from=now()-interval '1 second' where shop_id=$1`, [shop]);
      await db.query(`update plans set monthly_tickets=$1 where key='pro'`, [before-1]);
      expect(await one(`select (plan_for_shop($1,'pro')).monthly_tickets as n`, [shop])).toEqual({n:before-1});
      // Simulate a future approved release in this rolled-back test only.
      await db.query(`alter table subscription_v2.release_gate drop constraint release_gate_v2_enabled_check`);
      await db.query(`update subscription_v2.release_gate set v2_enabled=true`);
      await db.query('insert into subscription_v2.shop_enrollments(shop_id) select id from shops where main_shop_id is null on conflict do nothing');
      expect(await one(`select (plan_for_shop($1,'pro')).monthly_tickets as n`, [shop])).toEqual({n:before});
      expect(await one(`select ticket_limit($1) as n`, [shop])).toEqual({n:before});
      expect(await one(`select (subscription_v2.pinned_plan($1,'start',now())).key as k`, [shop])).toEqual({k:null});
      // Expired pins cannot authorize a later period.
      await db.query(`update subscription_v2.entitlement_pins set valid_from=now()-interval '2 days',
        valid_until=now()-interval '1 day' where shop_id=$1`, [shop]);
      expect(await one(`select (plan_for_shop($1,'pro')).monthly_tickets as n`, [shop])).toEqual({n:before-1});
    } finally { await db.query('rollback'); }
  });
  it('keeps pin preparation and lookup unavailable to API roles', async () => {
    for (const role of ['anon','authenticated','service_role']) {
      expect(await one(`select has_table_privilege($1,'subscription_v2.entitlement_pins','SELECT,INSERT,UPDATE,DELETE') as tbl,
        has_function_privilege($1,'subscription_v2.prepare_legacy_pins()','EXECUTE') as prep,
        has_function_privilege($1,'subscription_v2.pinned_plan(uuid,text,timestamptz)','EXECUTE') as lookup`,[role]))
        .toEqual({tbl:false,prep:false,lookup:false});
    }
  });
});


describe('Subscription V2 same-price destination resolver (R19/R20)', () => {
  it('resolves the existing Pro price to Plus without changing the subscription', async () => {
    await db.query('begin');
    try {
      await db.query(`update subscriptions set plan='pro',status='active',period_end=now()+interval '30 days'
        where shop_id=$1`, [shop]);
      const original=await one(`select to_jsonb(s) as value from subscriptions s where shop_id=$1`,[shop]);
      await one(`select subscription_v2.prepare_legacy_pins()`);
      const result=await one(`select legacy_key,target_key,target_revision,monthly_egp::int monthly,
        annual_egp::int annual, (target_terms->>'monthly_tickets')::int target_quota
        from subscription_v2.same_price_destinations(statement_timestamp()) where shop_id=$1`,[shop]);
      expect(result).toMatchObject({legacy_key:'pro',target_key:'plus',target_revision:2,monthly:1000,annual:10000,target_quota:300});
      expect(await one(`select to_jsonb(s) as value from subscriptions s where shop_id=$1`,[shop])).toEqual(original);
      expect(await one(`select count(*)::int as n from subscription_v2.same_price_destinations(null)`)).toEqual({n:0});
    } finally { await db.query('rollback'); }
  });
  it('rejects stale legacy terms and hides the resolver from API roles', async () => {
    for (const role of ['anon','authenticated','service_role']) {
      expect(await one(`select has_function_privilege($1,'subscription_v2.same_price_destinations(timestamptz)','EXECUTE') as allowed`,[role])).toEqual({allowed:false});
    }
    await db.query('begin');
    try {
      await db.query(`update subscriptions set plan='pro',status='active',period_end=now()+interval '30 days'
        where shop_id=$1`,[shop]);
      await one(`select subscription_v2.prepare_legacy_pins()`);
      await db.query(`update plans set monthly_tickets=monthly_tickets+1 where key='pro'`);
      expect(await one(`select count(*)::int as n from subscription_v2.same_price_destinations(statement_timestamp()) where shop_id=$1`,[shop])).toEqual({n:0});
    } finally { await db.query('rollback'); }
  });
});

describe('Subscription V2 new-shop enrollment (#501)', () => {
  it('launch migration enrolls only new shops and leaves every existing shop on legacy terms', async () => {
    const prev = (await one<{v:string}>("select current_setting('request.jwt.claim.sub', true) as v"))!.v;
    const launch = fs.readFileSync(path.join(DIR, LAUNCH), 'utf8');
    await db.query('begin');
    try {
      const owner = (await one<{id:string}>('select owner_id as id from shops where id=$1',[shop]))!.id;
      const legacyState = `select (select md5(string_agg(to_jsonb(p)::text,'' order by key)) from plans p) as plans,
        (select md5(string_agg(to_jsonb(x)::text,'' order by shop_id)) from subscriptions x) as subs,
        (select md5(coalesce(string_agg(to_jsonb(i)::text,'' order by id),'')) from invoices i) as invoices,
        plan_quote_for($1,'pro','month') as quote, (plan_for_shop($1,'pro')).monthly_tickets as tickets`;
      const before = await one(legacyState,[shop]);
      await as(owner);
      const ownerCatalog = (await one<{p:unknown}>('select plans_public($1) as p',[shop]))!.p;
      await db.exec(launch);
      const after = await one<{plans:string}>(legacyState,[shop]);
      expect({...after, plans: undefined}).toEqual({...before, plans: undefined});
      expect(await one(`select md5(string_agg(to_jsonb(p)::text,'' order by key)) as h from plans p
        where key not in ('startup','plus')`)).toEqual({h:(before as {plans:string}).plans});
      expect(await one('select subscription_v2.is_v2_shop($1) as v',[shop])).toEqual({v:false});
      expect((await one<{p:unknown}>('select plans_public($1) as p',[shop]))!.p).toEqual(ownerCatalog);
      expect(await one(`select count(*)::int as n from plans where key in ('startup','plus') and (active or not signup_hidden)`)).toEqual({n:0});
      await db.query('savepoint legacyplus');
      expect(await fails(`select plan_quote('plus','month')`)).not.toBeNull();
      await db.query('rollback to savepoint legacyplus');
      await as(null);
      const visitorPlans = (await one<{p:{key:string;signup_hidden:boolean}[]}>('select plans_public() as p'))!.p;
      const visitor = visitorPlans.map(x => x.key);
      expect([...visitor].sort()).toEqual(['chain','plus','pro','start','startup','system']);
      // Every selected offer is open to sign-up, including the V2-only Startup and Plus.
      expect(visitorPlans.filter(x => x.signup_hidden).map(x => x.key)).toEqual([]);
      await as(prev || null);
      const fresh = (await one<{id:string}>(`insert into shops(owner_id,name,slug,lat,lng,invite_code)
        select owner_id,'v2-launch','v2-launch',lat,lng,'v2-launch' from shops where id=$1 returning id`,[shop]))!.id;
      expect(await one('select subscription_v2.is_v2_shop($1) as v',[fresh])).toEqual({v:true});
      expect(await one(`select (plan_quote_for($1,'startup','month')->>'egp_full')::int as startup,
        (plan_quote_for($1,'start','month')->>'egp_full')::int as basic,
        (plan_quote_for($1,'plus','month')->>'egp_full')::int as plus,
        (plan_quote_for($1,'plus','year')->>'egp')::int as plus_year,
        (plan_quote_for($1,'pro','month')->>'egp_full')::int as pro,
        (plan_quote_for($1,'chain','month')->>'egp_full')::int as business,
        (plan_quote_for($1,'system','month')->>'egp_full')::int as system,
        (plan_for_shop($1,'plus')).monthly_tickets as plus_tickets,
        (plan_for_shop($1,'system')).max_staff as system_staff`,[fresh]))
        .toEqual({startup:300,basic:500,plus:1000,plus_year:10000,pro:2000,business:5000,system:150,plus_tickets:300,system_staff:20});
    } finally { await db.query('rollback'); await as(prev || null); }
  });
  it('isolates existing shops, inherits the billing root and keeps assignments after pause', async () => {
    await db.query('begin');
    try {
      const create = async (slug: string, parent: string | null = null) =>
        (await one<{id:string}>(`insert into shops(owner_id,name,slug,lat,lng,invite_code,main_shop_id)
          select owner_id,$2,$2,lat,lng,$2,$3 from shops where id=$1 returning id`, [shop,slug,parent]))!.id;
      const enrolled = async (id: string) =>
        (await one<{v:boolean}>('select subscription_v2.is_v2_shop($1) v',[id]))!.v;
      const early = await create('cohort-early');
      await db.query('alter table subscription_v2.release_gate drop constraint enrollment_not_launched');
      await db.query('update subscription_v2.release_gate set enroll_new_shops=true');
      const fresh = await create('cohort-fresh');
      expect(await enrolled(shop)).toBe(false);
      expect(await enrolled(early)).toBe(false);
      expect(await enrolled(fresh)).toBe(true);
      const branch = await create('cohort-branch');
      await db.query('update shops set main_shop_id=$1 where id=$2',[shop,branch]);
      expect(await enrolled(branch)).toBe(false);
      await db.query('update subscription_v2.release_gate set enroll_new_shops=false');
      expect(await enrolled(await create('cohort-paused'))).toBe(false);
      expect(await enrolled(await create('cohort-child',fresh))).toBe(true);
      expect(await enrolled(fresh)).toBe(true);
      expect(await one('select v2_enabled from subscription_v2.release_gate')).toEqual({v2_enabled:false});
      for (const role of ['anon','authenticated','service_role']) {
        expect(await one(`select has_table_privilege($1,'subscription_v2.shop_enrollments','INSERT,UPDATE,DELETE') as write,
          has_function_privilege($1,'subscription_v2.is_v2_shop(uuid)','EXECUTE') as read`,[role])).toEqual({write:false,read:false});
      }
      expect(await fails('delete from subscription_v2.shop_enrollments')).toContain('Shop enrollment is immutable');
    } finally { await db.query('rollback'); }
  });
});

describe('Subscription V2 cancelled legacy cutover (#501)', () => {
  it('never changes existing shops or their subscriptions, even if the old gate constraint is removed', async () => {
    await db.query('begin');
    try {
      const state = () => one(`select (select jsonb_agg(to_jsonb(s) order by s.id) from shops s) as shops,
        (select jsonb_agg(to_jsonb(s) order by s.shop_id) from subscriptions s) as subs,
        (select jsonb_agg(to_jsonb(p) order by p.key) from plans p) as plans,
        (select jsonb_agg(to_jsonb(i) order by i.id) from invoices i) as invoices,
        (select count(*) from subscription_v2.entitlement_pins) as pins,
        (select v2_enabled from subscription_v2.release_gate) as gate`);
      const before = await state();
      expect(await one(`select subscription_v2.run_cutover(false) as r`)).toEqual({
        r: { applied: false, cancelled: true, blockers: ['legacy_cutover_cancelled'], v2_enabled: false },
      });
      expect(await state()).toEqual(before);
      await db.query(`alter table subscription_v2.release_gate drop constraint release_gate_v2_enabled_check`);
      await db.query('savepoint cancelled_cutover');
      expect(await fails(`select subscription_v2.run_cutover(true)`)).toContain('Legacy cutover cancelled');
      await db.query('rollback to savepoint cancelled_cutover');
      expect(await state()).toEqual(before);
      expect(await one(`select count(*)::int as n from subscription_v2.shop_transitions`)).toEqual({ n: 0 });
    } finally { await db.query('rollback'); }
  });

  it('is closed to every API role', async () => {
    for (const role of ['anon', 'authenticated', 'service_role']) {
      expect(await one(`select has_function_privilege($1,'subscription_v2.run_cutover(boolean)','EXECUTE') as run,
        has_function_privilege($1,'subscription_v2.transition_notices_tick(timestamptz)','EXECUTE') as tick,
        has_table_privilege($1,'subscription_v2.shop_transitions','SELECT,INSERT,UPDATE,DELETE') as moves,
        has_table_privilege($1,'subscription_v2.transition_notices','SELECT,INSERT,UPDATE,DELETE') as sent`, [role]))
        .toEqual({ run: false, tick: false, moves: false, sent: false });
    }
  });
});


describe('Subscription V2 invoice version observations (R19/R20)', () => {
  it('captures quote and plan on insert, retains original quote, and blocks drift only with simulated V2 release', async () => {
    await db.query('begin');
    try {
      const inv = (await one<{ id: string }>(`insert into invoices(shop_id,plan,cycle,usd,egp_per_usd,rate_date,egp,status,provider)
        values($1,'pro','month',20,50,now(),1000,'pending','instapay') returning id`, [shop]))!.id;
      expect(await one(`select (quote_core->>'egp')::int as egp, source, quote_core ? 'payer' as payer
        from subscription_v2.invoice_versions where invoice_id=$1`,[inv]))
        .toEqual({egp:1000,source:'checkout_observed',payer:false});
      expect(await fails(`update subscription_v2.invoice_versions set quote_core='{}'::jsonb where invoice_id=$1`,[inv])).toContain('immutable');
    } finally { await db.query('rollback'); }
    // Separate transaction: PostgreSQL aborts a transaction on a failed query.
    await db.query('begin');
    try {
      const inv = (await one<{ id: string }>(`insert into invoices(shop_id,plan,cycle,usd,egp_per_usd,rate_date,egp,status,provider)
        values($1,'pro','month',20,50,now(),1000,'pending','instapay') returning id`, [shop]))!.id;
      await db.query(`update invoices set egp=1001 where id=$1`,[inv]);
      expect(await one(`select (quote_core->>'egp')::int as egp from subscription_v2.invoice_versions where invoice_id=$1`,[inv])).toEqual({egp:1000});
      await db.query(`alter table subscription_v2.release_gate drop constraint release_gate_v2_enabled_check`);
      await db.query(`update subscription_v2.release_gate set v2_enabled=true`);
      await db.query('insert into subscription_v2.shop_enrollments(shop_id) select id from shops where main_shop_id is null on conflict do nothing');
      await db.query('savepoint before_approval');
      expect(await fails(`update invoices set status='paid' where id=$1`,[inv])).toContain('راجع شروط');
      await db.query('rollback to savepoint before_approval');
      expect(await one(`select status from invoices where id=$1`,[inv])).toEqual({status:'pending'});
    } finally { await db.query('rollback'); }
  });
  it('does not expose version snapshots or trigger entry points', async () => {
    for (const role of ['anon','authenticated','service_role']) {
      expect(await one(`select has_table_privilege($1,'subscription_v2.invoice_versions','SELECT,INSERT,UPDATE,DELETE') as tbl,
        has_function_privilege($1,'subscription_v2.capture_invoice_version()','EXECUTE') as capture,
        has_function_privilege($1,'subscription_v2.guard_invoice_version()','EXECUTE') as guard`,[role])).toEqual({tbl:false,capture:false,guard:false});
    }
  });
});


describe('Subscription V2 versioned offers (R19/R20)', () => {
  it('calculates private monthly and annual quotes for all six draft plans without exposing them', async () => {
    for (const [key, price] of [['startup',300],['start',500],['plus',1000],['pro',2000],['chain',5000],['system',150]] as const) {
      const q = await one<{ month: number; year: number }>(`select
        (subscription_v2.quote_version($1,2,'month',now())->>'egp')::int as month,
        (subscription_v2.quote_version($1,2,'year',now())->>'egp')::int as year`,[key]);
      expect(q).toEqual({month:price,year:price*10});
    }
    expect(await one(`select count(*)::int as n from subscription_v2.offer_versions`)).toEqual({n:0});
    expect(await one(`select (plan_quote('pro','month')->>'egp')::int as n`)).toEqual({n:1000});
    expect(await fails(`select plan_quote('startup','month')`)).not.toBeNull();
  });
  it('routes billing by shop enrollment: an unenrolled shop stays legacy even with the global switch on (#501)', async () => {
    await db.query('begin');
    try {
      await db.query(`delete from shop_plan_overrides where shop_id=$1`,[shop]);
      await db.query(`update subscriptions set plan='pro',status='active',period_end=now()+interval '30 days' where shop_id=$1`,[shop]);
      const legacy = await one(`select plan_quote_for($1,'pro','month') as q, (plan_for_shop($1,'pro')).monthly_tickets as n`,[shop]);
      await db.query(`insert into subscription_v2.offer_versions(plan_key,revision) values('pro',2)`);
      await db.query(`alter table subscription_v2.release_gate drop constraint release_gate_v2_enabled_check`);
      await db.query(`update subscription_v2.release_gate set v2_enabled=true`);
      // Global switch alone changes nothing for a prelaunch shop.
      expect(await one(`select plan_quote_for($1,'pro','month') as q, (plan_for_shop($1,'pro')).monthly_tickets as n`,[shop])).toEqual(legacy);
      expect(await one(`select (plan_quote('pro','month')->>'egp')::int as n`)).toEqual({n:1000});
      await db.query('savepoint addon');
      expect(await fails(`select quota_addon_order('${shop}',10,'instapay')`)).toContain('إضافة الحجوزات');
      await db.query('rollback to savepoint addon');
      // Enrolling the billing root (only a launch migration can do this live) switches that shop to V2.
      await db.query(`update plans p set name=v.name,name_en=v.name_en,usd=v.usd,monthly_tickets=v.monthly_tickets,
        max_staff=v.max_staff,sort=v.sort,branch_usd=v.branch_usd
        from subscription_v2.plan_versions pv cross join lateral jsonb_populate_record(null::plans,pv.snapshot) v
        where p.key='pro' and pv.plan_key='pro' and pv.revision=2`);
      await db.query('insert into subscription_v2.shop_enrollments(shop_id) values($1)',[shop]);
      expect(await one(`select (plan_quote_for($1,'pro','month')->>'egp_full')::int as n`,[shop])).toEqual({n:2000});
      for (const role of ['anon','authenticated','service_role']) {
        expect(await one(`select has_function_privilege($1,'subscription_v2.shop_plan_quote(uuid,text,text)','EXECUTE') as ok`,[role])).toEqual({ok:false});
      }
    } finally { await db.query('rollback'); }
  });
  it('gives an enrolled shop the offer terms without touching the legacy plans row (#501)', async () => {
    await db.query('begin');
    try {
      await db.query(`delete from shop_plan_overrides where shop_id=$1`,[shop]);
      await db.query(`update subscriptions set plan='pro',status='trial',period_end=null where shop_id=$1`,[shop]);
      const plansBefore = await one(`select md5(string_agg(to_jsonb(p)::text,'' order by key)) as h from plans p`);
      const legacy = await one<{egp:number;n:number}>(`select (plan_quote('pro','month')->>'egp')::int as egp,
        (select monthly_tickets from plans where key='pro') as n`);
      await db.query(`insert into subscription_v2.offer_versions(plan_key,revision) values('pro',2)`);
      await db.query('insert into subscription_v2.shop_enrollments(shop_id) values($1)',[shop]);
      // Offer rev 2 of pro: 40 USD, 1000 tickets, 15 staff (draft catalog), with no plans-row sync.
      expect(await one(`select (plan_quote_for($1,'pro','month')->>'egp_full')::int as egp,
        (plan_for_shop($1,'pro')).monthly_tickets as n, (plan_for_shop($1,'pro')).max_staff as staff`,[shop]))
        .toEqual({egp:2000,n:1000,staff:15});
      expect(await one(`select (plan_quote('pro','month')->>'egp')::int as egp,
        (select monthly_tickets from plans where key='pro') as n`)).toEqual(legacy);
      expect(await one(`select md5(string_agg(to_jsonb(p)::text,'' order by key)) as h from plans p`)).toEqual(plansBefore);
      // A key with no selected offer cannot be quoted for an enrolled shop.
      await db.query('savepoint nooffer');
      expect(await fails(`select subscription_v2.shop_plan_quote('${shop}','chain','month')`)).toContain('راجع إعدادات');
      await db.query('rollback to savepoint nooffer');
      for (const role of ['anon','authenticated','service_role']) {
        expect(await one(`select has_function_privilege($1,'subscription_v2.offer_revision(text)','EXECUTE') as a,
          has_function_privilege($1,'subscription_v2.offer_plan(text)','EXECUTE') as b`,[role])).toEqual({a:false,b:false});
      }
    } finally { await db.query('rollback'); }
  });
  it('shows the V2 catalog only to enrolled owners and, after launch, to visitors (#501)', async () => {
    const prev = (await one<{v:string}>("select current_setting('request.jwt.claim.sub', true) as v"))!.v;
    await db.query('begin');
    try {
      const owner = (await one<{id:string}>('select owner_id as id from shops where id=$1',[shop]))!.id;
      const keys = (p: {key:string}[]) => p.map(x => x.key);
      await as(null);
      const visitorBefore = (await one<{p:{key:string}[]}>('select plans_public() as p'))!.p;
      await as(owner);
      const ownerBefore = (await one<{p:{key:string}[]}>('select plans_public($1) as p',[shop]))!.p;
      await db.query(`insert into subscription_v2.offer_versions(plan_key,revision) values('pro',2),('startup',2)`);
      // Offers alone change nothing: no shop is enrolled and enrollment is not launched.
      expect((await one<{p:unknown}>('select plans_public($1) as p',[shop]))!.p).toEqual(ownerBefore);
      await db.query('insert into subscription_v2.shop_enrollments(shop_id) values($1)',[shop]);
      const mine = (await one<{p:{key:string;signup_hidden:boolean;max_staff:number;month:{egp_full:number};year:{egp:number}}[]}>('select plans_public($1) as p',[shop]))!.p;
      expect(keys(mine)).toEqual(['startup','pro']);
      expect(mine[1]).toMatchObject({signup_hidden:false,max_staff:15,month:{egp_full:2000},year:{egp:20000}});
      await as(null);
      expect((await one<{p:unknown}>('select plans_public() as p'))!.p).toEqual(visitorBefore);
      await db.query('alter table subscription_v2.release_gate drop constraint enrollment_not_launched');
      await db.query('update subscription_v2.release_gate set enroll_new_shops=true');
      expect(keys((await one<{p:{key:string}[]}>('select plans_public() as p'))!.p)).toEqual(['startup','pro']);
      expect(keys(visitorBefore)).not.toContain('startup');
    } finally { await db.query('rollback'); await as(prev || null); }
  });
  it('binds a selected version to a new invoice, not the old pinned version', async () => {
    await db.query('begin');
    try {
      await db.query(`delete from shop_plan_overrides where shop_id=$1`,[shop]);
      await db.query(`update subscriptions set plan='pro',status='active',period_end=now()+interval '30 days' where shop_id=$1`,[shop]);
      await one(`select subscription_v2.prepare_legacy_pins()`);
      await db.query(`update subscription_v2.entitlement_pins set valid_from=now()-interval '1 second' where shop_id=$1`,[shop]);
      await db.query(`update plans p set name=v.name,name_en=v.name_en,usd=v.usd,monthly_tickets=v.monthly_tickets,
        max_staff=v.max_staff,sort=v.sort,branch_usd=v.branch_usd
        from subscription_v2.plan_versions pv cross join lateral jsonb_populate_record(null::plans,pv.snapshot) v
        where p.key='pro' and pv.plan_key='pro' and pv.revision=2`);
      await db.query(`insert into subscription_v2.offer_versions(plan_key,revision) values('pro',2)`);
      await db.query(`alter table subscription_v2.release_gate drop constraint release_gate_v2_enabled_check`);
      await db.query(`update subscription_v2.release_gate set v2_enabled=true`);
      await db.query('insert into subscription_v2.shop_enrollments(shop_id) select id from shops where main_shop_id is null on conflict do nothing');
      expect(await one(`select (subscription_v2.shop_plan_quote($1,'pro','month')->>'egp')::int as n`,[shop])).toEqual({n:2000});
      expect(await one(`select (plan_for_shop($1,'pro')).monthly_tickets as n`,[shop])).toEqual({n:2000});
      const inv=(await one<{id:string}>(`insert into invoices(shop_id,plan,cycle,usd,egp_per_usd,rate_date,egp,status,provider)
        values($1,'pro','month',40,50,now(),2000,'pending','instapay') returning id`,[shop]))!.id;
      expect(await one(`select catalog_revision,(observed_plan->>'monthly_tickets')::int as tickets,(quote_core->>'egp')::int as egp
        from subscription_v2.invoice_versions where invoice_id=$1`,[inv])).toEqual({catalog_revision:2,tickets:1000,egp:2000});
      // An admin edit of the public row reprices legacy shops only, never the enrolled shop's offer.
      await db.query(`update plans set usd=41 where key='pro'`);
      expect(await one(`select (subscription_v2.shop_plan_quote($1,'pro','month')->>'egp')::int as n`,[shop])).toEqual({n:2000});
      expect(await one(`select (plan_quote('pro','month')->>'egp')::int as n`)).toEqual({n:2050});
    } finally { await db.query('rollback'); }
  });
});


describe('Subscription V2 paid periods (R19/R20)', () => {
  it('keeps a future paid staff limit after catalog changes and preserves the disabled path', async () => {
    await db.query('begin');
    try {
      const owner = '00000000-0000-0000-0000-0000000e1910';
      await db.query('insert into auth.users (id) values ($1)', [owner]);
      await as(owner);
      const id = (await one<{id:string}>(`select register_owner('مالك الاختبار','01097181910','محل تخفيض V2','الدقي',30.05,31.23,'',array['مالك'],jsonb_build_object('hair',80)) as id`))!.id;
      await db.query(`update subscriptions set plan='chain',status='active',cycle='month',period_end=now()+interval '15 days',next_plan_invoice=null where shop_id=$1`,[id]);
      await db.query(`update plans p set name=v.name,name_en=v.name_en,usd=v.usd,monthly_tickets=v.monthly_tickets,
        max_staff=v.max_staff,sort=v.sort,branch_usd=v.branch_usd,features=v.features
        from subscription_v2.plan_versions pv cross join lateral jsonb_populate_record(null::plans,pv.snapshot) v
        where p.key='start' and pv.plan_key='start' and pv.revision=2`);
      await db.query(`insert into subscription_v2.offer_versions(plan_key,revision) values('start',2)`);
      await db.query('alter table subscription_v2.release_gate drop constraint release_gate_v2_enabled_check');
      await db.query('update subscription_v2.release_gate set v2_enabled=true');
      await db.query('insert into subscription_v2.shop_enrollments(shop_id) select id from shops where main_shop_id is null on conflict do nothing');
      // Synthetic paid invoice: no payment or external provider is called.
      const inv=(await one<{id:string}>(`insert into invoices(shop_id,plan,cycle,usd,usd_full,egp_per_usd,rate_date,egp,status,provider,period_start,period_end)
        values($1,'start','month',10,10,50,now(),500,'paid','instapay',now()+interval '15 days',now()+interval '45 days') returning id`,[id]))!.id;
      await db.query(`insert into subscription_v2.paid_periods(invoice_id,shop_id,plan_key,revision,valid_from,valid_until,settled_at)
        values($1,$2,'start',2,now()+interval '15 days',now()+interval '45 days',now())`,[inv,id]);
      await db.query('update subscriptions set next_plan_invoice=$1 where shop_id=$2',[inv,id]);
      const cap=()=>one(`select subscription_v2.scheduled_staff_limit($1,$2,'start') as n`,[id,inv]);
      expect(await cap()).toEqual({n:5});
      await db.query("update plans set max_staff=2 where key='start'");
      const count=async()=>(await one<{n:number}>('select plan_worker_count($1) as n',[id]))!.n;
      const add=async(n:number)=>{
        const chair=(await one<{id:string}>('select shop_team_add($1,$2) as id',[id,'عامل V2 '+n]))!.id;
        await db.query('insert into acc_staff(chair_id,shop_id) values($1,$2)',[chair,id]);
      };
      for(let n=await count();n<5;n++) await add(n);
      expect(await count()).toBe(5);
      expect(await one(`select (effective_subscription($1,now())).plan as current_plan,
        (effective_subscription($1,now()+interval '15 days')).plan as future_plan`,[id])).toEqual({current_plan:'chain',future_plan:'start'});
      await db.query("update plans set max_staff=99 where key='start'");
      await db.query('savepoint too_many');
      await expect(add(6)).rejects.toThrow(/عدد العمال/);
      await db.query('rollback to savepoint too_many');
      expect(await count()).toBe(5);
      expect(await cap()).toEqual({n:5});
      await db.query('update subscription_v2.release_gate set v2_enabled=false');
      await db.query('alter table subscription_v2.shop_enrollments disable trigger protect_shop_enrollment');
      await db.query('delete from subscription_v2.shop_enrollments');
      await db.query("update plans set max_staff=2 where key='start'");
      expect(await cap()).toEqual({n:2});
      expect(await one(`select (effective_subscription($1,now()+interval '15 days')).plan as plan`,[id])).toEqual({plan:'chain'});
      expect(await one(`select has_function_privilege('authenticated','subscription_v2.scheduled_staff_limit(uuid,uuid,text)','execute') as allowed`)).toEqual({allowed:false});
    } finally { await db.query('rollback'); }
  });

  it('binds a prepaid renewal to its own effective dates without consuming the old period', async () => {
    await db.query('begin');
    try {
      await db.query(`delete from shop_plan_overrides where shop_id=$1`,[shop]);
      await db.query(`update subscriptions set plan='pro',status='active',cycle='month',period_end=now()+interval '20 days',
        next_plan_invoice=null where shop_id=$1`,[shop]);
      await one(`select subscription_v2.prepare_legacy_pins()`);
      await db.query(`update subscription_v2.entitlement_pins set valid_from=now()-interval '1 second' where shop_id=$1`,[shop]);
      const old=(await one<{n:number}>(`select ticket_limit($1) as n`,[shop]))!.n;
      await db.query(`update plans p set name=v.name,name_en=v.name_en,usd=v.usd,monthly_tickets=v.monthly_tickets,
        max_staff=v.max_staff,sort=v.sort,branch_usd=v.branch_usd
        from subscription_v2.plan_versions pv cross join lateral jsonb_populate_record(null::plans,pv.snapshot) v
        where p.key='pro' and pv.plan_key='pro' and pv.revision=2`);
      await db.query(`insert into subscription_v2.offer_versions(plan_key,revision) values('pro',2)`);
      await db.query(`alter table subscription_v2.release_gate drop constraint release_gate_v2_enabled_check`);
      await db.query(`update subscription_v2.release_gate set v2_enabled=true`);
      await db.query('insert into subscription_v2.shop_enrollments(shop_id) select id from shops where main_shop_id is null on conflict do nothing');
      const inv=(await one<{id:string}>(`insert into invoices(shop_id,plan,cycle,usd,egp_per_usd,rate_date,egp,status,provider)
        values($1,'pro','month',40,50,now(),2000,'pending','instapay') returning id`,[shop]))!.id;
      await db.query(`select settle_invoice($1,true,null)`,[inv]);
      expect(await one(`select revision,valid_from=now()+interval '20 days' as starts_later
        from subscription_v2.paid_periods where invoice_id=$1`,[inv])).toEqual({revision:2,starts_later:true});
      expect(await one(`select ticket_limit($1) as n`,[shop])).toEqual({n:old});
      expect(await one(`select ticket_limit($1,now()+interval '20 days') as n`,[shop])).toEqual({n:1000});
      expect(await one(`select (subscription_v2.paid_plan_at($1,'start',now()+interval '20 days')).key as k`,[shop])).toEqual({k:null});
      // Grace after the paid end keeps the paid version, not the live catalog.
      await db.query(`update plans set monthly_tickets=1234 where key='pro'`);
      const end=(await one<{t:string}>(`select valid_until::text as t from subscription_v2.paid_periods where invoice_id=$1`,[inv]))!.t;
      expect(await one(`select sub_state($1,$2::timestamptz+interval '3 days') as st,ticket_limit($1,$2::timestamptz+interval '3 days') as n,
        (subscription_v2.paid_plan_at($1,'pro',$2::timestamptz+interval '3 days')).monthly_tickets as paid`,[shop,end])).toEqual({st:'grace',n:1000,paid:1000});
      expect(await one(`select ticket_limit($1,$2::timestamptz+interval '8 days') as n`,[shop,end])).toEqual({n:0});
      // Grace days count in the next cycle on the paid anniversary (anchor = paid start).
      expect(await one(`select subscription_v2.quota_cycle_start($1,$2::timestamptz+interval '3 days')=subscription_v2.cycle_day(($2::timestamptz at time zone 'Africa/Cairo')::date,
        extract(day from (select valid_from from subscription_v2.paid_periods where invoice_id=$3) at time zone 'Africa/Cairo')::int) as same`,[shop,end,inv])).toEqual({same:true});
      // A branch follows the main shop's paid version and anniversary (it has no plan invoices).
      const br=(await one<{id:string}>(`insert into shops(owner_id,name,slug,lat,lng,invite_code,main_shop_id)
        select owner_id,'فرع V2','v2-branch-inherit',lat,lng,'v2-branch-inherit',id from shops where id=$1 returning id`,[shop]))!.id;
      expect(await one(`select (subscription_v2.paid_plan_at($1,'pro',$2::timestamptz+interval '3 days')).monthly_tickets as paid,
        subscription_v2.quota_cycle_start($1,$2::timestamptz+interval '3 days')=subscription_v2.quota_cycle_start($3,$2::timestamptz+interval '3 days') as same_cycle`,
        [br,end,shop])).toEqual({paid:1000,same_cycle:true});
      await db.query(`update shops set deleted_at=now() where id=$1`,[br]);
      expect(await one(`select (subscription_v2.paid_plan_at($1,'pro',$2::timestamptz+interval '3 days')).key as k`,[br,end])).toEqual({k:null});
      await db.query(`update plans set monthly_tickets=1000 where key='pro'`);
      await db.query(`select settle_invoice($1,true,null)`,[inv]);
      expect(await one(`select count(*)::int as n from subscription_v2.paid_periods where invoice_id=$1`,[inv])).toEqual({n:1});
    } finally { await db.query('rollback'); }
  });
  it('prorates an upgrade on the price the shop paid once V2 is on, not today\'s catalog', async () => {
    await db.query('begin');
    try {
      await as(OWNER);
      await db.query(`delete from shop_plan_overrides where shop_id=$1`,[shop]);
      await db.query(`update subscriptions set plan='pro',status='active',cycle='month',period_end=now()+interval '15 days',
        next_plan_invoice=null where shop_id=$1`,[shop]);
      const inv=(await one<{id:string}>(`insert into invoices(shop_id,plan,cycle,usd,usd_full,egp_per_usd,rate_date,egp,status,provider,period_start,period_end)
        values($1,'pro','month',20,20,50,now(),1000,'paid','instapay',now()-interval '15 days',now()+interval '15 days') returning id`,[shop]))!.id;
      await db.query(`insert into subscription_v2.paid_periods(invoice_id,shop_id,plan_key,revision,valid_from,valid_until,settled_at)
        select $1,$2,'pro',max(revision),now()-interval '15 days',now()+interval '15 days',now() from subscription_v2.plan_versions where plan_key='pro'`,[inv,shop]);
      await db.query(`update plans set usd=60 where key='pro'`);
      // The target plan needs a registered offer once V2 is on (catalog row = that version).
      await db.query(`update plans p set name=v.name,name_en=v.name_en,usd=v.usd,monthly_tickets=v.monthly_tickets,
        max_staff=v.max_staff,sort=v.sort,branch_usd=v.branch_usd
        from subscription_v2.plan_versions pv cross join lateral jsonb_populate_record(null::plans,pv.snapshot) v
        where p.key='chain' and pv.plan_key='chain' and pv.revision=2`);
      await db.query(`insert into subscription_v2.offer_versions(plan_key,revision) values('chain',2)`);
      const quote=async()=>(await one<{e:number}>(`select (plan_change_quote($1,'chain','month')->>'egp')::int as e`,[shop]))!.e;
      const off=await quote();
      await db.query(`alter table subscription_v2.release_gate drop constraint release_gate_v2_enabled_check`);
      await db.query(`update subscription_v2.release_gate set v2_enabled=true`);
      await db.query('insert into subscription_v2.shop_enrollments(shop_id) select id from shops where main_shop_id is null on conflict do nothing');
      const on=await quote();
      // Credit drops from the catalog 3000 EGP to the paid 1000 EGP, so the shop pays about half the gap more.
      // 15 days are left of a month that is 28 to 31 days long, depending on the day the test runs.
      const gap=(await one<{n:number}>(`select (2000.0*15*86400/extract(epoch from (period_end-(period_end-interval '1 month'))))::float8 as n from subscriptions where shop_id=$1`,[shop]))!.n;
      expect(Math.abs(on-off-gap)).toBeLessThanOrEqual(1);
    } finally { await db.query('rollback'); }
  });
  it('prorates an upgrade on the paid plan period only: a paid add-on or branch fee does not add the free days', async () => {
    await db.query('begin');
    try {
      await as(OWNER);
      await db.query(`delete from shop_plan_overrides where shop_id=$1`,[shop]);
      // Free days kept: the paid month starts in 10 days.
      await db.query(`update subscriptions set plan='pro',status='active',cycle='month',period_end=now()+interval '40 days',
        next_plan_invoice=null where shop_id=$1`,[shop]);
      await db.query(`insert into invoices(shop_id,plan,cycle,usd,usd_full,egp_per_usd,rate_date,egp,status,provider,period_start,period_end)
        values($1,'pro','month',20,20,50,now(),1000,'paid','instapay',now()+interval '10 days',now()+interval '40 days')`,[shop]);
      const quote=async()=>(await one<{e:number}>(`select (plan_change_quote($1,'chain','month')->>'egp')::int as e`,[shop]))!.e;
      const before=await quote();
      for (const kind of ['quota_addon','branches'])
        await db.query(`insert into invoices(shop_id,plan,cycle,usd,usd_full,egp_per_usd,rate_date,egp,status,provider,period_start,period_end,kind)
          values($1,'pro','month',4,4,50,now(),200,'paid','instapay',now(),now()+interval '40 days',$2)`,[shop,kind]);
      expect(await quote()).toBe(before);
    } finally { await db.query('rollback'); }
  });
  it('prices a branch on the paid version once V2 is on, not today\'s catalog', async () => {
    await db.query('begin');
    try {
      await as(OWNER);
      await db.query(`update plans p set name=v.name,name_en=v.name_en,usd=v.usd,monthly_tickets=v.monthly_tickets,
        max_staff=v.max_staff,sort=v.sort,branch_usd=v.branch_usd,features=v.features
        from subscription_v2.plan_versions pv cross join lateral jsonb_populate_record(null::plans,pv.snapshot) v
        where p.key='chain' and pv.plan_key='chain' and pv.revision=2`);
      await db.query(`insert into subscription_v2.offer_versions(plan_key,revision) values('chain',2)`);
      await db.query(`update subscriptions set plan='chain',status='active',cycle='month',period_end=now()+interval '15 days',
        next_plan_invoice=null where shop_id=$1`,[shop]);
      await db.query(`alter table subscription_v2.release_gate drop constraint release_gate_v2_enabled_check`);
      await db.query(`update subscription_v2.release_gate set v2_enabled=true`);
      await db.query('insert into subscription_v2.shop_enrollments(shop_id) select id from shops where main_shop_id is null on conflict do nothing');
      const inv=(await one<{id:string}>(`insert into invoices(shop_id,plan,cycle,usd,usd_full,egp_per_usd,rate_date,egp,status,provider,period_start,period_end)
        values($1,'chain','month',1,1,50,now(),50,'paid','instapay',now()-interval '15 days',now()+interval '15 days') returning id`,[shop]))!.id;
      await db.query(`insert into subscription_v2.paid_periods(invoice_id,shop_id,plan_key,revision,valid_from,valid_until,settled_at)
        values($1,$2,'chain',2,now()-interval '15 days',now()+interval '15 days',now())`,[inv,shop]);
      const paid=(await one<{n:number}>(`select ((snapshot->>'branch_usd')::numeric*50)::int as n from subscription_v2.plan_versions where plan_key='chain' and revision=2`))!.n;
      await db.query(`update plans set branch_usd=branch_usd+7 where key='chain'`);
      const per=async()=>(await one<{n:number}>(`select (shop_branches($1)->>'per_branch')::int as n`,[shop]))!.n;
      expect(await per()).toBe(paid);
      await db.query(`update subscription_v2.release_gate set v2_enabled=false`);
      await db.query('alter table subscription_v2.shop_enrollments disable trigger protect_shop_enrollment');
      await db.query('delete from subscription_v2.shop_enrollments');
      expect(await per()).toBe(paid+350);
    } finally { await db.query('rollback'); }
  });
  it('keeps the counter on upgrade, the ordered staff cap at settlement and the paid branches feature', async () => {
    await db.query('begin');
    try {
      const owner = '00000000-0000-0000-0000-0000000e1911';
      await db.query('insert into auth.users (id) values ($1)', [owner]);
      await as(owner);
      const id = (await one<{id:string}>(`select register_owner('مالك الاختبار','01097181911','محل ترقية V2','الدقي',30.05,31.23,'',array['مالك'],jsonb_build_object('hair',80)) as id`))!.id;
      for (const key of ['start','chain']) {
        await db.query(`update plans p set name=v.name,name_en=v.name_en,usd=v.usd,monthly_tickets=v.monthly_tickets,
          max_staff=v.max_staff,sort=v.sort,branch_usd=v.branch_usd,features=v.features
          from subscription_v2.plan_versions pv cross join lateral jsonb_populate_record(null::plans,pv.snapshot) v
          where p.key=$1 and pv.plan_key=$1 and pv.revision=2`, [key]);
        await db.query(`insert into subscription_v2.offer_versions(plan_key,revision) values($1,2)`, [key]);
      }
      await db.query('alter table subscription_v2.release_gate drop constraint release_gate_v2_enabled_check');
      await db.query('update subscription_v2.release_gate set v2_enabled=true');
      await db.query('insert into subscription_v2.shop_enrollments(shop_id) select id from shops where main_shop_id is null on conflict do nothing');
      const order=async(plan:string,status:string,change:string|null,from:string)=>(await one<{id:string}>(`insert into invoices(shop_id,plan,cycle,usd,usd_full,egp_per_usd,rate_date,egp,status,provider,
          plan_change,change_from_plan,change_from_end,period_start,period_end)
        select $1,$2,'month',10,10,50,now(),500,$3,'instapay',$4,case when $4::text is not null then s.plan end,
          case when $4::text is not null then s.period_end end,now()-$5::interval,now()+interval '20 days'
        from subscriptions s where s.shop_id=$1 returning id`,[id,plan,status,change,from]))!.id;
      const period=(inv:string,plan:string,from:string)=>db.query(`insert into subscription_v2.paid_periods(invoice_id,shop_id,plan_key,revision,valid_from,valid_until,settled_at)
        values($1,$2,$3,2,now()-$4::interval,now()+interval '20 days',now())`,[inv,id,plan,from]);
      await db.query(`update subscriptions set plan='start',status='active',cycle='month',period_end=now()+interval '20 days',next_plan_invoice=null where shop_id=$1`,[id]);
      await period(await order('start','paid',null,'10 days'),'start','10 days');
      const cycle=async()=>(await one<{c:string}>('select subscription_v2.quota_cycle_start($1,now())::text as c',[id]))!.c;
      const before=await cycle();
      await period(await order('chain','paid','upgrade','0 days'),'chain','0 days');
      await db.query("update subscriptions set plan='chain' where shop_id=$1",[id]);
      expect(await cycle()).toBe(before);

      // Today's catalog drops branches; the version the main shop paid for still has them.
      const br=(await one<{id:string}>(`insert into shops(owner_id,name,slug,lat,lng,invite_code,main_shop_id,branch_paid_until)
        select owner_id,'فرع ترقية V2','v2-branch-feature',lat,lng,'v2-branch-feature',id,now()+interval '20 days' from shops where id=$1 returning id`,[id]))!.id;
      await db.query("update plans set features=array_remove(features,'branches') where key='chain'");
      const state=async()=>(await one<{s:string}>('select (effective_subscription($1,now())).status as s',[br]))!.s;
      expect(await state()).toBe('active');

      // The order froze a cap of 5; a later catalog cut to 0 must not block its confirmation.
      const chair=(await one<{id:string}>(`select shop_team_add($1,'عامل ترقية V2') as id`,[id]))!.id;
      await db.query('insert into acc_staff(chair_id,shop_id) values($1,$2)',[chair,id]);
      const down=await order('start','pending','downgrade','0 days');
      await db.query("update plans set max_staff=0 where key='start'");
      await db.query('savepoint settled');
      await db.query('select settle_invoice($1,true,null)',[down]);
      expect(await one('select next_plan_invoice as n from subscriptions where shop_id=$1',[id])).toEqual({n:down});
      await db.query('rollback to savepoint settled');

      await db.query('update subscription_v2.release_gate set v2_enabled=false');
      await db.query('alter table subscription_v2.shop_enrollments disable trigger protect_shop_enrollment');
      await db.query('delete from subscription_v2.shop_enrollments');
      expect(await state()).toBe('paused');
      await expect(db.query('select settle_invoice($1,true,null)',[down])).rejects.toThrow(/عدد العمال/);
    } finally { await db.query('rollback'); }
  });
  it('does not expose paid periods to API roles', async () => {
    for (const role of ['anon','authenticated','service_role']) {
      expect(await one(`select has_table_privilege($1,'subscription_v2.paid_periods','SELECT,INSERT,UPDATE,DELETE') as tbl,
        has_function_privilege($1,'subscription_v2.paid_plan_at(uuid,text,timestamptz)','EXECUTE') as lookup,
        has_function_privilege($1,'subscription_v2.record_paid_period()','EXECUTE') as capture`,[role])).toEqual({tbl:false,lookup:false,capture:false});
    }
  });
});


describe('Subscription V2 private add-on quotes (R19/R20)', () => {
  it('quotes approved quantities from the private catalog for one shop and cycle; never creates credit', async () => {
    await db.query('begin');
    try {
      await db.query(`update subscriptions set plan='pro',status='active',period_end=now()+interval '40 days',
        next_plan_invoice=null where shop_id=$1`,[shop]);
      await db.query(`insert into shop_plan_overrides(shop_id,monthly_tickets,reason,set_by)
        values($1,30,'test',$2) on conflict(shop_id) do update set monthly_tickets=30`,[shop,ADMIN]);
      const before = await one(`select count(*)::int as n from subscription_v2.quota_credit_grants`);
      for (const [quantity,egp] of [[10,100],[25,200],[50,350],[100,600],[250,1000],[500,1500]]) {
        const row = await one<{ q: Record<string, unknown>; cycle: string }>(`select subscription_v2.quote_quota_addon($1,$2,now()) as q,
          subscription_v2.quota_cycle_start($1,now())::text as cycle`,[shop,quantity]);
        expect(row?.q).toMatchObject({shop_id:shop,quantity,egp,currency:'EGP',cycle_start:row?.cycle,orderable:false,status:'draft'});
      }
      expect(await one(`select count(*)::int as n from subscription_v2.quota_credit_grants`)).toEqual(before);
      expect(await one(`select v2_enabled from subscription_v2.release_gate`)).toEqual({v2_enabled:false});
      for (const role of ['anon','authenticated','service_role']) {
        expect(await one(`select has_function_privilege($1,'subscription_v2.quote_quota_addon(uuid,integer,timestamptz)','EXECUTE') as allowed`,[role])).toEqual({allowed:false});
      }
      expect(await fails(`select subscription_v2.quote_quota_addon($1,11,now())`,[shop])).not.toBeNull();
    } finally { await db.query('rollback'); }
  });
  it('rejects System Only even when a manual ticket override exists', async () => {
    await db.query('begin');
    try {
      await db.query(`update subscriptions set plan='system',status='active',period_end=now()+interval '40 days',
        next_plan_invoice=null where shop_id=$1`,[shop]);
      await db.query(`insert into shop_plan_overrides(shop_id,monthly_tickets,reason,set_by)
        values($1,30,'test',$2) on conflict(shop_id) do update set monthly_tickets=30`,[shop,ADMIN]);
      expect(await fails(`select subscription_v2.quote_quota_addon($1,10,now())`,[shop])).not.toBeNull();
    } finally { await db.query('rollback'); }
  });
});

describe('Subscription V2 booking capacity (R19/R20)', () => {
  const setCycleUsed = (n: number) => db.query(`insert into subscription_v2.quota_usage(shop_id,cycle_start,tickets)
    values($1,subscription_v2.quota_cycle_start($1,now()),$2)
    on conflict(shop_id,cycle_start) do update set tickets=$2`,[shop,n]);
  const cycleUsed = async () => (await one<{ n: number }>(`select coalesce((select tickets from subscription_v2.quota_usage
    where shop_id=$1 and cycle_start=subscription_v2.quota_cycle_start($1,now())),0)::int as n`,[shop]))!.n;
  it('counts per anniversary cycle, keeps the report counter in step, applies extras and deduplicates thresholds', async () => {
    await db.query('begin');
    try {
      await db.query(`update subscriptions set plan='pro',status='active',period_end=now()+interval '40 days',
        next_plan_invoice=null where shop_id=$1`,[shop]);
      await db.query(`insert into shop_plan_overrides(shop_id,monthly_tickets,reason,set_by)
        values($1,30,'test',$2) on conflict(shop_id) do update set monthly_tickets=30`,[shop,ADMIN]);
      await setUsed(20); await setCycleUsed(20);
      await db.query(`alter table subscription_v2.release_gate drop constraint release_gate_v2_enabled_check`);
      await db.query(`update subscription_v2.release_gate set v2_enabled=true`);
      await db.query('insert into subscription_v2.shop_enrollments(shop_id) select id from shops where main_shop_id is null on conflict do nothing');
      expect(await one(`select subscription_v2.quota_available($1,10,now()) as fits,
        subscription_v2.quota_available($1,11,now()) as too_many`,[shop])).toEqual({fits:true,too_many:false});
      for (const n of [1,6,3]) expect(await one(`select take_tickets($1,$2) as msg`,[shop,n])).toEqual({msg:null});
      expect(await used()).toBe(30);
      expect(await cycleUsed()).toBe(30);
      expect(await one(`select array_agg(threshold order by threshold) as thresholds from subscription_v2.quota_alerts where shop_id=$1`,[shop]))
        .toEqual({thresholds:[70,90,100]});
      expect(await one<{msg:string}>(`select take_tickets($1,1) as msg`,[shop])).toMatchObject({msg:expect.stringContaining('رصيد')});
      expect(await used()).toBe(30);
      await db.query(`insert into subscription_v2.quota_credit_grants(purchase_id,shop_id,cycle_start,quantity,granted_at)
        values(gen_random_uuid(),$1,subscription_v2.quota_cycle_start($1,now()),10,now())`,[shop]);
      expect(await one(`select subscription_v2.quota_capacity($1,now())::int as n,
        subscription_v2.quota_capacity($1,now()+interval '1 month')::int as next`,[shop])).toEqual({n:40,next:30});
      expect(await one<{msg:string}>(`select take_tickets($1,11) as msg`,[shop])).toMatchObject({msg:expect.stringContaining('رصيد')});
      expect(await one(`select take_tickets($1,10) as msg`,[shop])).toEqual({msg:null});
      expect(await used()).toBe(40);
      expect(await cycleUsed()).toBe(40);
      expect(await one(`select count(*)::int as n from subscription_v2.quota_alerts where shop_id=$1`,[shop])).toEqual({n:3});
      // Next anniversary cycle: a fresh counter, no carried extras, alerts again.
      const later = `now()+interval '1 month'`;
      expect(await one(`select subscription_v2.quota_cycle_start($1,now())<>subscription_v2.quota_cycle_start($1,${later}) as moved`,[shop])).toEqual({moved:true});
      expect(await one(`select take_tickets($1,21,${later}) as msg`,[shop])).toEqual({msg:null});
      expect(await one(`select tickets from subscription_v2.quota_usage where shop_id=$1
        and cycle_start=subscription_v2.quota_cycle_start($1,${later})`,[shop])).toEqual({tickets:21});
      expect(await one<{msg:string}>(`select take_tickets($1,10,${later}) as msg`,[shop])).toMatchObject({msg:expect.stringContaining('رصيد')});
      expect(await one(`select count(*)::int as n from subscription_v2.quota_alerts where shop_id=$1`,[shop])).toEqual({n:4});
    } finally { await db.query('rollback'); }
  });
  it('starts each cycle on the subscription day in Cairo, clamped to short months', async () => {
    await db.query('begin');
    try {
      const at = async (when: string) => (await one<{ d: string }>(`select subscription_v2.quota_cycle_start($1,$2::timestamptz)::text as d`,
        [shop, when]))!.d;
      await db.query(`update subscriptions set period_end=$2::timestamptz,trial_ends_at=null where shop_id=$1`,[shop,'2027-01-31 10:00+02']);
      expect(await at('2027-02-27 12:00+02')).toBe('2027-01-31');
      expect(await at('2027-02-28 00:30+02')).toBe('2027-02-28');
      expect(await at('2027-03-30 23:00+02')).toBe('2027-02-28');
      expect(await at('2027-03-31 00:00+02')).toBe('2027-03-31');
      expect(await at('2028-02-29 09:00+02')).toBe('2028-02-29');
      await db.query(`update subscriptions set period_end=$2::timestamptz where shop_id=$1`,[shop,'2027-01-10 15:00+02']);
      expect(await at('2027-03-09 21:59Z')).toBe('2027-02-10');
      expect(await at('2027-03-09 22:30Z')).toBe('2027-03-10');
      expect(await at('2027-01-05 12:00+02')).toBe('2026-12-10');
      // Annual plans reset monthly on the same day.
      await db.query(`update subscriptions set cycle='year',period_end=$2::timestamptz where shop_id=$1`,[shop,'2028-01-10 15:00+02']);
      expect(await at('2027-06-20 12:00+02')).toBe('2027-06-10');
    } finally { await db.query('rollback'); }
  });
  it('re-keys V2 quota tables by cycle and keeps them away from API roles', async () => {
    expect(await one(`select count(*)::int as n from information_schema.columns where table_schema='subscription_v2'
      and table_name in ('quota_credit_grants','quota_alerts') and column_name='quota_month'`)).toEqual({n:0});
    for (const role of ['anon','authenticated','service_role']) {
      expect(await one(`select has_table_privilege($1,'subscription_v2.quota_usage','SELECT,INSERT,UPDATE,DELETE') as tbl,
        has_function_privilege($1,'subscription_v2.quota_cycle_start(uuid,timestamptz)','EXECUTE') as cyc,
        has_function_privilege($1,'subscription_v2.take_quota(uuid,int,timestamptz)','EXECUTE') as take`,[role]))
        .toEqual({tbl:false,cyc:false,take:false});
    }
  });
  it('refuses a new online group at capacity but keeps legacy behavior while gate is OFF', async () => {
    await db.query('begin');
    try {
      await clearQueue(); await setUsed(30);
      await db.query(`update subscriptions set plan='pro',status='active',period_end=now()+interval '30 days',
        next_plan_invoice=null where shop_id=$1`,[shop]);
      await setCycleUsed(30);
      await db.query(`update shops set is_open=true,auto_accept=false where id=$1`,[shop]);
      await db.query(`insert into shop_plan_overrides(shop_id,monthly_tickets,reason,set_by)
        values($1,30,'test',$2) on conflict(shop_id) do update set monthly_tickets=30`,[shop,ADMIN]);
      await as(C1);
      await db.query(`alter table subscription_v2.release_gate drop constraint release_gate_v2_enabled_check`);
      await db.query(`update subscription_v2.release_gate set v2_enabled=true`);
      await db.query('insert into subscription_v2.shop_enrollments(shop_id) select id from shops where main_shop_id is null on conflict do nothing');
      await db.query('savepoint full_quota');
      expect(await fails(`select book($1,'[[]]'::jsonb)`,[shop])).toContain('الحجز الأونلاين غير متاح مؤقتًا');
      await db.query('rollback to savepoint full_quota');
      expect(await used()).toBe(30);
      await db.query(`update subscription_v2.release_gate set v2_enabled=false`);
      await db.query('alter table subscription_v2.shop_enrollments disable trigger protect_shop_enrollment');
      await db.query('delete from subscription_v2.shop_enrollments');
      expect(await one(`select book($1,'[[]]'::jsonb)->>'status' as status`,[shop])).toEqual({status:'requested'});
      expect(await used()).toBe(30);
    } finally { await db.query('rollback'); await as(ADMIN); }
  });
});

describe('deleted account isolation (#356)', () => {
  it('denies tombstoned profile reads and writes, allows deletion retry and genuinely new profiles', async () => {
    const dead='00000000-0000-0000-0000-000000007356';
    const fresh='00000000-0000-0000-0000-000000007357';
    await db.query('begin');
    try {
      await db.exec('grant usage on schema public, auth to authenticated');
      await db.query('insert into auth.users(id) values($1),($2)',[dead,fresh]);
      await db.query(`insert into profiles(id,full_name,deleted_at) values($1,'Deleted fixture',now())`,[dead]);
      await as(dead);
      await db.query('set local role authenticated');
      expect(await one(`select count(*)::int as n from profiles where id=$1`,[dead])).toEqual({n:0});
      await db.query('savepoint deleted_write');
      expect(await fails(`select ensure_profile('Changed fixture',null)`)).toContain('الحساب ده اتمسح');
      await db.query('rollback to savepoint deleted_write');
      await db.query('select delete_my_account()');
      await db.query('select delete_my_account()');
      await db.query('reset role');
      expect(await one(`select full_name from profiles where id=$1`,[dead])).toEqual({full_name:'Deleted fixture'});
      await as(fresh);
      await db.query('set local role authenticated');
      await db.query(`select ensure_profile('Fresh fixture',null)`);
      expect(await one(`select count(*)::int as n from profiles where id=$1`,[fresh])).toEqual({n:1});
      await db.query('reset role');
      await as(C1);
      await db.query('set local role authenticated');
      expect(await one(`select count(*)::int as n from profiles where id=$1`,[C1])).toEqual({n:1});
      await db.query('reset role');
    } finally { await db.query('rollback'); await as(ADMIN); }
  });
});

describe('audited shop controls (R25.3)', () => {
  it('keeps approval and paid plan independent from visibility and suspension, and requires a reason', async () => {
    await db.query('begin');
    try {
      const data = (await one<{ slug: string; state: string }>('select slug,sub_state(id) as state from shops where id=$1',[shop]))!;
      const publicShop = () => one('select shop_public($1) as item', [data.slug]);
      const pin = () => one(`select count(*)::int as n from nearby_shops_ranked(29.96,31.25,4) result where result->>'id'=$1`, [shop]);
      const set = (action: string, reason: string | null = null) => db.query('select admin_shop_set_control($1,$2,$3)', [shop, action, reason]);
      await as(C1);
      expect(await publicShop()).toMatchObject({ item: { id: shop } });
      expect(await pin()).toEqual({ n: 1 });
      await db.query('savepoint no_shop_admin');
      expect(await fails("select admin_shop_set_control($1,'hide')", [shop])).toMatch(/مش مسموح/);
      await db.query('rollback to savepoint no_shop_admin');
      expect(await one(`select
        has_table_privilege('authenticated','shop_moderation_actions','select') as can_read,
        has_function_privilege('anon','admin_shop_set_control(uuid,text,text)','execute') as can_change`)).toEqual({ can_read: false, can_change: false });

      await as(ADMIN);
      await db.query('savepoint missing_shop_reason');
      expect(await fails("select admin_shop_set_control($1,'suspend','  ')", [shop])).toMatch(/سبب/);
      await db.query('rollback to savepoint missing_shop_reason');
      await set('hide');
      await set('hide');
      await set('suspend', '  مراجعة بيانات  ');
      await set('show');
      await as(C1);
      expect(await publicShop()).toEqual({ item: null });
      expect(await pin()).toEqual({ n: 0 });
      expect(await one('select barber_public($1) as barber', [chair0])).toEqual({ barber: null });
      expect(await one('select shop_queue_state($1) as queue', [shop])).toEqual({ queue: null });
      expect(await one('select shop_slots($1,current_date + 1) as times', [shop])).toEqual({ times: [] });
      expect(await one('select shop_bookable($1) as bookable', [shop])).toEqual({ bookable: false });
      await as(OWNER);
      expect(await publicShop()).toMatchObject({ item: { preview: true, bookable: false } });
      expect(await one('select shop_home_status($1) as home', [shop])).toMatchObject({ home: { visible: false, hidden_reasons: ['held'] } });

      await as(ADMIN);
      await set('restore', 'المراجعة خلصت');
      await db.query('select admin_shop_edit_identity($1,$2,$3)', [shop, 'صالون تجربة معدل', 'المعادي']);
      expect(await one('select is_verified,sub_state(id) as state from shops where id=$1',[shop])).toEqual({ is_verified: true, state: data.state });
      expect((await db.query(`select action,reason from shop_moderation_actions where shop_id=$1 order by action`, [shop])).rows).toEqual([
        { action: 'hide', reason: null }, { action: 'restore', reason: 'المراجعة خلصت' },
        { action: 'show', reason: null }, { action: 'suspend', reason: 'مراجعة بيانات' },
      ]);
      expect(await one(`select count(*)::int as n from platform_audit_log where target_table='shop_moderation_actions'`)).toEqual({ n: 4 });
      await as(C1);
      expect(await publicShop()).toMatchObject({ item: { name: 'صالون تجربة معدل', bookable: true } });
      expect(await pin()).toEqual({ n: 1 });
    } finally {
      await db.query('rollback');
    }
  });
});
describe('featured shop schedules (R25.4)', () => {
  it('limits scheduling to listings admins and publishes the order only during the Cairo date window', async () => {
    await db.query('begin');
    try {
      const today = "(now() at time zone 'Africa/Cairo')::date";
      await as(C1);
      await db.query('savepoint non_admin_feature');
      expect(await fails(`select admin_schedule_featured($1,${today},${today},1)`, [shop])).toMatch(/مش مسموح/);
      await db.query('rollback to savepoint non_admin_feature');
      expect(await one(`select has_function_privilege('anon','admin_schedule_featured(uuid,date,date,int)','execute') as allowed`))
        .toEqual({ allowed: false });

      const visible = () => one(`select (shop_public(slug)->>'featured')::boolean as featured from shops where id=$1`, [shop]);
      const nearby = () => one(`select (result->>'featured_order')::int as sort from nearby_shops_ranked(29.96,31.25,5) result where result->>'id'=$1`, [shop]);
      await as(ADMIN);
      await db.query(`select admin_schedule_featured($1,${today}+1,${today}+2,6)`, [shop]);
      expect(await visible()).toEqual({ featured: false });
      expect(await nearby()).toEqual({ sort: null });
      await db.query(`select admin_schedule_featured($1,${today},${today},6)`, [shop]);
      expect(await visible()).toEqual({ featured: true });
      expect(await nearby()).toEqual({ sort: 6 });
      expect(await one(`select featured_until = ((${today}+1)::timestamp at time zone 'Africa/Cairo') as ends_at_midnight from shops where id=$1`, [shop]))
        .toEqual({ ends_at_midnight: true });
      await db.query(`select admin_set_featured($1, 0)`, [shop]);
      expect(await visible()).toEqual({ featured: false });
    } finally {
      await db.query('rollback');
    }
  });
});

describe('desk booking retry protection (R27.7)', () => {
  it('commits one ticket, replays the original result, and refuses unauthorized or changed attempts', async () => {
    await db.query('begin');
    try {
      const sql = "select shop_desk_book_retryable($1, $2, $3, null, array['hair']) as result";
      const params = [shop, 'desk-fixture-retry', 'عميل تجريبي'];
      await as(C1);
      await db.query('savepoint denied_desk_booking');
      expect(await fails(sql, params)).toMatch(/مش مسموح|المحل/);
      await db.query('rollback to savepoint denied_desk_booking');
      await as(OWNER);
      const first = await one(sql, params);
      expect(await one(sql, params)).toEqual(first);
      expect(await one('select count(*)::int as n from tickets where shop_id=$1 and name=$2', [shop, params[2]])).toEqual({ n: 1 });
      await db.query('savepoint desk_booking_changed');
      expect(await fails(sql, [shop, params[1], 'عميل آخر'])).toMatch(/بيانات مختلفة/);
      await db.query('rollback to savepoint desk_booking_changed');
      expect(await one("select relrowsecurity as protected from pg_class where oid='desk_booking_requests'::regclass")).toEqual({ protected: true });
      expect(await one("select has_table_privilege('authenticated','desk_booking_requests','select') as allowed")).toEqual({ allowed: false });
    } finally {
      await db.query('rollback');
    }
  });

  it('protects a chair across overlapping service durations for both desk RPC versions', async () => {
    await db.query('begin');
    try {
      await as(OWNER);
      await db.query("select shop_service_minutes($1,'hair',60)", [shop]);
      const start = "slot_of(now() + interval '2 days')";
      await db.query(`select shop_desk_book($1, 'حجز طويل', null, array['hair'], ${start}, $2)`, [shop, chair0]);
      const overlap = `select shop_desk_book_retryable($1, 'desk-retry-overlap', 'حجز متداخل', null, array['hair'], ${start} + interval '30 minutes', $2)`;
      await db.query('savepoint desk_booking_overlap');
      expect(await fails(overlap, [shop, chair0])).toMatch(/الحلاق ده عنده حجز/);
      await db.query('rollback to savepoint desk_booking_overlap');
      const other = (await one<{ id: string }>('select id from chairs where shop_id=$1 and id <> $2 limit 1', [shop, chair0]))!.id;
      expect(await fails(overlap, [shop, other])).toBeNull();
      expect(await one("select count(*)::int as n from tickets where shop_id=$1 and name='حجز متداخل'", [shop])).toEqual({ n: 1 });
    } finally {
      await db.query('rollback');
    }
  });
});

describe('platform booking history (R25.1)', () => {
  it('requires the bookings permission, pages consistently and returns only operational fields', async () => {
    await db.query('begin');
    try {
      const signature = 'admin_bookings(text,uuid,timestamptz,uuid,text,text,date,date,boolean)';
      const access = await one(`select has_function_privilege('anon',$1,'execute') as anon,
        'bookings.read'=any(platform_role_perms('support')) as support,
        'bookings.read'=any(platform_role_perms('marketing')) as marketing,
        'bookings.read'=any(platform_role_perms('accountant')) as accountant`, [signature]);
      expect(access).toEqual({ anon: false, support: true, marketing: false, accountant: false });
      await as(C1);
      await db.query('savepoint denied_booking_history');
      expect(await fails('select admin_bookings()')).toMatch(/مش مسموح/);
      await db.query('rollback to savepoint denied_booking_history');
      await db.query('savepoint denied_customer_search');
      expect(await fails("select admin_customers('01011111111')")).toMatch(/مش مسموح/);
      await db.query('rollback to savepoint denied_customer_search');
      await as(ADMIN);
      const customers = (await one<{ result: { id: string; phone_last4: string }[] }>(
        "select admin_customers('+20 101-111-1111') as result"))!.result;
      expect(customers).toMatchObject([{ id: C1, phone_last4: '1111' }]);
      expect(JSON.stringify(customers)).not.toContain('01011111111');
      expect(await one("select admin_customers('عمر') -> 0 ->> 'id' as id")).toEqual({ id: C1 });
      const ref = '00000000-0000-0000-0000-000000019000';
      await db.query(`insert into tickets (shop_id, customer_id, group_id, no, name, phone, source, services, duration_min, price, status, queue_pos, created_at)
        select $1, $2, $3, i + 100, 'PRIVATE_FIXTURE', '01000000999', 'app', array['hair'], 20, 80,
          'booked', i, '2026-11-17T10:00:00Z' from generate_series(1, 52) i`, [shop, C1, ref]);
      const page = async (status: string, before?: { id: string; created_at: string }) =>
        (await one<{ result: { items: { id: string; created_at: string; group_id: string }[]; hasMore: boolean } }>(
          'select admin_bookings($1,$2,$3,$4) as result', [status, ref, before?.created_at ?? null, before?.id ?? null]))!.result;
      const first = await page('booked');
      const second = await page('booked', first.items.at(-1));
      expect(first.items).toHaveLength(50);
      expect(first.hasMore).toBe(true);
      expect(second.items).toHaveLength(2);
      expect(second.hasMore).toBe(false);
      expect(new Set([...first.items, ...second.items].map(({ id }) => id)).size).toBe(52);
      expect(first.items[0].group_id).toBe(ref);
      expect(JSON.stringify(first)).not.toMatch(/PRIVATE_FIXTURE|01000000999|customer_id/);
      expect(await page('cancelled')).toEqual({ items: [], hasMore: false });
    } finally {
      await db.query('rollback');
    }
  });
});

describe('private support tickets (R25.8)', () => {
  it('preserves ownership, staff permissions, retry-safe replies, and closure', async () => {
    await db.query('begin');
    try {
      const key = '00000000-0000-0000-0000-000000019001';
      const reply = '00000000-0000-0000-0000-000000019002';
      await as(C1);
      const created = (await one<{ id: string }>(`select support_ticket_create($1,'حجز تجريبي','رسالة صاحب الطلب') as id`, [key]))!;
      expect(await one(`select support_ticket_create($1,'حجز تجريبي','رسالة صاحب الطلب') as id`, [key])).toEqual(created);
      expect(await one(`select (support_ticket_read($1)->'messages'->0->>'from_staff')::boolean as staff`, [created.id])).toEqual({ staff: false });
      expect(await one(`select jsonb_array_length(support_ticket_list()->'items') as n`)).toEqual({ n: 1 });

      await as(C2);
      expect(await one(`select jsonb_array_length(support_ticket_list()->'items') as n`)).toEqual({ n: 0 });
      for (const [sql, args] of [
        ['select support_ticket_read($1)', [created.id]],
        ['select support_ticket_reply($1,$2,$3)', [created.id, reply, 'رد غير مسموح']],
        ["select support_ticket_set_status($1,'resolved')", [created.id]],
        ['select support_ticket_list(true)', []],
      ] as const) {
        await db.query('savepoint access_denied');
        expect(await fails(sql, [...args])).toMatch(/مش متاح|مش مسموح/);
        await db.query('rollback to savepoint access_denied');
      }

      expect(await one(`select has_function_privilege('anon','support_ticket_create(uuid,text,text)','execute') as allowed`)).toEqual({ allowed: false });
      expect(await one(`select has_table_privilege('authenticated','support_ticket_messages','select') as allowed`)).toEqual({ allowed: false });
      expect(await one(`select 'support.tickets' = any(platform_role_perms('support')) as allowed`)).toEqual({ allowed: true });

      await as(ADMIN);
      expect(await one(`select jsonb_array_length(support_ticket_list(true,'open')->'items') as n`)).toEqual({ n: 1 });
      for (let i = 0; i < 2; i++) {
        await db.query(`select support_ticket_reply($1,$2,$3)`, [created.id, reply, 'رد فريق الدعم']);
        expect(await one(`select jsonb_array_length(support_ticket_read($1)->'messages') as n`, [created.id])).toEqual({ n: 2 });
      }
      await db.query(`select support_ticket_set_status($1,'resolved')`, [created.id]);
      expect(await one(`select jsonb_array_length(support_ticket_list(true,'open')->'items') as n`)).toEqual({ n: 0 });
      await as(C1);
      expect(await one(`select support_ticket_read($1)->>'status' as status`, [created.id])).toEqual({ status: 'resolved' });
      await db.query('savepoint closed_reply');
      expect(await fails(`select support_ticket_reply($1,$2,'رد جديد')`, [created.id, reply])).toMatch(/افتح الطلب/);
      await db.query('rollback to savepoint closed_reply');
      await db.query(`select support_ticket_set_status($1,'open')`, [created.id]);
      await db.query(`select support_ticket_reply($1,$2,'رد جديد')`, [created.id, reply]);
      expect(await one(`select jsonb_array_length(support_ticket_read($1)->'messages') as n`, [created.id])).toEqual({ n: 3 });
    } finally {
      await db.query('rollback');
    }
  });
});

describe('database: subscription', () => {
  it('an activated shop gets its free period with its tier limit', async () => {
    const r = await one<{ st: string; lim: number }>(`select sub_state($1) as st, ticket_limit($1) as lim`, [shop]);
    expect(r).toEqual({ st: 'trial', lim: 2000 });
    // 7 days at least (longer while the launch offer runs, R19.8), then it ends
    expect(await one(`select trial_ends_at >= now() + interval '6 days 23 hours' as week from subscriptions where shop_id = $1`, [shop])).toEqual({ week: true });
    expect(await one(`select sub_state($1, (select trial_ends_at from subscriptions where shop_id = $1) + interval '1 second') as st`, [shop])).toEqual({ st: 'ended' });
  });

  it('hiding a shop and activating it again never gives a second free period', async () => {
    await as(ADMIN);
    await db.query(`update subscriptions set trial_ends_at = now() + interval '2 days' where shop_id = $1`, [shop]);
    await db.query(`select admin_set_verified($1, false)`, [shop]);
    await db.query(`select admin_set_verified($1, true)`, [shop]);
    const r = await one<{ days: number }>(`select round(extract(epoch from trial_ends_at - now()) / 86400) as days from subscriptions where shop_id = $1`, [shop]);
    expect(Number(r!.days)).toBe(2);
    // Activating an already active shop again does not extend it.
    await db.query(`update subscriptions set trial_ends_at = now() + interval '3 days' where shop_id = $1`, [shop]);
    await db.query(`select admin_set_verified($1, true)`, [shop]);
    const r2 = await one<{ days: number }>(`select round(extract(epoch from trial_ends_at - now()) / 86400) as days from subscriptions where shop_id = $1`, [shop]);
    expect(Number(r2!.days)).toBe(3);
    await db.query(`update subscriptions set trial_ends_at = now() + interval '7 days' where shop_id = $1`, [shop]);
  });

  it('checkout needs the owner, approval and uses the fixed plan rate; only the provider can mark it paid', async () => {
    await as(C1);
    expect(await fails(`select plan_checkout($1, 'pro', 'year', true, true, 'key-0000001')`, [shop])).toMatch(/صاحب المحل/);
    await as(OWNER);
    expect(await fails(`select plan_checkout($1, 'pro', 'year', true, false, 'key-0000001')`, [shop])).toMatch(/توافق/);
    const inv = (await one<{ id: string }>(`select plan_checkout($1, 'pro', 'year', true, true, 'key-0000001') as id`, [shop]))!.id;
    // the same request again returns the same invoice
    expect((await one<{ id: string }>(`select plan_checkout($1, 'pro', 'year', true, true, 'key-0000001') as id`, [shop]))!.id).toBe(inv);
    const i = await one<{ usd: number; egp: number; egp_per_usd: string; status: string }>(`select usd, egp, egp_per_usd, status from invoices where id = $1`, [inv]);
    expect(i).toEqual({ usd: 200, egp: 10000, egp_per_usd: '50.00', status: 'pending' });   // yearly = 10 months at the normal price
    expect(await one(`select plan from subscriptions where shop_id = $1`, [shop])).toEqual({ plan: 'pro' });  // unchanged until paid
    // nobody but the server can settle an invoice: the function is not callable by app users
    // (in PGlite every call runs as the owner role, so the revoke is checked by name only)
    expect(await one(`select count(*)::int as n from information_schema.role_routine_grants where routine_name = 'settle_invoice' and grantee in ('anon','authenticated','PUBLIC')`)).toEqual({ n: 0 });
    await db.query(`select settle_invoice($1, true, 'pm-1')`, [inv]);
    await db.query(`select settle_invoice($1, true, 'pm-1')`, [inv]);   // twice: nothing changes
    const s = await one<{ plan: string; cycle: string; status: string; auto_renew: boolean }>(`select plan, cycle, status, auto_renew from subscriptions where shop_id = $1`, [shop]);
    expect(s).toEqual({ plan: 'pro', cycle: 'year', status: 'active', auto_renew: true });
    expect(await one(`select ticket_limit($1) as lim`, [shop])).toEqual({ lim: 2000 });
    expect((await one<{ n: number }>(`select count(*)::int as n from invoices where shop_id = $1 and status = 'paid'`, [shop]))!.n).toBe(1);
  });

  it('stopping auto-renew keeps the plan to the end of the paid period', async () => {
    await as(OWNER);
    await db.query(`select plan_set_auto_renew($1, false)`, [shop]);
    expect(await one(`select sub_state($1) as st, auto_renew from subscriptions where shop_id = $1`, [shop])).toEqual({ st: 'active', auto_renew: false });
    expect(await fails(`select plan_set_auto_renew($1, true, false)`, [shop])).toMatch(/توافق/);
  });
});

describe('short shop registration and optional setup', () => {
  const barber = '00000000-0000-0000-0000-000000009701';
  const customer = '00000000-0000-0000-0000-000000009702';
  let shortShop: string;

  it('opens a simple shop with just the names, contact and location', async () => {
    await db.query('insert into auth.users values ($1), ($2)', [barber, customer]);
    await as(barber);
    await one(`select ensure_profile('صاحب المحل', '01097010001')`);
    shortShop = (await one<{ id: string }>(`select register_owner('حسن', '01197010002', 'صالون حسن الجديد', 'الدقي', 30.03, 31.21) as id`))!.id;
    expect(await one(`select s.contact_phone, p.phone, su.plan, c.barber_name
      from shops s join profiles p on p.id = s.owner_id join subscriptions su on su.shop_id = s.id
      join chairs c on c.shop_id = s.id where s.id = $1`, [shortShop]))
      .toEqual({ contact_phone: '01197010002', phone: '01097010001', plan: 'start', barber_name: 'حسن' });
    expect((await one(`select shop_setup_get($1) as setup`, [shortShop]))?.setup)
      .toEqual({ dismissed: false, photos: false, services: false, hours: false, breaks: false, team: false, profile: false });
    // decision 2: a double tap or a retry with the same name gives back the same shop, never a second one
    expect((await one<{ id: string }>(`select register_owner('حسن', '01197010002', ' صالون حسن الجديد ', 'الدقي', 30.03, 31.21) as id`))!.id).toBe(shortShop);
    expect(await one(`select count(*)::int as n from shops where owner_id = $1`, [barber])).toEqual({ n: 1 });
    expect(await fails(`select register_owner('حسن', '', 'صالون حسن الجديد', 'الدقي', 30.03, 31.21)`)).toMatch(/رقم تواصل/);
    expect(await fails(`select register_owner('حسن', '01197010002', 'صالون حسن الجديد', 'الدقي', null, null)`)).toMatch(/الخريطة/);
  });

  it('allows skipping services before setup, refuses unpriced services and preserves booked prices (R9.10)', async () => {
    expect(await one(`select is_verified from shops where id = $1`, [shortShop])).toEqual({ is_verified: true });
    // Open around the test clock, independently of the time when the suite runs.
    await db.query(`insert into shop_hours (shop_id, dow, opens, closes)
      select $1, d, time '00:00', time '00:00' from generate_series(0, 6) d`, [shortShop]);
    await as(customer);
    await one(`select ensure_profile('زبون جديد', '01297010003')`);
    expect(await one(`select shop_public((select slug from shops where id = $1))->'services' as services`, [shortShop]))
      .toEqual({ services: [] });
    const skipped = (await one<{ id: string }>(`select book($1, '[[]]'::jsonb)->'ticket_ids'->>0 as id`, [shortShop]))!.id;
    expect(await one(`select services, duration_min, paid_total from tickets where id = $1`, [skipped]))
      .toEqual({ services: [], duration_min: 30, paid_total: null });
    await db.query(`select cancel($1)`, [skipped]);
    expect(await fails(`select book($1, '[["hair"]]'::jsonb)`, [shortShop])).toMatch(/مش موجودة|ملهاش سعر/);

    await as(barber);
    await one(`select shop_service_configure($1, 'hair', 'قصة جديدة', 88, true, '', null, 45)`, [shortShop]);
    expect(await one(`select shop_public((select slug from shops where id = $1))->'services' as services`, [shortShop]))
      .toEqual({ services: [{ key: 'hair', name: 'قصة جديدة', price: 88, duration_min: 45, category: null }] });
    expect(await one(`select shop_setup_get($1)->>'services' as completed`, [shortShop])).toEqual({ completed: 'true' });
    await as(customer);
    const priced = (await one<{ id: string }>(`select book($1, '[["hair"]]'::jsonb)->>'request_id' as id`, [shortShop]))!.id;
    expect(await fails(`select shop_service_remove($1, 'hair')`, [shortShop])).toMatch(/صاحب المحل/);
    await as(barber);
    await one(`select shop_service_remove($1, 'hair')`, [shortShop]);
    expect(await one(`select services, price, duration_min from tickets where group_id = $1`, [priced]))
      .toEqual({ services: ['hair'], price: 88, duration_min: 45 });
    expect(await one(`select svc_offered($1, 'hair') as offered`, [shortShop])).toEqual({ offered: false });
    await one(`select shop_setup_dismiss($1)`, [shortShop]);
    expect(await one(`select shop_setup_get($1)->>'dismissed' as dismissed`, [shortShop])).toEqual({ dismissed: 'true' });
  });

  it('lets the shop record the service on arrival without adding revenue before an invoice', async () => {
    const guest = (await one<{ id: string }>(`insert into auth.users (id) values (gen_random_uuid()) returning id`))!.id;
    await as(barber);
    await one(`select shop_service_configure($1, 'hair', 'قص', 88, true, '', null, 45)`, [shortShop]);
    await as(guest);
    await one(`select ensure_profile('زبون حجز', '01297010009')`);
    const booking = (await one<{ r: { request_id: string; ticket_ids: string[] } }>(`
      select book($1, '[[]]'::jsonb) as r`, [shortShop]))!.r;
    const [ticket] = booking.ticket_ids;
    expect(await fails(`select shop_choose_arrival_services($1, array['hair'])`, [ticket])).toMatch(/مش مسموح/);
    await as(barber);
    expect(await fails(`select shop_choose_arrival_services($1, array['hair'])`, [ticket])).toMatch(/مش متاح/);
    await one(`select shop_respond($1, true)`, [booking.request_id]);
    expect(await fails(`select shop_choose_arrival_services($1, array['invalid'])`, [ticket])).toMatch(/الخدمة مش متاحة/);
    await one(`select shop_choose_arrival_services($1, array['hair','hair'])`, [ticket]);
    expect(await one(`select services, duration_min, price, paid_total from tickets where id = $1`, [ticket]))
      .toEqual({ services: ['hair'], duration_min: 45, price: 88, paid_total: null });
    await one(`select shop_close_ticket($1, 'done')`, [ticket]);
    expect(await one(`select status, paid_total from tickets where id = $1`, [ticket]))
      .toEqual({ status: 'done', paid_total: null });
    expect(await one(`select shop_report($1, (now() at time zone 'Africa/Cairo')::date, (now() at time zone 'Africa/Cairo')::date)->'income' as income`, [shortShop]))
      .toEqual({ income: 0 });
  });
});

describe('daily customer booking references', () => {
  it('numbers booking groups once, skips active numbers across Cairo days and caps the day at 999', async () => {
    const ids = await db.query<{ id: string }>(`insert into auth.users (id) values (gen_random_uuid()), (gen_random_uuid()) returning id`);
    const [owner, customer] = ids.rows.map((row) => row.id);
    await as(owner);
    const shopId = (await one<{ id: string }>(`select register_owner('صاحب المحل','01094991001','حلاق الأرقام','شبرا',30.07,31.24) as id`))!.id;
    await db.query(`insert into shop_hours (shop_id, dow, opens, closes)
      select $1, d, time '00:00', time '00:00' from generate_series(0, 6) d`, [shopId]);
    await as(ADMIN);
    await one(`select admin_set_verified($1, true)`, [shopId]);
    await as(customer);
    await one(`select ensure_profile('زبون الحجز', '01094991002')`);
    const bookGroup = `select book($1, '[[],[]]'::jsonb, p_request_id => 'daily-reference-once') as result`;
    const first = (await one<{ result: { request_id: string; ticket_ids: string[] } }>(bookGroup, [shopId]))!.result;
    expect((await one(bookGroup, [shopId]))?.result).toEqual(first);
    const cairoDay = `(now() at time zone 'Africa/Cairo')::date`;
    expect(await one(`select array_agg(booking_no order by group_index) as numbers,
      bool_and(booking_day = ${cairoDay}) as cairo, count(distinct id)::int as tickets from tickets where group_id = $1`, [first.request_id]))
      .toEqual({ numbers: [1, 1], cairo: true, tickets: 2 });
    expect(await one(`select my_bookings()->0->>'booking_no' as number`)).toEqual({ number: '1' });
    await as(owner);
    expect(await one(`select shop_requests($1)->0->>'booking_no' as number`, [shopId])).toEqual({ number: '1' });
    expect(await one(`select reserve_booking_number($1, ${cairoDay} + 1) as number`, [shopId])).toEqual({ number: 2 });
    await as(customer);
    await one(`select cancel($1)`, [first.ticket_ids[0]]);
    expect(await one(`select reserve_booking_number($1, ${cairoDay} + 2) as number`, [shopId])).toEqual({ number: 1 });

    await db.query(`update shop_booking_daily_counters set last_no=998 where shop_id=$1 and day=${cairoDay}`, [shopId]);
    const last = (await one<{ id: string }>(`select book($1, '[[]]'::jsonb)->'ticket_ids'->>0 as id`, [shopId]))!.id;
    expect(await one(`select booking_no from tickets where id=$1`, [last])).toEqual({ booking_no: 999 });
    await one(`select cancel($1)`, [last]);
    expect(await fails(`select book($1, '[[]]'::jsonb)`, [shopId])).toMatch(/كل أرقام الحجز المتاحة/);
  });
});

describe('barber choice per booking member', () => {
  it('reserves each member independently and rolls back a conflicting reserved chair', async () => {
    const owner = '00000000-0000-0000-0000-000000009760';
    const customer = '00000000-0000-0000-0000-000000009761';
    await db.query('begin');
    try {
      await db.query('insert into auth.users (id) values ($1), ($2)', [owner, customer]);
      await as(owner);
      const shopId = (await one<{ id: string }>(`select register_owner('سامي','01097600000','صالون الحجز الجماعي','الدقي',30.03,31.21,
        '', array['سامي','كريم'], '{"hair":80,"beard":40}'::jsonb) as id`))!.id;
      const { rows: chairs } = await db.query<{ id: string }>(`select id from chairs where shop_id=$1 order by position`, [shopId]);
      // This test checks chair conflicts, not opening hours. Keep the fixture open all week.
      await db.query(`insert into shop_hours (shop_id, dow, opens, closes)
        select $1, d, time '00:00', time '00:00' from generate_series(0, 6) d
        on conflict (shop_id, dow) do update set opens = excluded.opens, closes = excluded.closes`, [shopId]);
      const appointment = (await one<{ at: string }>(`select now() + interval '2 days' as at`))!.at;
      await as(customer);
      await one(`select ensure_profile('عميل الحجز', '01297610000')`);
      const order = (second: string) => JSON.stringify([
        { services: ['hair'], chair_id: chairs[0].id },
        { services: ['beard'], chair_id: second },
      ]);
      await db.query('savepoint before_conflict');
      expect(await fails(`select book($1, $2, p_at => $3)`, [shopId, order(chairs[0].id), appointment]))
        .toMatch(/الحلاق ده عنده حجز/);
      await db.query('rollback to savepoint before_conflict');
      expect(await one(`select count(*)::int as n from tickets where shop_id=$1`, [shopId])).toEqual({ n: 0 });

      await db.query('savepoint before_wrong_shop');
      expect(await fails(`select book($1, $2)`, [shopId, order('00000000-0000-0000-0000-000000009769')]))
        .toMatch(/الحلاق ده مش في المحل/);
      await db.query('rollback to savepoint before_wrong_shop');

      const group = (await one<{ id: string }>(`select book($1, $2, p_at => $3, p_request_id => 'member-choice')->>'request_id' as id`,
        [shopId, order(chairs[1].id), appointment]))!.id;
      expect(await one(`select book($1, $2, p_at => $3, p_request_id => 'member-choice')->>'request_id' as id`,
        [shopId, order(chairs[1].id), appointment])).toEqual({ id: group });
      const tickets = await db.query(`select services, price, preferred_chair_id from tickets where group_id=$1 order by group_index`, [group]);
      expect(tickets.rows).toEqual([
        { services: ['hair'], price: 80, preferred_chair_id: chairs[0].id },
        { services: ['beard'], price: 40, preferred_chair_id: chairs[1].id },
      ]);
    } finally {
      await db.query('rollback');
    }
  });
});

describe('customer appointment availability', () => {
  it('shows full and closed times, keeps another chair bookable and updates when a booking is cancelled', async () => {
    const ids = await db.query<{ id: string }>(`insert into auth.users (id) values (gen_random_uuid()), (gen_random_uuid()) returning id`);
    const [owner, customer] = ids.rows.map((row) => row.id);
    await as(owner);
    const shopId = (await one<{ id: string }>(`
      select register_owner('صاحب المواعيد', '01094992001', 'حلاق المواعيد', 'شبرا', 30.07, 31.24, '', array['حلاق أول', 'حلاق ثاني'], '{}'::jsonb) as id`))!.id;
    const chair = (await one<{ id: string }>(`select id from chairs where shop_id=$1 order by position limit 1`, [shopId]))!.id;
    await as(ADMIN);
    await one(`select admin_set_verified($1,true)`, [shopId]);
    await as(customer);
    await one(`select ensure_profile('زبون موعد', '01094992002')`);
    const day = `((now() at time zone 'Africa/Cairo')::date + 2)`;
    const at = (hour: string) => `((${day} + time '${hour}') at time zone 'Africa/Cairo')`;
    const slot = (hour: string, worker: string | null) => one(`select value->>'state' as state
      from jsonb_array_elements(shop_customer_slots($1,${day},array[30],array[$2::uuid])->'slots') where (value->>'at')::timestamptz=${at(hour)}`, [shopId, worker]);
    expect(await slot('06:00', null)).toEqual({ state: 'unavailable' });
    expect(await fails(`select book($1, '[[]]'::jsonb, p_at => ${at('06:00')})`, [shopId])).toMatch(/المحل مقفول|خارج مواعيد الحجز/);
    const booked = (await one<{ id: string }>(`select book($1, jsonb_build_array(jsonb_build_object('services','[]'::jsonb,'chair_id',$2::uuid)), p_at => ${at('16:00')})->'ticket_ids'->>0 as id`, [shopId, chair]))!.id;
    expect(await slot('16:00', chair)).toEqual({ state: 'full' });
    expect(await slot('16:00', null)).toEqual({ state: 'available' });
    expect(await one(`select value->>'state' as state from jsonb_array_elements(shop_customer_slots(
      $1,${day},array[30,30],array[null::uuid,null::uuid])->'slots') where (value->>'at')::timestamptz=${at('16:00')}`, [shopId]))
      .toEqual({ state: 'full' });
    await one(`select cancel($1)`, [booked]);
    expect(await slot('16:00', chair)).toEqual({ state: 'available' });
    await as(owner);
    await one(`select shop_special_days_set($1,${day},${day},true)`, [shopId]);
    expect(await slot('16:00', chair)).toEqual({ state: 'unavailable' });
    expect(await one(`select ((shop_customer_slots($1,${day},array[30],array[null::uuid])->>'next')::timestamptz
      at time zone 'Africa/Cairo')::date = ${day} + 1 as next_day`, [shopId])).toEqual({ next_day: true });
  });
});

describe('booking acceptance per effective plan', () => {
  it('reads the current entitlement even with a stale flag, and keeps System booking internal', async () => {
    const owner = '00000000-0000-0000-0000-000000009770';
    const customer = '00000000-0000-0000-0000-000000009771';
    await db.query('begin');
    try {
      await db.query('insert into auth.users (id) values ($1), ($2)', [owner, customer]);
      await as(owner);
      const shopId = (await one<{ id: string }>(`select register_owner('سامي','01097700000','صالون القبول','الدقي',30.03,31.21,
        '', array['سامي'], '{"hair":80}'::jsonb) as id`))!.id;
      await db.query(`insert into shop_hours (shop_id, dow, opens, closes)
        select $1, day, time '00:00', time '00:00' from generate_series(0, 6) day`, [shopId]);
      await as(customer);
      await one(`select ensure_profile('عميل القبول','01297710000')`);
      const choosePlan = (plan: string) => db.query(`update subscriptions set plan=$2, status='active',
        period_end=now()+interval '3 months' where shop_id=$1`, [shopId, plan]);
      const bookStatus = async () => {
        await as(customer);
        const booking = (await one<{ status: string }>(`select book($1, '[["hair"]]')->>'status' as status`, [shopId]))!.status;
        await db.query(`update tickets set status='cancelled' where shop_id=$1 and customer_id=$2`, [shopId, customer]);
        return booking;
      };
      expect(await bookStatus()).toBe('requested');
      await choosePlan('pro');
      await as(owner);
      await db.query(`select shop_set_auto_accept($1,true)`, [shopId]);
      expect(await bookStatus()).toBe('accepted');
      await db.query(`update plans set features=array_remove(features,'auto_accept') where key='pro'`);
      expect(await one(`select auto_accept from shops where id=$1`, [shopId])).toEqual({ auto_accept: true });
      expect(await bookStatus()).toBe('requested');

      await choosePlan('chain');
      await as(owner);
      await db.query(`select shop_set_auto_accept($1,false)`, [shopId]);
      expect(await bookStatus()).toBe('requested');
      await as(owner);
      await db.query(`select shop_set_auto_accept($1,true)`, [shopId]);
      expect(await bookStatus()).toBe('accepted');

      await choosePlan('system');
      expect(await one(`select shop_bookable($1) as bookable`, [shopId])).toEqual({ bookable: false });
      await as(owner);
      expect(await one(`select shop_desk_book($1,'عميل داخل المحل',null,array['hair'])->>'status' as status`, [shopId]))
        .toEqual({ status: 'queued' });
    } finally {
      await db.query('rollback');
    }
  });
});

describe('deferred booking invoices', () => {
  it('completes service without adding income, finds earlier bookings, and records the invoice once', async () => {
    const owner = '00000000-0000-0000-0000-000000009780';
    const customer = '00000000-0000-0000-0000-000000009781';
    await db.query('begin');
    try {
      await db.query('insert into auth.users (id) values ($1), ($2)', [owner, customer]);
      await as(owner);
      const shopId = (await one<{ id: string }>(`select register_owner('سامي','01097800000','صالون الفواتير المؤجلة','الدقي',30.03,31.21,
        '', array['سامي'], '{"hair":80}'::jsonb) as id`))!.id;
      await db.query(`update subscriptions set plan='pro', status='active', period_end=now()+interval '3 months' where shop_id=$1`, [shopId]);
      await db.query(`insert into shop_hours (shop_id, dow, opens, closes)
        select $1, day, time '00:00', time '00:00' from generate_series(0, 6) day`, [shopId]);
      await as(customer);
      await one(`select ensure_profile('عميل الفاتورة','01297810000')`);
      const ticket = (await one<{ id: string }>(`select book($1,'[["hair"]]')->'ticket_ids'->>0 as id`, [shopId]))!.id;
      await as(owner);
      const group = (await one<{ id: string }>(`select group_id as id from tickets where id=$1`, [ticket]))!.id;
      await db.query(`select shop_respond($1, true)`, [group]);

      await db.query(`select shop_close_ticket($1, 'checkout')`, [ticket]);
      expect(await one(`select status, checkout_managed, paid_total, pay_method from tickets where id=$1`, [ticket]))
        .toEqual({ status: 'done', checkout_managed: true, paid_total: null, pay_method: null });
      // decision 9: «خلص والفاتورة بعدين» ends the turn only; no invoice until the desk makes one
      expect(await one(`select count(*)::int as n from receipts where shop_id=$1`, [shopId])).toEqual({ n: 0 });
      const income = () => one(`select (shop_report($1, current_date-2,current_date+1)->>'income')::int as total`, [shopId]);
      expect(await income()).toEqual({ total: 0 });
      await db.query(`update tickets set finished_at=now()-interval '1 day' where id=$1`, [ticket]);
      expect(await one(`select shop_unbilled_history($1)->'rows'->0->>'id' as id`, [shopId])).toEqual({ id: ticket });

      await as(customer);
      await db.query('savepoint no_customer_payment');
      expect(await fails(`select pay($1, 'cash')`, [ticket])).toMatch(/المحل هو اللي هيصدر الفاتورة/);
      await db.query('rollback to savepoint no_customer_payment');
      expect(await one(`select book($1,'[["hair"]]')->>'status' as status`, [shopId])).toEqual({ status: 'requested' });

      await as(owner);
      const sell = () => one(`select pos_sell($1,'checkout-9780','[{"kind":"service","key":"hair"}]'::jsonb,p_ticket=>$2)->>'id' as id`, [shopId,ticket]);
      const invoice = await sell();
      expect(await sell()).toEqual(invoice);
      expect(await one(`select shop_unbilled_history($1)->'rows' as rows`, [shopId])).toEqual({ rows: [] });
      expect(await income()).toEqual({ total: 80 });

      await db.query(`insert into tickets (shop_id, name, source, services, duration_min, price, status, checkout_managed, finished_at)
        select $1,'Deferred fixture','app',array['hair'],30,80,'done',true,now()-interval '7 days'
        from generate_series(1,27)`, [shopId]);
      type Page = { rows: { id: string; at: string }[]; hasMore: boolean };
      const first = (await one<{ page: Page }>(`select shop_unbilled_history($1) as page`, [shopId]))!.page;
      expect(first.rows).toHaveLength(25);
      expect(first.hasMore).toBe(true);
      const last = first.rows.at(-1)!;
      const second = (await one<{ page: Page }>(`select shop_unbilled_history($1,$2,$3) as page`, [shopId,last.at,last.id]))!.page;
      expect(second.rows).toHaveLength(2);
      expect(second.hasMore).toBe(false);
      expect(new Set([...first.rows, ...second.rows].map((row) => row.id)).size).toBe(27);

      await db.query(`select shop_loyalty_config($1, 3, 'percent', 25)`, [shopId]);
      await db.query(`insert into tickets (shop_id, customer_id, name, source, services, duration_min, price, status, finished_at)
        values ($1,$2,'Previous visit','app',array['hair'],30,80,'paid',now()-interval '3 days')`, [shopId, customer]);
      const next = (await one<{ id: string; group_id: string }>(`select id,group_id from tickets where shop_id=$1 and customer_id=$2 and status='requested'`, [shopId, customer]))!;
      await db.query(`select shop_respond($1, true)`, [next.group_id]);
      await db.query(`select shop_close_ticket($1, 'checkout')`, [next.id]);
      expect(await one(`select pay_discount from tickets where id=$1`, [next.id])).toEqual({ pay_discount: 20 });
      await db.query(`select shop_loyalty_config($1, 3, 'percent', 50)`, [shopId]);
      expect(await one(`select (pos_sell($1,'checkout-9781','[{"kind":"service","key":"hair"}]'::jsonb,p_ticket=>$2)->>'total')::int as total`,
        [shopId, next.id])).toEqual({ total: 60 });

      await as(customer);
      await db.query('savepoint no_other_shop_access');
      expect(await fails(`select shop_unbilled_history($1)`, [shopId])).toMatch(/مش مسموح/);
      await db.query('rollback to savepoint no_other_shop_access');
      expect(await one(`select has_function_privilege('anon', 'shop_unbilled_history(uuid,timestamptz,uuid)', 'execute') as allowed`)).toEqual({ allowed: false });
    } finally {
      await db.query('rollback');
    }
  });
});

describe('booking calls and messages', () => {
  const barber = '00000000-0000-0000-0000-000000009510';
  const customer = '00000000-0000-0000-0000-000000009511';
  let shopId: string;
  let group: string;
  let ticket: string;

  it('shows private numbers only through the appropriate accepted booking RPC', async () => {
    await db.query('insert into auth.users (id) values ($1), ($2)', [barber, customer]);
    await as(barber);
    shopId = (await one<{ id: string }>(`select register_owner('حسن','01095100000','صالون الرسايل','الدقي',30.03,31.21) as id`))!.id;
    await one(`select shop_service_configure($1, 'hair', 'قصة', 80, true, '', null, 30)`, [shopId]);   // R9.10: bookings need a priced service
    await as(customer);
    await one(`select ensure_profile('رامي','01295110000')`);
    const booked = (await one<{ r: { request_id: string; ticket_ids: string[] } }>(`select book($1, '[["hair"]]') as r`, [shopId]))!.r;
    group = booked.request_id; ticket = booked.ticket_ids[0];
    expect(await one(`select booking_ticket_info($1)->>'phone' as phone`, [group])).toEqual({ phone: null });
    await as(barber);
    expect(await one(`select (shop_requests($1)->0) ? 'phone' as exposed`, [shopId])).toEqual({ exposed: false });
    await one(`select shop_respond($1,true)`, [group]);
    expect(await one(`select shop_accepted($1)->0->>'phone' as phone`, [shopId])).toEqual({ phone: '01295110000' });
    expect(await one(`select has_column_privilege('authenticated','tickets','phone','select') as exposed`)).toEqual({ exposed: false });
    await as(customer);
    expect(await one(`select booking_ticket_info($1)->>'phone' as phone`, [group])).toEqual({ phone: '01095100000' });
    expect(await fails(`select shop_booking_contact_visible($1,false)`, [shopId])).toMatch(/صاحب المحل/);
    await as(barber); await one(`select shop_booking_contact_visible($1,false)`, [shopId]);
    await as(customer);
    expect(await one(`select booking_ticket_info($1)->>'phone' as phone`, [group])).toEqual({ phone: null });
    await as(C1);
    expect(await one(`select booking_ticket_info($1) as info`, [group])).toEqual({ info: null });
  });

  it('keeps chat between the two sides, tracks unread and honors chat notification settings', async () => {
    await as(C1);
    expect(await fails(`select booking_chat_send($1,'رسالة')`, [group])).toMatch(/مش مسموح/);
    expect(await fails(`select booking_chat_list($1)`, [group])).toMatch(/مش مسموح/);
    expect(await one(`select booking_chat_badges(array[$1::uuid]) as badges`, [group])).toEqual({ badges: {} });
    await as(customer);
    expect(await fails(`select booking_chat_send($1, repeat('س', 1001))`, [group])).toMatch(/١٠٠٠/);
    await one(`select booking_chat_send($1,'أهلًا')`, [group]);
    expect(await one(`select count(*)::int as n from notifications where user_id=$1 and title='رسالة جديدة من رامي 💬'`, [barber])).toEqual({ n: 1 });
    await as(barber);
    expect(await one(`select booking_chat_badges(array[$1::uuid]) as badges`, [group])).toEqual({ badges: { [group]: 1 } });
    expect(await one(`select m->>'body' as body from jsonb_array_elements(booking_chat_list($1)) m where m->>'kind'='text'`, [group])).toEqual({ body: 'أهلًا' });
    expect(await one(`select booking_chat_badges(array[$1::uuid]) as badges`, [group])).toEqual({ badges: { [group]: 0 } });
    await as(customer); await one(`select settings_save('{"notify":{"chat":false}}'::jsonb)`);
    await as(barber); await one(`select booking_chat_send($1,'أهلًا بيك')`, [group]);
    expect(await one(`select count(*)::int as n from notifications where user_id=$1 and title like 'رسالة جديدة من%'`, [customer])).toEqual({ n: 0 });
    await as(customer);
    expect(await one(`select count(*)::int as n from jsonb_array_elements(booking_chat_list($1)) m where m->>'kind'='text'`, [group])).toEqual({ n: 2 });
  });

  it('limits each sender and closes the conversation 24 hours after a booking ends', async () => {
    await as(customer);
    await db.query(`insert into booking_messages (group_id, sender, staff, body)
      select $1,$2,false,'رسالة' from generate_series(1,29)`, [group, customer]);
    expect(await fails(`select booking_chat_send($1,'زيادة')`, [group])).toMatch(/رسايل كتير/);
    await as(barber); await one(`select shop_close_ticket($1,'done')`, [ticket]);
    expect(await one(`select booking_ticket_info($1)->>'chat_open' as open`, [group])).toEqual({ open: 'true' });
    expect(await one(`select shop_recent_booking_chats($1)->0->>'id' as id`, [shopId])).toEqual({ id: group });
    await db.query(`update tickets set chat_closed_at=now()-interval '25 hours' where id=$1`, [ticket]);
    expect(await one(`select shop_recent_booking_chats($1) as chats`, [shopId])).toEqual({ chats: [] });
    expect(await fails(`select booking_chat_list($1)`, [group])).toBeNull();   // the history stays readable
    await as(customer);
    expect(await fails(`select booking_chat_send($1,'بعد القفل')`, [group])).toMatch(/اتقفلت/);
  });

  it('filters abuse, limits reporting to participants, and applies admin removal and blocking', async () => {
    await db.query('update tickets set chat_closed_at = now() where id = $1', [ticket]);
    await db.query("update booking_messages set created_at = now() - interval '11 minutes' where group_id = $1", [group]);
    await as(barber);
    expect(await fails(`select booking_chat_send($1, 'يا قحبة!')`, [group])).toMatch(/كلام مسيء/);
    const { id } = (await one<{ id: number }>(`select booking_chat_send($1, 'رسالة محتاجة مراجعة') as id`, [group]))!;
    await as(C1);
    expect(await fails(`select safety_action('booking', $1)`, [String(id)])).toMatch(/مش مسموح/);
    expect(await fails('select admin_safety_reports()')).toMatch(/مش مسموح/);
    await as(customer);
    await one(`select safety_action('booking', $1)`, [String(id)]);
    await one(`select safety_action('booking', $1)`, [String(id)]);
    await as(ADMIN);
    const { reports } = (await one<{ reports: { id: number; body: string }[] }>('select admin_safety_reports() as reports'))!;
    expect(reports).toHaveLength(1);
    expect(reports[0].body).toBe('رسالة محتاجة مراجعة');
    await one('select admin_safety_resolve($1, true)', [reports[0].id]);
    await as(customer);
    expect((await one<{ messages: { id: number }[] }>('select booking_chat_list($1) as messages', [group]))!.messages
      .some((message) => String(message.id) === String(id))).toBe(false);
    await one(`select safety_action('booking', $1, true)`, [String(id)]);
    expect(await fails(`select booking_chat_send($1, 'اختبار الحظر')`, [group])).toMatch(/المراسلة بين الحسابين متوقفة/);
    await as(barber);
    expect(await fails(`select booking_chat_send($1, 'اختبار الحظر')`, [group])).toMatch(/المراسلة بين الحسابين متوقفة/);
  });

  it('accepts a single deletion request per barber and makes it visible to administration', async () => {
    await as(customer);
    expect(await fails('select account_deletion_request(true)')).toMatch(/لحساب الحلاق/);
    await as(barber);
    expect(await one('select account_deletion_request() as requested')).toEqual({ requested: null });
    const submitted = await one('select account_deletion_request(true) as requested');
    expect(submitted?.requested).toBeTruthy();
    expect(await one('select account_deletion_request(true) as requested')).toEqual(submitted);
    expect(await fails('select admin_deletion_requests()')).toMatch(/مش مسموح/);
    await as(ADMIN);
    expect(await one(`select admin_deletion_requests()->0->>'id' as id`)).toEqual({ id: barber });
    expect(await one(`select admin_accounts($1)->0->>'id' as id`, [barber])).toEqual({ id: barber });
    expect(await one(`select has_table_privilege('authenticated','account_deletion_requests','select') as exposed`)).toEqual({ exposed: false });
    expect(await one(`select has_column_privilege('anon','reviews','comment','select') as comment,
      has_column_privilege('authenticated','reviews','reply','select') as reply,
      has_column_privilege('authenticated','reviews','ticket_id','select') as ticket`))
      .toEqual({ comment: false, reply: false, ticket: true });
  });
});

describe('booking turn alerts', () => {
  const barber = '00000000-0000-0000-0000-000000009520';
  const first = '00000000-0000-0000-0000-000000009521';
  const second = '00000000-0000-0000-0000-000000009522';
  const appointment = '00000000-0000-0000-0000-000000009523';
  const systemCustomer = '00000000-0000-0000-0000-000000009524';
  const notices = (user: string, title: string) => one(`select count(*)::int as n from notifications where user_id=$1 and title=$2`, [user, title]);

  beforeAll(async () => {
    for (const uid of [barber, first, second, appointment, systemCustomer]) {
      await db.query(`insert into auth.users (id) values ($1)`, [uid]);
      await as(uid);
      await one(`select ensure_profile('اسم تجريبي', $1)`, [`01000009${uid.slice(-3)}`]);
    }
  });

  const request = async (user: string, id: string, scheduled = false) => {
    await as(user);
    const result = (await one<{ r: { request_id: string; ticket_ids: string[] } }>(`select book($1,'[["hair"]]', p_at =>
      case when $2 then (date_trunc('day', now() at time zone 'Africa/Cairo') + interval '1 day 12 hours') at time zone 'Africa/Cairo' end) as r`, [id, scheduled]))!.r;
    await as(barber); await one(`select shop_respond($1,true)`, [result.request_id]);
    return result.ticket_ids[0];
  };

  it('calls the simple shop’s next customers and sends the near alert once with one ahead', async () => {
    await as(barber);
    const id = (await one<{ id: string }>(`select register_owner('حسن','01095100000','صالون الدور','الدقي',30.03,31.21) as id`))!.id;
    await one(`select shop_service_configure($1, 'hair', 'قصة', 80, true, '', null, 30)`, [id]);   // R9.10: bookings need a priced service
    const lead = await request(first, id);
    const next = await request(second, id);
    expect(await notices(second, 'دورك قرّب')).toEqual({ n: 1 });
    await one(`select refresh_shop_counts($1)`, [id]);
    expect(await notices(second, 'دورك قرّب')).toEqual({ n: 1 });
    await as(first);
    expect(await fails(`select shop_call_simple($1)`, [lead])).toMatch(/مش مسموح/);
    await as(barber);
    await one(`select shop_call_simple($1)`, [lead]);
    await one(`select shop_call_simple($1)`, [lead]);
    expect(await notices(first, 'دورك جه!')).toEqual({ n: 1 });
    await as(second); await one(`select settings_save('{"notify":{"turn":false}}'::jsonb)`);
    await as(barber); await one(`select shop_call_simple($1)`, [next]);
    expect(await notices(second, 'دورك جه!')).toEqual({ n: 0 });
  });

  it('alerts on manual start-next and when a system appointment joins the queue', async () => {
    await as(barber);
    const id = (await one<{ id: string }>(`select register_owner('حسن','01095100000','صالون المواعيد والدور','الدقي',30.03,31.21) as id`))!.id;
    await db.query(`update subscriptions set trial_ends_at = now() + interval '7 days' where shop_id = $1`, [id]);   // the owner's second shop has no free period
    await one(`select shop_service_configure($1, 'hair', 'قصة', 80, true, '', null, 30)`, [id]);   // R9.10: bookings need a priced service
    await one(`select shop_choose_tier($1,'pro')`, [id]);
    await one(`select shop_update($1,p_auto_advance=>false)`, [id]);
    const chair = (await one<{ id: string }>(`select id from chairs where shop_id=$1`, [id]))!.id;
    const walk = await request(systemCustomer, id);
    await one(`select shop_start_next($1)`, [chair]);
    expect(await notices(systemCustomer, 'دورك جه!')).toEqual({ n: 1 });
    await one(`select shop_close_ticket($1,'done')`, [walk]);
    const booked = await request(appointment, id, true);
    await one(`select shop_update($1,p_auto_advance=>true)`, [id]);
    await db.query(`update tickets set scheduled_at=now()+interval '10 minutes' where id=$1`, [booked]);
    await one('select requests_tick()');
    expect(await notices(appointment, 'دورك جه!')).toEqual({ n: 1 });
  });
});

describe('loyalty starts enabled', () => {
  it('enables loyalty for a new shop and lets only the owner turn it off', async () => {
    const owner = '00000000-0000-0000-0000-000000009530';
    await db.query('insert into auth.users (id) values ($1)', [owner]);
    await as(owner);
    const id = (await one<{ id: string }>(`select register_owner('رامي','01095300000','صالون الولاء','الدقي',30,31) as id`))!.id;
    expect(await one(`select loyalty10 as on from shops where id=$1`, [id])).toEqual({ on: true });
    await as(C1);
    expect(await fails(`select shop_set_loyalty($1,false)`, [id])).toMatch(/صاحب المحل/);
    await as(owner);
    await one(`select shop_set_loyalty($1,false)`, [id]);
    expect(await one(`select loyalty10 as on from shops where id=$1`, [id])).toEqual({ on: false });
  });

  it('stamps completed visits before payment and saves the tenth reward through cashier checkout', async () => {
    const owner = '00000000-0000-0000-0000-000000009531', customer = '00000000-0000-0000-0000-000000009532';
    await db.query('insert into auth.users (id) values ($1),($2)', [owner, customer]);
    await as(owner);
    const id = (await one<{ id: string }>(`select register_owner('رامي','01095310000','صالون أختام الولاء','الدقي',30,31,'',array['رامي'],'{"hair":80}'::jsonb) as id`))!.id;
    await one(`select shop_choose_tier($1,'pro')`, [id]);
    await one(`select shop_update($1,p_auto_advance=>false)`, [id]);
    const chair = (await one<{ id: string }>(`select id from chairs where shop_id=$1`, [id]))!.id;
    await as(customer); await one(`select ensure_profile('زبون الولاء','01095320000')`);
    await db.query(`insert into tickets(shop_id, customer_id, name, source, services, price, duration_min, status, finished_at)
      select $1, $2, 'زبون الولاء', 'app', array['hair'], 80, 30, case when i=1 then 'done' else 'paid' end, now()-interval '1 day'
      from generate_series(1,9) i`, [id, customer]);
    expect(await one(`select shop_loyalty($1) as status, my_loyalty()->0->>'stamps' as stamps`, [id]))
      .toMatchObject({ status: { stamps: 9, free_next: true, every: 10 }, stamps: '9' });
    await db.query(`update tickets set status='paid' where shop_id=$1 and status='done'`, [id]);
    const booking = (await one<{ b: { request_id: string; ticket_ids: string[] } }>(`select book($1,'[["hair"]]') as b`, [id]))!.b;
    await as(owner);
    await one(`select shop_respond($1,true)`, [booking.request_id]);
    expect(await one(`select shop_accepted($1)->0->>'free_visit' as free`, [id])).toEqual({ free: 'true' });
    await one(`select shop_start_next($1)`, [chair]);
    await one(`select shop_arrived($1)`, [chair]);
    await one(`select shop_finish($1)`, [chair]);
    expect(await one(`select status, pay_discount, loyalty_reward from tickets where id=$1`, [booking.ticket_ids[0]]))
      .toEqual({ status: 'done', pay_discount: 80, loyalty_reward: true });
    expect(await one(`select (pos_sell($1,'loyalty-test-001','[{"kind":"service","key":"hair"}]',p_ticket=>$2)->>'total')::int as total`, [id, booking.ticket_ids[0]])).toEqual({ total: 0 });
    await as(customer);
    expect(await one(`select shop_loyalty($1) as status`, [id])).toMatchObject({ status: { stamps: 0, free_next: false } });
  });

  it('the owner sets the number of visits and the gift: percent, amount or free first service (R13.4)', async () => {
    const owner = '00000000-0000-0000-0000-000000009541', customer = '00000000-0000-0000-0000-000000009542';
    await db.query('insert into auth.users (id) values ($1),($2)', [owner, customer]);
    await as(owner);
    const id = (await one<{ id: string }>(`select register_owner('سامي','01095410000','صالون الهدايا','الدقي',30,31,'',array['سامي'],'{"hair":80}'::jsonb) as id`))!.id;
    await one(`select shop_choose_tier($1,'pro')`, [id]);
    await one(`select shop_update($1,p_auto_advance=>false)`, [id]);
    expect(await fails(`select shop_loyalty_config($1, 2, 'free_service', 0)`, [id])).toMatch(/من 3 لـ 30/);
    expect(await fails(`select shop_loyalty_config($1, 5, 'gold', 0)`, [id])).toMatch(/نوع الهدية/);
    expect(await fails(`select shop_loyalty_config($1, 5, 'percent', 120)`, [id])).toMatch(/نسبة الخصم/);
    expect(await fails(`select shop_loyalty_config($1, 5, 'amount', 0)`, [id])).toMatch(/مبلغ الخصم/);
    await as(C1);
    expect(await fails(`select shop_loyalty_config($1, 5, 'free_service', 0)`, [id])).toMatch(/صاحب المحل/);
    await as(owner);
    expect((await one<{ c: unknown }>(`select shop_loyalty_config($1, 3, 'percent', 50) as c`, [id]))!.c).toEqual({ every: 3, reward: 'percent', value: 50 });
    const chair = (await one<{ id: string }>(`select id from chairs where shop_id=$1`, [id]))!.id;
    await as(customer); await one(`select ensure_profile('زبون الهدية','01095420000')`);
    await db.query(`insert into tickets(shop_id, customer_id, name, source, services, price, duration_min, status, finished_at)
      select $1, $2, 'زبون الهدية', 'app', array['hair'], 80, 30, 'paid', now()-interval '1 day' from generate_series(1,2)`, [id, customer]);
    expect(await one(`select shop_loyalty($1) as l`, [id])).toEqual({ l: { stamps: 2, free_next: true, every: 3, reward: 'percent', value: 50 } });
    const booking = (await one<{ b: { request_id: string; ticket_ids: string[] } }>(`select book($1,'[["hair"]]') as b`, [id]))!.b;
    await as(owner);
    await one(`select shop_respond($1,true)`, [booking.request_id]);
    await one(`select shop_start_next($1)`, [chair]);
    await one(`select shop_arrived($1)`, [chair]);
    await one(`select shop_finish($1)`, [chair]);
    expect(await one(`select pay_discount, loyalty_reward from tickets where id=$1`, [booking.ticket_ids[0]]))
      .toEqual({ pay_discount: 40, loyalty_reward: true });
    expect(await one(`select (pos_sell($1,'loyalty-pct-0001','[{"kind":"service","key":"hair"}]',p_ticket=>$2)->>'total')::int as total`, [id, booking.ticket_ids[0]])).toEqual({ total: 40 });
    // a fixed amount is capped at the service price
    await one(`select shop_loyalty_config($1, 3, 'amount', 500)`, [id]);
    expect(await one(`select loyalty_gift($1, 80) as g`, [id])).toEqual({ g: 80 });
    await one(`select shop_loyalty_config($1, 3, 'amount', 30)`, [id]);
    expect(await one(`select loyalty_gift($1, 80) as g`, [id])).toEqual({ g: 30 });
    await one(`select shop_loyalty_config($1, 3, 'free_service', 99)`, [id]);
    expect(await one(`select loyalty_value as v from shops where id=$1`, [id])).toEqual({ v: 0 });
    await as(customer);
    expect(await one(`select shop_loyalty($1) as l`, [id])).toMatchObject({ l: { stamps: 0, free_next: false } });
  });
});

describe('automatic shop approval', () => {
  const owner = '00000000-0000-0000-0000-000000009601';
  const other = '00000000-0000-0000-0000-000000009602';
  let valid: string;
  const legacy = async (name: string, phone: string, lat: number, lng: number) =>
    (await one<{ id: string }>(`select register_owner('سمير', $1, $2, '', $3, $4, '', array['سمير'], '{}'::jsonb) as id`, [phone, name, lat, lng]))!.id;
  const status = (id: string) => one(`select is_verified, shop_approval_issue(s) as issue from shops s where id = $1`, [id]);

  it('reserves approval internals and the contact RPC for the intended database roles', async () => {
    expect(await one(`select has_function_privilege('anon', 'shop_approval_info(uuid)', 'execute') as anon_info,
      has_function_privilege('authenticated', 'shop_approval_info(uuid)', 'execute') as signed_in_info,
      has_function_privilege('authenticated', 'shop_approval_issue(shops)', 'execute') as internal_issue`))
      .toEqual({ anon_info: false, signed_in_info: true, internal_issue: false });
  });

  it('starts the free period at automatic approval using just name, location and contact', async () => {
    await db.query('insert into auth.users values ($1), ($2)', [owner, other]);
    await as(owner);
    valid = (await one<{ id: string }>(`select register_owner('سمير', '01096010000', 'صالون سمير', 'المعادي', 29.96, 31.25) as id`))!.id;
    expect(await status(valid)).toEqual({ is_verified: true, issue: null });
    expect(await one(`select trial_ends_at >= now() + interval '6 days 23 hours' as week from subscriptions where shop_id = $1`, [valid])).toEqual({ week: true });
    expect(await one(`select count(*)::int as n from shop_services where shop_id = $1`, [valid])).toEqual({ n: 0 });
  });

  it('explains each missing detail and approves after it is corrected', async () => {
    await as(other);
    const missingName = await legacy('١٢٣٤', '', 30.03, 31.21);
    // an owner who opened a shop before phones were required (has_linked_phone): no number anywhere
    await db.query(`update profiles set phone = '' where id = $1`, [other]);
    expect(await status(missingName)).toEqual({ is_verified: false, issue: 'name' });
    await one(`select shop_edit($1, 'صالون في الدقي')`, [missingName]);
    expect(await status(missingName)).toEqual({ is_verified: false, issue: 'phone' });
    await one(`select shop_set_contact_location($1, '01196020000', 30.03, 31.21)`, [missingName]);
    expect(await status(missingName)).toEqual({ is_verified: true, issue: null });
    const badLocation = await legacy('صالون بره مصر', '01196020001', 35, 40);
    expect(await status(badLocation)).toEqual({ is_verified: false, issue: 'location' });
    expect(await fails(`select shop_set_contact_location($1, '01196020001', 35, 40)`, [badLocation])).toMatch(/مصر/);
  });

  it('rejects a duplicate near the first shop for the same owner only', async () => {
    await as(owner);
    expect(await fails(`select register_owner('سمير', '01096010000', 'صالون  سمير', '', 29.9602, 31.2501)`)).toMatch(/عدّل المحل الأول/);
    expect(await status(await legacy('صالون سمير', '01096010000', 29.97, 31.25))).toEqual({ is_verified: true, issue: null });
    await as(other);
    expect(await status(await legacy('صالون سمير', '01196020001', 29.96, 31.25))).toEqual({ is_verified: true, issue: null });
    expect(await fails(`select shop_approval_info($1)`, [valid])).toMatch(/صاحب المحل/);
  });

  it('respects the admin suspension and permanently deleted shops', async () => {
    await as(ADMIN);
    await one(`select admin_set_verified($1, false)`, [valid]);
    await as(owner);
    await one(`select shop_edit($1, 'صالون سمير الجديد')`, [valid]);
    expect(await status(valid)).toEqual({ is_verified: false, issue: 'held' });
    await as(ADMIN);
    await db.query(`update shops set is_verified = false, deleted_at = now() where id = $1`, [valid]);
    await db.query(`update shops set name = 'صالون سمير' where id = $1`, [valid]);
    expect((await status(valid))?.is_verified).toBe(false);
    expect(await fails(`select admin_set_verified($1, true)`, [valid])).toMatch(/اتمسح/);
  });
});

/** Book as a customer; returns the request id (the group). */
async function request(uid: string, members: string, key?: string) {
  await as(uid);
  const r = (await one<{ r: { request_id: string; ticket_ids: string[]; status: string } }>(
    `select book($1, $2::jsonb, null, 'walk', 10, $3) as r`, [shop, members, key ?? null]))!.r;
  return r;
}
async function respond(req: string, accept: boolean, reason = '') {
  await as(OWNER);
  return (await one<{ r: { status: string; numbers?: number[] } }>(`select shop_respond($1, $2, $3) as r`, [req, accept, reason]))!.r;
}

describe('database: booking requests', () => {
  it('a booking waits for the barber: no number, no queue place, nothing counted', async () => {
    await clearQueue(); await setUsed(0);
    const r = await request(C1, '[["hair","beard"],["kids"]]');
    expect(r.status).toBe('requested');
    const tk = await one<{ n: number; nos: number; pos: number }>(
      `select count(*)::int as n, count(no)::int as nos, count(queue_pos)::int as pos from tickets where group_id = $1 and status = 'requested'`, [r.request_id]);
    expect(tk).toEqual({ n: 2, nos: 0, pos: 0 });
    expect(await used()).toBe(0);
    // the barber was told
    expect((await one<{ n: number }>(`select count(*)::int as n from notifications where user_id = $1 and title = 'طلب حجز جديد'`, [OWNER]))!.n).toBeGreaterThan(0);
    // nobody but the shop's staff can answer it
    await as(C2);
    expect(await fails(`select shop_respond($1, true)`, [r.request_id])).not.toBeNull();
    await as(OWNER);
    const list = (await one<{ r: { people: number }[] }>(`select shop_requests($1) as r`, [shop]))!.r;
    expect(list[0].people).toBe(2);
  });

  it('on acceptance the whole group gets numbers and places together, counted once; answering again does nothing', async () => {
    const req = (await one<{ g: string }>(`select group_id as g from tickets where shop_id = $1 and status = 'requested' limit 1`, [shop]))!.g;
    const a = await respond(req, true);
    expect(a.status).toBe('accepted');
    expect(a.numbers).toHaveLength(2);
    expect(await used()).toBe(2);
    expect((await one<{ n: number }>(`select count(*)::int as n from tickets where group_id = $1 and status in ('queued','called','serving') and no is not null and queue_pos is not null`, [req]))!.n).toBe(2);
    expect((await respond(req, true)).status).toBe('done');
    expect(await used()).toBe(2);
    expect((await one<{ n: number }>(`select count(*)::int as n from notifications where user_id = $1 and title = 'المحل قبل حجزك'`, [C1]))!.n).toBe(1);
  });

  it('a rejected request issues nothing and tells the customer why', async () => {
    await clearQueue(); await setUsed(0);
    const r = await request(C2, '[["hair"]]');
    expect((await respond(r.request_id, false, 'المحل زحمة')).status).toBe('rejected');
    expect(await one(`select status, no from tickets where id = $1`, [r.ticket_ids[0]])).toEqual({ status: 'rejected', no: null });
    expect(await used()).toBe(0);
    expect((await one<{ n: number }>(`select count(*)::int as n from notifications where user_id = $1 and body like '%المحل زحمة%'`, [C2]))!.n).toBe(1);
  });

  it('a request nobody answers closes after 10 minutes; the customer can withdraw one', async () => {
    await clearQueue();
    const r = await request(C3, '[["beard"]]');
    await db.query(`update tickets set requested_at = now() - interval '11 minutes' where group_id = $1`, [r.request_id]);
    expect(await one(`select requests_tick() as n`)).toEqual({ n: 1 });
    expect(await one(`select status from tickets where id = $1`, [r.ticket_ids[0]])).toEqual({ status: 'expired' });
    const r2 = await request(C3, '[["beard"]]');
    await db.query(`select cancel($1)`, [r2.ticket_ids[0]]);
    expect(await one(`select status from tickets where id = $1`, [r2.ticket_ids[0]])).toEqual({ status: 'cancelled' });
  });

  it('a retried booking (same request id) creates one request', async () => {
    await clearQueue();
    const a = await request(C1, '[["hair"]]', 'req-00000099');
    const b = await request(C1, '[["hair"]]', 'req-00000099');
    expect(b).toEqual(a);
    expect((await one<{ n: number }>(`select count(*)::int as n from tickets where group_id = $1`, [a.request_id]))!.n).toBe(1);
  });
});

describe('database: ticket limit', () => {
  it('counts a QR ticket once; a walk-in the shop adds itself never counts (R10.16)', async () => {
    await clearQueue(); await setUsed(0);
    await as(OWNER); await db.query(`select shop_add_walk_in($1, array['hair'])`, [shop]);
    await as(null); await db.query(`select join_qr($1, 'زبون الباب', null, 'beard')`, [shop]);
    expect(await used()).toBe(1);
  });

  it('an accepted ticket that is cancelled stays counted', async () => {
    await clearQueue(); await setUsed(0);
    const r = await request(C2, '[["hair"]]');
    await respond(r.request_id, true);
    await as(C2); await db.query(`select cancel($1)`, [r.ticket_ids[0]]);
    expect(await used()).toBe(1);
  });

  it('a group that does not fit the plan cannot be accepted, and nothing is issued; current turns keep moving', async () => {
    await clearQueue();
    await as(OWNER); await db.query(`select shop_add_walk_in($1, array['hair'])`, [shop]);
    await setUsed(1998);
    const big = await request(C3, '[["hair"],["hair"],["kids"]]');
    await as(OWNER);
    expect(await fails(`select shop_respond($1, true)`, [big.request_id])).toMatch(/باقتك/);
    expect((await one<{ n: number }>(`select count(*)::int as n from tickets where group_id = $1 and no is not null`, [big.request_id]))!.n).toBe(0);
    expect(await used()).toBe(1998);
    await as(C3); await db.query(`select cancel($1)`, [big.ticket_ids[0]]);
    const ok2 = await request(C3, '[["hair"],["kids"]]');
    expect((await respond(ok2.request_id, true)).numbers).toHaveLength(2);
    expect(await used()).toBe(2000);
    await as(OWNER);
    expect(await fails(`select shop_add_walk_in($1, array['hair'])`, [shop])).toBeNull();   // manual, never counted (R10.16)
    await as(null);
    expect(await fails(`select join_qr($1, 'زبون', null, 'hair')`, [shop])).toMatch(/مش بياخد/);
    await as(OWNER);
    await db.query(`select shop_finish($1)`, [chair0]).catch(() => {});
    expect((await one<{ n: number }>(`select count(*)::int as n from tickets where shop_id = $1 and status in ('called','serving')`, [shop]))!.n).toBeGreaterThan(0);
  });

  it('warns the owner at 80%', async () => {
    await clearQueue(); await setUsed(1599);
    await as(null); await db.query(`select join_qr($1, 'زبون الباب', null, 'hair')`, [shop]);
    expect((await one<{ n: number }>(`select count(*)::int as n from notifications where user_id = $1 and title like '%80%%'`, [OWNER]))!.n).toBe(1);
  });
});

describe('database: shop tiers', () => {
  const T_OWNER = '00000000-0000-0000-0000-0000000000e1';
  const T_C1 = '00000000-0000-0000-0000-0000000000e2';
  const T_C2 = '00000000-0000-0000-0000-0000000000e3';
  let small = '';

  it('a new shop is «محل بسيط» (tier 3, 500 a month) and cannot auto-accept', async () => {
    for (const id of [T_OWNER, T_C1, T_C2]) await db.query('insert into auth.users values ($1)', [id]);
    await as(T_C1); await one(`select ensure_profile('حسن', '01044444441')`);
    await as(T_C2); await one(`select ensure_profile('علي', '01044444442')`);
    await as(T_OWNER);
    small = (await one<{ id: string }>(
      `select register_owner('رضا', '01044444440', 'حلاق رضا', 'شبرا', 30.07, 31.24, '', array['رضا'], '{"hair":60}'::jsonb) as id`))!.id;
    const [m] = (await one<{ m: { mode: string; tier: number; limit: number; auto_accept: boolean }[] }>(`select my_shops() as m`))!.m;
    expect([m.mode, m.tier, m.limit, m.auto_accept]).toEqual(['simple', 3, 500, false]);
    expect(await fails(`select shop_set_auto_accept($1, true)`, [small])).toMatch(/الاحترافي/);
    expect(await fails(`select shop_choose_tier($1, 'salon')`, [small])).toMatch(/مش موجودة/);
    await as(ADMIN); await db.query(`select admin_set_verified($1, true)`, [small]);
  });

  it('simple tier: accept, see the phone, then close it as done (paid at the shop)', async () => {
    await as(T_C1);
    const r = (await one<{ r: { request_id: string; status: string } }>(`select book($1, '[["hair"]]'::jsonb) as r`, [small]))!.r;
    expect(r.status).toBe('requested');
    await as(T_OWNER);
    await db.query(`select shop_respond($1, true)`, [r.request_id]);
    const acc = (await one<{ a: { id: string; phone: string; status: string }[] }>(`select shop_accepted($1) as a`, [small]))!.a;
    expect(acc).toHaveLength(1);
    expect([acc[0].phone, acc[0].status]).toEqual(['01044444441', 'queued']);   // stays in the list; no chair timers
    await as(T_C1); expect(await fails(`select shop_close_ticket($1, 'done')`, [acc[0].id])).toMatch(/.+/);
    await as(T_OWNER); await db.query(`select shop_close_ticket($1, 'done')`, [acc[0].id]);
    expect(await one(`select status, paid_total from tickets where id = $1`, [acc[0].id])).toEqual({ status: 'paid', paid_total: 60 });
    expect((await one<{ a: unknown[] }>(`select shop_accepted($1) as a`, [small]))!.a).toHaveLength(0);
  });

  it('system tier with auto-accept: the booking gets its number at once', async () => {
    await as(T_OWNER);
    await db.query(`select shop_choose_tier($1, 'pro')`, [small]);
    await db.query(`select shop_set_auto_accept($1, true)`, [small]);
    await as(T_C2);
    const r = (await one<{ r: { status: string; numbers: number[] } }>(`select book($1, '[["hair"],["hair"]]'::jsonb) as r`, [small]))!.r;
    expect(r.status).toBe('accepted');
    expect(r.numbers).toHaveLength(2);
    // turned off again: back to confirm-first
    await as(T_OWNER); await db.query(`select shop_set_auto_accept($1, false)`, [small]);
    expect(await one(`select auto_accept from shops where id = $1`, [small])).toEqual({ auto_accept: false });
  });
  it('barber at home: offers, choosing one, then a private chat', async () => {
    const H = '00000000-0000-0000-0000-0000000000f1';
    await db.query('insert into auth.users values ($1)', [H]);
    await as(H); await one(`select ensure_profile('منى', '01055555551')`);
    await as(T_OWNER); await db.query(`select shop_set_home($1, true, 10)`, [small]);
    await as(H);
    const near = (await one<{ id: string }>(`select home_request_create('شبرا', 'شارع 5 عمارة 3', 30.071, 31.241, 'child', 1, array['kids'], now() + interval '2 hours', 'ابني 6 سنين') as id`))!.id;
    const far = (await one<{ id: string }>(`select home_request_create('أسوان', 'الكورنيش', 24.09, 32.9, 'adult', 1, array['hair'], now() + interval '2 hours') as id`))!.id;
    expect(await fails(`select home_request_create('شبرا', '', 30.07, 31.24, 'adult', 1, array['hair'], now() + interval '5 minutes')`)).toMatch(/نص ساعة/);

    await as(T_OWNER);
    let list = (await one<{ l: { id: string; address: string | null; phone: string | null }[] }>(`select home_shop_requests($1) as l`, [small]))!.l;
    expect(list.map((x) => x.id)).toEqual([near]);                // the far one is out of range
    expect([list[0].address, list[0].phone]).toEqual([null, null]); // hidden until chosen
    expect(await fails(`select home_offer($1, $2, 150)`, [far, small])).toMatch(/البيوت/);
    const offer = (await one<{ id: string }>(`select home_offer($1, $2, 150, 'معايا كل الأدوات') as id`, [near, small]))!.id;

    expect(await fails(`select home_messages_list($1)`, [near])).toMatch(/الشات/);
    await as(T_C1); expect(await fails(`select home_choose($1)`, [offer])).toMatch(/مش مسموح/);
    await as(H);
    const mine = (await one<{ r: { offers: { price: number; phone: string | null }[] }[] }>(`select home_my_requests() as r`))!.r;
    expect(mine.find((x) => x.offers.length)!.offers[0]).toMatchObject({ price: 150, phone: null });
    await db.query(`select home_choose($1)`, [offer]);
    await db.query(`select home_send($1, 'العمارة جنب الصيدلية')`, [near]);

    await as(T_OWNER);
    list = (await one<{ l: { id: string; address: string | null; phone: string | null; status: string }[] }>(`select home_shop_requests($1) as l`, [small]))!.l;
    expect(list.find((x) => x.id === near)).toMatchObject({ status: 'booked', address: 'شارع 5 عمارة 3', phone: '01055555551' });
    const msgs = (await one<{ m: { mine: boolean; body: string }[] }>(`select home_messages_list($1) as m`, [near]))!.m;
    expect(msgs).toEqual([expect.objectContaining({ mine: false, body: 'العمارة جنب الصيدلية' })]);
    await db.query(`select home_send($1, 'تمام، جاي في الميعاد')`, [near]);
    await as(T_C2); expect(await fails(`select home_messages_list($1)`, [near])).toMatch(/الشات/);
    await as(H);
    expect((await one<{ m: unknown[] }>(`select home_messages_list($1) as m`, [near]))!.m).toHaveLength(2);
  });
  it('appointment: pick a day and time, barber confirms, it joins the queue 15 minutes before', async () => {
    const A = '00000000-0000-0000-0000-0000000000f2';
    await db.query('insert into auth.users values ($1)', [A]);
    await as(A); await one(`select ensure_profile('سامي', '01055555552')`);
    await as(T_OWNER); await db.query(`select shop_set_auto_accept($1, false)`, [small]);
    const tomorrow = `(((now() at time zone 'Africa/Cairo')::date + 1) + time '15:00') at time zone 'Africa/Cairo'`;   // inside default hours, whatever the time now
    // the shop has 1 chair: one person fills a slot
    const slots = (await one<{ s: { at: string; free: number }[] }>(`select shop_slots($1, (now() + interval '1 day')::date) as s`, [small]))!.s;
    expect(slots.length).toBeGreaterThan(0);
    await as(A);
    expect(await fails(`select book($1, '[["hair"]]'::jsonb, null, 'walk', 10, null, now() + interval '5 minutes')`, [small])).toMatch(/بعد 30 دقيقة/);
    const r = (await one<{ r: { request_id: string; ticket_ids: string[]; status: string } }>(
      `select book($1, '[["hair"]]'::jsonb, null, 'walk', 10, null, ${tomorrow}) as r`, [small]))!.r;
    expect(r.status).toBe('requested');
    await as(T_C1);
    expect(await fails(`select book($1, '[["hair"]]'::jsonb, null, 'walk', 10, null, ${tomorrow})`, [small])).toMatch(/اتملى/);
    await as(T_OWNER);
    const rq = (await one<{ q: { request_id: string; scheduled_at: string | null }[] }>(`select shop_requests($1) as q`, [small]))!.q;
    expect(rq.find((x) => x.request_id === r.request_id)!.scheduled_at).not.toBeNull();
    await db.query(`select shop_respond($1, true)`, [r.request_id]);
    let t = await one<{ status: string; no: number | null }>(`select status, no from tickets where id = $1`, [r.ticket_ids[0]]);
    expect(t).toEqual({ status: 'booked', no: null });
    const acc = (await one<{ a: { id: string; status: string }[] }>(`select shop_accepted($1) as a`, [small]))!.a;
    expect(acc.some((x) => x.id === r.ticket_ids[0] && x.status === 'booked')).toBe(true);
    // time passes: 10 minutes before the appointment
    await db.query(`update tickets set scheduled_at = now() + interval '10 minutes' where id = $1`, [r.ticket_ids[0]]);
    await db.query(`select requests_tick()`);
    t = await one<{ status: string; no: number | null }>(`select status, no from tickets where id = $1`, [r.ticket_ids[0]]);
    expect(t!.status).toBe('queued');
    expect(t!.no).not.toBeNull();
    await as(A); await db.query(`select cancel($1)`, [r.ticket_ids[0]]);
  });

  it('an appointment holds the chair for its service + 5 minutes; the next one starts after it', async () => {
    const A = '00000000-0000-0000-0000-0000000000f3', B = '00000000-0000-0000-0000-0000000000f4';
    for (const [id, ph] of [[A, '01055555553'], [B, '01055555554']]) {
      await db.query('insert into auth.users values ($1)', [id]);
      await as(id); await one(`select ensure_profile('زبون', '${ph}')`);
    }
    const at = (hm: string) => `(((now() at time zone 'Africa/Cairo')::date + 3) + time '${hm}') at time zone 'Africa/Cairo'`;
    // the shop has 1 chair; hair = 30 minutes, so 15:00 holds it until 15:35
    await as(A);
    const r = (await one<{ r: { ticket_ids: string[] } }>(`select book($1, '[["hair"]]'::jsonb, null, 'walk', 10, null, ${at('15:00')}) as r`, [small]))!.r;
    await as(B);
    expect(await fails(`select book($1, '[["hair"]]'::jsonb, null, 'walk', 10, null, ${at('15:05')})`, [small])).toMatch(/اتملى/);
    expect(await fails(`select book($1, '[["hair"]]'::jsonb, null, 'walk', 10, null, ${at('15:30')})`, [small])).toMatch(/اتملى/);
    // a 30-minute service starting 14:30 holds until 15:05, into the 15:00 booking
    expect(await fails(`select book($1, '[["hair"]]'::jsonb, null, 'walk', 10, null, ${at('14:30')})`, [small])).toMatch(/اتملى/);
    // the booking screen offers 15:35 (right after), and shows 15:00 / 15:30 full
    const slots = (await one<{ s: { at: string; free: number }[] }>(
      `select shop_slots($1, ((now() at time zone 'Africa/Cairo')::date + 3), 30) as s`, [small]))!.s;
    const free = async (hm: string) => { const t = +new Date((await one<{ t: string }>(`select ${at(hm)} as t`))!.t); return slots.find((x) => +new Date(x.at) === t)?.free; };
    expect(await free('15:00')).toBe(0);
    expect(await free('15:30')).toBe(0);
    expect(await free('15:35')).toBe(1);
    const r2 = (await one<{ r: { ticket_ids: string[] } }>(`select book($1, '[["hair"]]'::jsonb, null, 'walk', 10, null, ${at('15:35')}) as r`, [small]))!.r;
    await db.query(`select cancel($1)`, [r2.ticket_ids[0]]);
    await as(A); await db.query(`select cancel($1)`, [r.ticket_ids[0]]);
  });

  it('a selected service sets price and duration; an appointment holds the chair for its length + 5 minutes (R9.10)', async () => {
    const A = '00000000-0000-0000-0000-0000000000f5';
    await db.query('insert into auth.users values ($1)', [A]);
    await as(A); await one(`select ensure_profile('زبون', '01055555555')`);
    const at = `(((now() at time zone 'Africa/Cairo')::date + 4) + time '16:00') at time zone 'Africa/Cairo'`;
    const r = (await one<{ r: { ticket_ids: string[] } }>(`select book($1, '[["hair"]]'::jsonb, null, 'walk', 10, null, ${at}) as r`, [small]))!.r;
    expect(await one(`select services, duration_min, price > 0 as priced from tickets where id = $1`, [r.ticket_ids[0]])).toEqual({ services: ['hair'], duration_min: 30, priced: true });
    // it holds the chair 30 + 5 minutes
    const slots = (await one<{ s: { at: string; free: number }[] }>(`select shop_slots($1, ((now() at time zone 'Africa/Cairo')::date + 4)) as s`, [small]))!.s;
    const t = +new Date((await one<{ t: string }>(`select ${at} as t`))!.t);
    expect(slots.find((x) => +new Date(x.at) === t)?.free).toBe(0);
    expect(slots.some((x) => +new Date(x.at) === t + 35 * 60_000)).toBe(true);
    await db.query(`select cancel($1)`, [r.ticket_ids[0]]);
    expect(await fails(`select book($1, '["hair"]'::jsonb)`, [small])).toMatch(/الخدمات/);
  });

  it('allows a group to choose services per person and reserves 30 minutes when skipped (R9.10)', async () => {
    const customer = '00000000-0000-0000-0000-0000000000f5';
    await as(customer);
    const walk = (await one<{ r: { ticket_ids: string[] } }>(`
      select book($1, '[{"services":["hair"]},{"services":[]}]'::jsonb) as r`, [small]))!.r;
    expect(await one(`select services, price, duration_min, paid_total from tickets where id = $1`, [walk.ticket_ids[1]]))
      .toEqual({ services: [], price: 0, duration_min: 30, paid_total: null });
    expect(await one(`select services, price > 0 as priced from tickets where id = $1`, [walk.ticket_ids[0]]))
      .toEqual({ services: ['hair'], priced: true });
    await db.query(`select cancel($1)`, [walk.ticket_ids[0]]);

    const day = `((now() at time zone 'Africa/Cairo')::date + 4)`;
    const at = `((${day} + time '16:00') at time zone 'Africa/Cairo')`;
    const timed = (await one<{ r: { ticket_ids: string[] } }>(`
      select book($1, '[{}]'::jsonb, p_at => ${at}) as r`, [small]))!.r;
    expect(await one(`select appt_load($1, ${at} + interval '30 minutes', ${at} + interval '35 minutes') as held`, [small]))
      .toEqual({ held: 1 });
    await db.query(`select cancel($1)`, [timed.ticket_ids[0]]);
  });

  it('the shop sets its own service minutes; appointments follow them', async () => {
    const A = '00000000-0000-0000-0000-0000000000f6', B = '00000000-0000-0000-0000-0000000000f7';
    for (const [id, ph] of [[A, '01055555556'], [B, '01055555557']]) {
      await db.query('insert into auth.users values ($1)', [id]);
      await as(id); await one(`select ensure_profile('زبون', '${ph}')`);
    }
    await as(C1);
    expect(await fails(`select shop_service_minutes($1, 'hair', 60)`, [small])).toMatch(/صاحب المحل/);
    await as(T_OWNER);
    expect(await fails(`select shop_service_minutes($1, 'hair', 500)`, [small])).toMatch(/المدة/);
    await db.query(`select shop_service_minutes($1, 'hair', 60)`, [small]);
    const slug = (await one<{ slug: string }>(`select slug from shops where id = $1`, [small]))!.slug;
    const pub = (await one<{ p: { services: { key: string; duration_min: number }[] } }>(`select shop_public($1) as p`, [slug]))!.p;
    expect(pub.services.find((x) => x.key === 'hair')!.duration_min).toBe(60);
    const at = (hm: string) => `(((now() at time zone 'Africa/Cairo')::date + 5) + time '${hm}') at time zone 'Africa/Cairo'`;
    await as(A);
    const r = (await one<{ r: { ticket_ids: string[] } }>(`select book($1, '[["hair"]]'::jsonb, null, 'walk', 10, null, ${at('15:00')}) as r`, [small]))!.r;
    expect((await one<{ d: number }>(`select duration_min as d from tickets where id = $1`, [r.ticket_ids[0]]))!.d).toBe(60);
    await as(B);
    expect(await fails(`select book($1, '[["hair"]]'::jsonb, null, 'walk', 10, null, ${at('15:40')})`, [small])).toMatch(/اتملى/);   // held until 16:05
    const r2 = (await one<{ r: { ticket_ids: string[] } }>(`select book($1, '[["hair"]]'::jsonb, null, 'walk', 10, null, ${at('16:05')}) as r`, [small]))!.r;
    await db.query(`select cancel($1)`, [r2.ticket_ids[0]]);
    await as(A); await db.query(`select cancel($1)`, [r.ticket_ids[0]]);
    await as(T_OWNER); await db.query(`select shop_service_minutes($1, 'hair', null)`, [small]);
  });

  it('no appointment in a break; the booking screen skips break times', async () => {
    const A = '00000000-0000-0000-0000-0000000000f8';
    await db.query('insert into auth.users values ($1)', [A]);
    await as(A); await one(`select ensure_profile('زبون', '01055555558')`);
    const day = `((now() at time zone 'Africa/Cairo')::date + 6)`;
    const dow = (await one<{ d: number }>(`select extract(dow from ${day})::int as d`))!.d;
    const at = (hm: string) => `(${day} + time '${hm}') at time zone 'Africa/Cairo'`;
    await as(C1);
    expect(await fails(`select shop_breaks_set($1, $2::jsonb)`, [small, JSON.stringify([{ dow, starts: '15:00', ends: '16:00' }])])).toMatch(/صاحب المحل/);
    await as(T_OWNER);
    expect(await fails(`select shop_breaks_set($1, $2::jsonb)`, [small, JSON.stringify([{ dow, starts: '16:00', ends: '15:00' }])])).toMatch(/يخلص بعد/);
    await db.query(`select shop_breaks_set($1, $2::jsonb)`, [small, JSON.stringify([{ dow, starts: '15:00', ends: '16:00', label: 'غدا' }])]);
    await as(A);
    expect(await fails(`select book($1, '[["hair"]]'::jsonb, null, 'walk', 10, null, ${at('15:30')})`, [small])).toMatch(/راحة/);
    expect(await fails(`select book($1, '[["hair"]]'::jsonb, null, 'walk', 10, null, ${at('14:45')})`, [small])).toMatch(/راحة/);   // runs into it
    const slots = (await one<{ s: { at: string }[] }>(`select shop_slots($1, ${day}, 30) as s`, [small]))!.s.map((x) => +new Date(x.at));
    const t = async (hm: string) => +new Date((await one<{ t: string }>(`select ${at(hm)} as t`))!.t);
    expect(slots).not.toContain(await t('15:00'));
    expect(slots).not.toContain(await t('15:30'));
    expect(slots).toContain(await t('16:00'));
    const r = (await one<{ r: { ticket_ids: string[] } }>(`select book($1, '[["hair"]]'::jsonb, null, 'walk', 10, null, ${at('16:00')}) as r`, [small]))!.r;
    await db.query(`select cancel($1)`, [r.ticket_ids[0]]);
    await as(T_OWNER); await db.query(`select shop_breaks_set($1, '[]'::jsonb)`, [small]);
  });

  it('an appointment request the barber does not answer closes after 10 minutes, like any request (reply_limit_10_minutes)', async () => {
    await as(T_C1);
    const r = (await one<{ r: { request_id: string; ticket_ids: string[] } }>(
      `select book($1, '[["hair"]]'::jsonb, null, 'walk', 10, null, (((now() at time zone 'Africa/Cairo')::date + 2) + time '15:00') at time zone 'Africa/Cairo') as r`, [small]))!.r;
    await db.query(`update tickets set requested_at = now() - interval '9 minutes' where group_id = $1`, [r.request_id]);
    await db.query(`select requests_tick()`);
    expect(await one(`select status from tickets where id = $1`, [r.ticket_ids[0]])).toEqual({ status: 'requested' });
    await db.query(`update tickets set requested_at = now() - interval '11 minutes' where group_id = $1`, [r.request_id]);
    await db.query(`select requests_tick()`);
    expect(await one(`select status from tickets where id = $1`, [r.ticket_ids[0]])).toEqual({ status: 'expired' });
  });
});



describe('database: phone numbers', () => {
  it('international numbers are accepted; changing the number makes it unverified again', async () => {
    const X = '00000000-0000-0000-0000-0000000000f9';
    await db.query('insert into auth.users values ($1)', [X]);
    await as(X);
    await one(`select ensure_profile('خالد', '+966501234567')`);
    expect(await fails(`select ensure_profile('خالد', '12345')`)).toMatch(/مش مظبوط/);
    await db.query(`update profiles set phone_verified = true where id = $1`, [X]);
    await one(`select ensure_profile('خالد', '+966501234567')`);
    expect(await one(`select phone_verified from profiles where id = $1`, [X])).toEqual({ phone_verified: true });
    await one(`select ensure_profile('خالد', '+971501234567')`);
    expect(await one(`select phone, phone_verified from profiles where id = $1`, [X])).toEqual({ phone: '+971501234567', phone_verified: false });
  });
});

describe('database: who customers can find', () => {
  it('only verified shops on a trial or a valid plan show up and can be booked', async () => {
    await as(null);
    const found = async () => (await one<{ n: number }>(`select count(*)::int as n from nearby_shops(29.96, 31.25, 5) where id = $1`, [shop]))!.n;
    expect(await found()).toBe(1);
    expect((await one<{ s: { bookable: boolean } }>(`select shop_public(slug) as s from shops where id = $1`, [shop]))!.s.bookable).toBe(true);
    // plan ended → hidden and not bookable
    await db.query(`update subscriptions set status = 'active', period_end = now() - interval '10 days', auto_renew = false where shop_id = $1`, [shop]);
    expect(await found()).toBe(0);
    expect((await one<{ s: unknown }>(`select shop_public(slug) as s from shops where id = $1`, [shop]))!.s).toBeNull();
    await clearQueue();
    await as(C1);
    expect(await fails(`select book($1, '[["hair"]]'::jsonb)`, [shop])).toMatch(/مش بياخد حجوزات/);
    // back on a valid plan for the next tests
    await db.query(`update subscriptions set period_end = now() + interval '20 days' where shop_id = $1`, [shop]);
  });
});

describe('database: paying the shop', () => {
  it('only methods the shop set up; the shop confirms receiving it once', async () => {
    await clearQueue(); await setUsed(0);
    const r = await request(C1, '[["beard"]]');
    await respond(r.request_id, true);
    const t = r.ticket_ids[0];
    await db.query(`update tickets set status = 'done', finished_at = now() where id = $1`, [t]);
    await as(C1);
    expect(await fails(`select pay($1, 'vodafone_cash', 0)`, [t])).toMatch(/مش بيقبل/);
    expect(await fails(`select pay($1, 'app_wallet', 0)`, [t])).toMatch(/مش بيقبل/);
    expect(await fails(`select shop_set_pay($1, '01012345678', null, false)`, [shop])).toMatch(/صاحب المحل/);
    await as(OWNER);
    expect(await fails(`select shop_set_pay($1, '0123', null, false)`, [shop])).toMatch(/11 رقم/);
    await db.query(`select shop_set_pay($1, '01012345678', 'shop@instapay', false)`, [shop]);
    await as(C1);
    await db.query(`select pay($1, 'vodafone_cash', 5)`, [t]);
    expect(await one(`select status, pay_confirmed, paid_total from tickets where id = $1`, [t])).toEqual({ status: 'paid', pay_confirmed: false, paid_total: 45 });
    await as(C2);
    expect(await fails(`select shop_confirm_payment($1, 'cash', 45)`, [t])).not.toBeNull();
    await as(OWNER);
    await db.query(`select shop_confirm_payment($1, 'vodafone_cash', 45)`, [t]);
    await db.query(`select shop_confirm_payment($1, 'cash', 1)`, [t]);
    expect(await one(`select pay_method, pay_received, pay_confirmed from tickets where id = $1`, [t])).toEqual({ pay_method: 'vodafone_cash', pay_received: 45, pay_confirmed: true });
  });

  it('customers see a shop\'s transfer numbers', async () => {
    await as(C2);
    expect(await one(`select vodafone from shop_pay_settings where shop_id = $1`, [shop])).toEqual({ vodafone: '01012345678' });
  });
});

describe('database: barbers listed by the team', () => {
  it('only the admin adds a barber, only with the barber\'s consent, inside Egypt, with a real number', async () => {
    await as(C1);
    expect(await fails(`select admin_add_listing('حلاق', 30.05, 31.24, '01012345678', null, '', '', true)`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    expect(await fails(`select admin_add_listing('حلاق', 30.05, 31.24, '01012345678', null, '', '', false)`)).toMatch(/يوافق/);
    expect(await fails(`select admin_add_listing('حلاق', 48.8, 2.35, '01012345678', null, '', '', true)`)).toMatch(/مصر/);
    expect(await fails(`select admin_add_listing('حلاق', 30.05, 31.24, '123', null, '', '', true)`)).toMatch(/مش مظبوط/);
    const id = (await one<{ id: string }>(`select admin_add_listing('صالون الحاج', 30.05, 31.24, '01012345678', '01012345678', 'شبرا', '', true) as id`))!.id;
    await as(null);
    const near = await one<{ name: string; phone: string }>(`select name, phone from nearby_listings(30.05, 31.24, 2) where id = $1`, [id]);
    expect(near).toEqual({ name: 'صالون الحاج', phone: '01012345678' });
  });

  it('anyone can ask to claim or remove a listing; only the admin sees the requests', async () => {
    const id = (await one<{ id: string }>(`select id from listings limit 1`))!.id;
    await as(null);
    expect(await fails(`select listing_request($1, 'remove', 'صاحب', '0101', '')`, [id])).toMatch(/11 رقم/);
    await db.query(`select listing_request($1, 'remove', 'صاحب المحل', '01099999999', '')`, [id]);
    await as(C1);
    expect(await fails(`select admin_listing_requests()`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    const reqs = (await one<{ r: { kind: string }[] }>(`select admin_listing_requests() as r`))!.r;
    expect(reqs.some((r) => r.kind === 'remove')).toBe(true);
    await db.query(`select admin_listing($1, true)`, [id]);
    await as(null);
    expect(await one(`select count(*)::int as n from nearby_listings(30.05, 31.24, 2) where id = $1`, [id])).toEqual({ n: 0 });
  });

  it('whoami reads the role from the database', async () => {
    await as(ADMIN);
    expect((await one<{ w: { is_admin: boolean } }>(`select whoami() as w`))!.w.is_admin).toBe(true);
    await as(C1);
    expect((await one<{ w: { is_admin: boolean } }>(`select whoami() as w`))!.w.is_admin).toBe(false);
  });
});


describe('shop tools: receipts, report, edit, reviews, push', () => {
  it('a receipt for a walk-in with no name or phone; prices come from the shop', async () => {
    await as(OWNER);
    const r = (await one<{ r: { no: number; total: number; source: string; customer_phone: string | null; items: { name: string; price: number }[] } }>(
      `select shop_receipt_create($1, '[{"key":"hair"},{"name":"زيت شعر","price":30}]'::jsonb, 'street') as r`, [shop]))!.r;
    expect(r).toMatchObject({ total: 110, source: 'street', source_kind: 'direct' });
    expect(r.items.map((i) => i.name)).toEqual(['قص شعر', 'زيت شعر']);
    expect(r.customer_phone).toBeNull();
    const r2 = (await one<{ r: { no: number; total: number } }>(
      `select shop_receipt_create($1, '[{"key":"beard"}]'::jsonb, 'regular', 'حسن', '010 1234 5678', 10, 'cash', 'سيد') as r`, [shop]))!.r;
    expect(r2.no).toBe(r.no + 1);
    expect(r2).toMatchObject({ total: 30, source: 'regular', source_kind: 'direct' });
    expect(await fails(`select shop_receipt_create($1, '[{"key":"hair"}]'::jsonb, 'street', '', '123')`, [shop])).toMatch(/رقم الموبايل/);
    expect(await fails(`select shop_receipt_create($1, '[{"key":"hair"}]'::jsonb, 'street', '', null, 500)`, [shop])).toMatch(/الخصم/);
    expect(await fails(`select shop_receipt_create($1, '[]'::jsonb, 'street')`, [shop])).toMatch(/الشغل/);
    expect(await fails(`select shop_receipt_create($1, '[{"key":"hair"}]'::jsonb, 'moon')`, [shop])).toMatch(/منين/);
    await as(C1);
    expect(await fails(`select shop_receipt_create($1, '[{"key":"hair"}]'::jsonb, 'street')`, [shop])).toMatch(/مش مسموح/);
    expect(await fails(`select shop_receipts($1)`, [shop])).toMatch(/مش مسموح/);
    await as(OWNER);
    const today = (await one<{ r: unknown[] }>(`select shop_receipts($1) as r`, [shop]))!.r;
    expect(today.length).toBeGreaterThanOrEqual(2);
  });

  it('the report adds receipts and finished bookings without counting twice', async () => {
    await as(OWNER);
    const d = (await one<{ d: string }>(`select ((now() at time zone 'Africa/Cairo')::date)::text as d`))!.d;
    const before = (await one<{ r: { customers: number; income: number } }>(`select shop_report($1, $2::date, $2::date) as r`, [shop, d]))!.r;
    const tk = (await one<{ id: string }>(
      `insert into tickets (shop_id, customer_id, no, name, source, services, duration_min, price, status, queue_pos, finished_at, paid_total)
       values ($1, $2, 9001, 'عمر', 'app', array['hair'], 30, 80, 'paid', 9001, now(), 80) returning id`, [shop, C1]))!.id;
    const mid = (await one<{ r: { customers: number; income: number; by_source: Record<string, { n: number }> } }>(`select shop_report($1, $2::date, $2::date) as r`, [shop, d]))!.r;
    expect(mid.customers).toBe(before.customers + 1);
    expect(mid.income).toBe(before.income + 80);
    expect(mid.by_source.app.n).toBeGreaterThanOrEqual(1);
    const linked = await one(`select shop_receipt_create($1, '[{"key":"hair","price":80}]'::jsonb, 'street', 'عمر', null, 0, 'cash', '', '', $2) as r`, [shop, tk]);
    expect(linked).toMatchObject({ r: { source: 'street', source_kind: 'booking' } });
    const after = (await one<{ r: { customers: number; income: number } }>(`select shop_report($1, $2::date, $2::date) as r`, [shop, d]))!.r;
    expect(after.customers).toBe(mid.customers);
    expect(after.income).toBe(mid.income);
    expect(await fails(`select shop_receipt_create($1, '[{"key":"hair"}]'::jsonb, 'app', '', null, 0, 'cash', '', '', $2)`, [shop, tk])).toMatch(/قبل كده/);
  });

  it('the owner edits the shop and its prices; others cannot', async () => {
    await as(OWNER);
    await db.query(`select shop_edit($1, 'صالون التجربة الجديد', 'المعادي، شارع 9', '10 ص – 1 بالليل', 'خصم 10%', '{"hair": 90, "kids": 0, "style": 45}'::jsonb)`, [shop]);
    const s = (await one<{ name: string; hours: string; offer: string }>(`select name, hours, offer from shops where id = $1`, [shop]))!;
    expect(s).toEqual({ name: 'صالون التجربة الجديد', hours: '10 ص – 1 بالليل', offer: 'خصم 10%' });
    const keys = (await db.query<{ key: string; price: number }>(`select key, price from shop_services where shop_id = $1 order by key`, [shop])).rows;
    expect(keys).toEqual([{ key: 'beard', price: 40 }, { key: 'hair', price: 90 }, { key: 'style', price: 45 }]);
    expect(await fails(`select shop_edit($1, null, null, null, null, '{"hair":0,"beard":0,"style":0}'::jsonb)`, [shop])).toMatch(/خدمة واحدة/);
    expect(await fails(`select shop_set_photos($1, array['https://evil.example/x.jpg'])`, [shop])).toMatch(/الصورة/);
    await db.query(`select shop_set_photos($1, array['https://abc.supabase.co/storage/v1/object/public/shop-photos/x/1.jpg'])`, [shop]);
    await as(C1);
    expect(await fails(`select shop_edit($1, 'هاك')`, [shop])).toMatch(/صاحب المحل/);
    await as(OWNER);
    const info = (await one<{ i: { services: { key: string; offered: boolean }[]; barbers: string[] } }>(`select shop_desk_info($1) as i`, [shop]))!.i;
    expect(info.barbers.length).toBeGreaterThanOrEqual(1);
    expect(info.services.find((x) => x.key === 'kids')!.offered).toBe(false);
  });

  it('a customer rates a finished visit once; the shop rating moves', async () => {
    const tk = (await one<{ id: string }>(
      `insert into tickets (shop_id, customer_id, no, name, source, services, duration_min, price, status, queue_pos, finished_at)
       values ($1, $2, 9002, 'كريم', 'app', array['hair'], 30, 80, 'done', 9002, now()) returning id`, [shop, C2]))!.id;
    await as(C2);
    expect((await one<{ u: { ticket_id: string } | null }>(`select my_unrated() as u`))!.u?.ticket_id).toBe(tk);
    await as(C1);
    expect(await fails(`select rate_visit($1, 5)`, [tk])).toMatch(/مش بتاعك/);
    await as(C2);
    expect(await fails(`select rate_visit($1, 9)`, [tk])).toMatch(/نجوم/);
    const before = (await one<{ n: number }>(`select rating_count as n from shops where id = $1`, [shop]))!.n;
    await db.query(`select rate_visit($1, 4, 'حلاقة حلوة')`, [tk]);
    // a second call edits the same review (phase 14): still one review on the shop
    await db.query(`select rate_visit($1, 4, 'حلاقة حلوة')`, [tk]);
    expect((await one<{ n: number }>(`select rating_count as n from shops where id = $1`, [shop]))!.n).toBe(before + 1);
    expect((await one<{ u: unknown }>(`select my_unrated() as u`))!.u).toBeNull();
    await as(null);
    const list = (await one<{ r: { stars: number; name: string; comment: string }[] }>(`select shop_reviews($1) as r`, [shop]))!.r;
    expect(list[0]).toMatchObject({ stars: 4, name: 'كريم', comment: 'حلاقة حلوة' });
  });

  it('requests show the customer no-shows and visits', async () => {
    await db.query(`update profiles set no_shows = 2 where id = $1`, [C3]);
    const g = '00000000-0000-0000-0000-00000000ee01';
    await db.query(
      `insert into tickets (shop_id, customer_id, group_id, group_index, group_size, no, name, source, services, duration_min, price, status, queue_pos, requested_at)
       values ($1, $2, $3, 0, 1, 0, 'مينا', 'app', array['hair'], 30, 80, 'requested', 0, now())`, [shop, C3, g]);
    await as(OWNER);
    const reqs = (await one<{ r: { request_id: string; no_shows: number; visits: number }[] }>(`select shop_requests($1) as r`, [shop]))!.r;
    expect(reqs.find((x) => x.request_id === g)).toMatchObject({ no_shows: 2, visits: 0 });
    await db.query(`update tickets set status = 'cancelled' where group_id = $1`, [g]);
  });

  it('push subscriptions belong to the signed-in person', async () => {
    await as(null);
    expect(await fails(`select push_subscribe('https://fcm.googleapis.com/fcm/send/1', 'k', 'a')`)).toMatch(/تسجل دخول/);
    await as(C1);
    await db.query(`select push_subscribe('https://fcm.googleapis.com/fcm/send/1', 'k', 'a')`);
    expect(await fails(`select push_subscribe('http://insecure/1', 'k', 'a')`)).not.toBeNull();
    expect((await one<{ n: number }>(`select count(*)::int as n from push_subs where user_id = $1`, [C1]))!.n).toBe(1);
    // appointment reminders: booking_reminders_tick (refactor PR 2 dropped the old reminders_tick)
  });
});


describe('plans: 50% off, paid by Vodafone Cash / InstaPay, confirmed by the admin', () => {
  it('normal price for everyone; a shop pays half for its first paid month', async () => {
    await as(ADMIN);
    await db.query(`insert into fx_rates (egp_per_usd) values (68)`); // A historical rate must not change new quotes.
    const m = (await one<{ q: { usd: number; usd_full: number; discount_pct: number; egp: number; egp_full: number } }>(`select plan_quote('pro', 'month') as q`))!.q;
    expect(m).toMatchObject({ usd: 20, usd_full: 20, intro_pct: 50 });
    expect(m.egp).toBe(1000);
    expect((m as unknown as { intro_egp: number }).intro_egp).toBe(500);
    const y = (await one<{ q: { usd: number; usd_full: number } }>(`select plan_quote('start', 'year') as q`))!.q;
    expect(y).toMatchObject({ usd: 100, usd_full: 100 });
    await as(null);
    const list = (await one<{ p: { key: string }[] }>(`select plans_public() as p`))!.p;
    expect(list.map((x) => x.key)).toEqual(['system', 'start', 'pro', 'chain']);
  });

  it('a shop that never paid gets its first month at half price, then the normal price', async () => {
    await as(C1);
    const sid = (await one<{ id: string }>(
      `select register_owner('عمر', '01011111111', 'صالون عمر', 'الهرم', 29.99, 31.15, '', array['عمر'], '{"hair":70}'::jsonb) as id`))!.id;
    const first = (await one<{ q: { usd: number; egp: number; first_month: boolean } }>(`select plan_quote_for($1, 'pro', 'month') as q`, [sid]))!.q;
    expect(first).toMatchObject({ usd: 10, egp: 500, first_month: true });
    expect((await one<{ q: { usd: number } }>(`select plan_quote_for($1, 'pro', 'year') as q`, [sid]))!.q.usd).toBe(200);
    await db.query(`insert into invoices (shop_id, plan, cycle, usd, egp_per_usd, rate_date, egp, status) values ($1, 'pro', 'month', 10, 50.3, now(), 505, 'paid')`, [sid]);
    expect((await one<{ q: { usd: number; first_month: boolean } }>(`select plan_quote_for($1, 'pro', 'month') as q`, [sid]))!.q).toMatchObject({ usd: 20, first_month: false });
  });

  it('a method without payment numbers is refused; the admin sets them', async () => {
    await as(OWNER);
    expect(await fails(`select plan_order($1, 'pro', 'month', 'vodafone_cash')`, [shop])).toMatch(/مش متاحة/);
    await as(C1);
    expect(await fails(`select admin_set_pay_targets('01012345678', 'ehlaqly@instapay')`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    expect(await fails(`select admin_set_pay_targets('0101', null)`)).toMatch(/11 رقم/);
    await db.query(`select admin_set_pay_targets('010 1234 5678', 'ehlaqly@instapay', 'https://ipn.eg/S/ehlaqly/instapay/abc', 'احلقلي')`);
    await as(null);
    expect((await one<{ t: { vodafone: string; instapay: string } }>(`select pay_targets() as t`))!.t).toMatchObject({ vodafone: '01012345678', instapay: 'ehlaqly@instapay' });
  });

  it('order → payment sent → admin confirms → plan active; only the owner orders', async () => {
    await db.query(`update subscriptions set period_end = now() - interval '8 days' where shop_id = $1`, [shop]);
    await as(C1);
    expect(await fails(`select plan_order($1, 'pro', 'month', 'instapay')`, [shop])).toMatch(/صاحب المحل/);
    await as(OWNER);
    const o = (await one<{ o: { id: string; egp: number; provider: string; targets: { vodafone: string } } }>(`select plan_order($1, 'chain', 'month', 'vodafone_cash') as o`, [shop]))!.o;
    expect(o.egp).toBe(5000);
    expect(o.targets.vodafone).toBe('01012345678');
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1sAAAAASUVORK5CYII=';
    const submit = `select submit_subscription_transfer($1, $2, 'TX123', 'image/png', $3)`;
    await as(ADMIN);
    expect(await fails(`select admin_confirm_payment($1, true)`, [o.id])).toMatch(/لسه ما بعتش/);
    await as(C1);
    expect(await fails(submit, [o.id, '01099998888', png])).toMatch(/صاحب المحل/);
    await as(OWNER);
    expect(await fails(submit, [o.id, 'Ahmed', png])).toMatch(/الموبايل المصري/);
    expect(await fails(submit, [o.id, '01099998888', 'aGVsbG8='])).toMatch(/الصورة مش مظبوطة|صورة التحويل مش مظبوطة/);
    await db.query(submit, [o.id, '+٢٠ ١٠ ٩٩٩٩٨٨٨٨', png]);
    await db.query(submit, [o.id, '01011111111', png]); // A repeated request preserves the submitted evidence.
    expect(await fails(`select plan_order($1, 'pro', 'month', 'instapay')`, [shop])).toMatch(/بتتراجع/);
    await as(OWNER);
    expect(await fails(`select admin_pending_payments()`)).toMatch(/مش مسموح/);
    expect(await fails(`select admin_subscription_receipt($1)`, [o.id])).toMatch(/مش مسموح/);
    expect(await fails(`select admin_confirm_payment($1, true)`, [o.id])).toMatch(/مش مسموح/);
    await as(ADMIN);
    const pend = (await one<{ p: { id: string; payer: string; ref: string }[] }>(`select admin_pending_payments() as p`))!.p;
    expect(pend.find((x) => x.id === o.id)).toMatchObject({ payer: '01099998888', ref: 'TX123', has_receipt: true });
    expect(await one(`select admin_subscription_receipt($1) as receipt`, [o.id])).toEqual({ receipt: { image: png, mime: 'image/png' } });
    expect((await one<{ n: number }>(`select count(*)::int as n from notifications where user_id = $1 and title like 'دفعة اشتراك%'`, [ADMIN]))!.n).toBeGreaterThanOrEqual(1);
    await db.query(`select admin_confirm_payment($1, true)`, [o.id]);
    expect(await fails(`select admin_confirm_payment($1, true)`, [o.id])).toMatch(/قبل كده/);
    expect(await one(`select has_function_privilege('authenticated','plan_payment_sent(uuid,text,text)','execute') as legacy,
      has_table_privilege('anon','subscription_transfer_receipts','select') as public_receipt,
      has_function_privilege('authenticated','claim_subscription_payment_emails()','execute') as email_queue`))
      .toEqual({ legacy: false, public_receipt: false, email_queue: false });
    const claimed = (await one<{ events: { id: string; invoice: string; event: string; attempt: number }[] }>(
      'select claim_subscription_payment_emails() as events'))!.events.filter((event) => event.invoice === o.id);
    expect(claimed.map((e) => e.event).sort()).toEqual(['paid', 'receipt', 'submitted']);
    expect(await one('select claim_subscription_payment_emails() as events')).toEqual({ events: [] });
    await db.query('select finish_subscription_payment_email($1, $2, true)', [claimed[0].id, claimed[0].attempt]);
    await db.query('select finish_subscription_payment_email($1, $2, false)', [claimed[1].id, claimed[1].attempt]);
    expect(await one('select sent_at is not null as sent from subscription_payment_emails where id = $1', [claimed[0].id])).toEqual({ sent: true });
    expect(await one('select sent_at is null and retry_at > now() as retry from subscription_payment_emails where id = $1', [claimed[1].id])).toEqual({ retry: true });
    // L04-05: tried 20 times and still refused: it stops
    const due = async (tries: number) => {
      await db.query('update subscription_payment_emails set retry_at = now(), attempts = $2 where id = $1', [claimed[1].id, tries]);
      return (await one<{ n: number }>('select jsonb_array_length(claim_subscription_payment_emails()) as n'))!.n;
    };
    expect(await due(20)).toBe(0);
    expect(await due(19)).toBe(1);
    await db.exec('begin');
    try {
      await db.query('update shops set deleted_at = now(), is_verified = false where id = $1', [shop]);
      expect(await one('select admin_subscription_receipt($1) as receipt', [o.id])).toEqual({ receipt: null });
      expect(await one('select payer, status from invoices where id = $1', [o.id])).toEqual({ payer: null, status: 'paid' });
    } finally { await db.exec('rollback'); }
    const sub = (await one<{ plan: string; status: string }>(`select plan, status from subscriptions where shop_id = $1`, [shop]))!;
    expect(sub).toEqual({ plan: 'chain', status: 'active' });
    await as(OWNER);
    const st = (await one<{ s: { state: string; pending: unknown; last: { status: string }[] } }>(`select plan_status($1) as s`, [shop]))!.s;
    expect(st.state).toBe('active');
    expect(st.pending).toBeNull();
    expect(st.last[0].status).toBe('paid');
  });

  it('the owner can cancel an order before paying; not after sending, not someone else', async () => {
    await as(OWNER);
    const o = (await one<{ o: { id: string } }>(`select plan_order($1, 'pro', 'month', 'instapay') as o`, [shop]))!.o;
    await as(C1);
    expect(await fails(`select plan_order_cancel($1)`, [shop])).toMatch(/صاحب المحل/);
    await as(OWNER);
    await db.query(`select plan_order_cancel($1)`, [shop]);
    expect((await one<{ status: string }>(`select status from invoices where id = $1`, [o.id]))!.status).toBe('void');
    expect(await fails(`select plan_order_cancel($1)`, [shop])).toMatch(/مفيش طلب/);
    const o2 = (await one<{ o: { id: string } }>(`select plan_order($1, 'pro', 'month', 'instapay') as o`, [shop]))!.o;
    await db.query(`select submit_subscription_transfer($1, '01099998881', '', 'image/png', 'iVBORw0KGgoAAPR1')`, [o2.id]);
    expect(await fails(`select plan_order_cancel($1)`, [shop])).toMatch(/بتتراجع/);
    expect((await one<{ status: string }>(`select status from invoices where id = $1`, [o2.id]))!.status).toBe('pending');
    await as(ADMIN); await db.query(`select admin_confirm_payment($1, false, 'تجربة')`, [o2.id]);
  });

  it('a rejected payment tells the owner and leaves the plan as it was', async () => {
    await as(OWNER);
    const o = (await one<{ o: { id: string } }>(`select plan_order($1, 'pro', 'year', 'instapay') as o`, [shop]))!.o;
    await db.query(`select submit_subscription_transfer($1, '01099998882', '', 'image/png', 'iVBORw0KGgoAAPR2')`, [o.id]);
    await as(ADMIN);
    await db.query(`select admin_confirm_payment($1, false, 'المبلغ ما وصلش')`, [o.id]);
    expect((await one<{ status: string; reject_reason: string }>(`select status, reject_reason from invoices where id = $1`, [o.id]))!).toEqual({ status: 'failed', reject_reason: 'المبلغ ما وصلش' });
    expect((await one<{ plan: string }>(`select plan from subscriptions where shop_id = $1`, [shop]))!.plan).toBe('chain');
  });

  it('coupons: the admin makes them with an expiry, the owner gets the discount; 100% starts the plan with no payment', async () => {
    const until = `now() + interval '30 days'`;
    await as(OWNER);
    expect(await fails(`select admin_coupon_save('MH50', 'pct', 50, ${until})`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    expect(await fails(`select admin_coupon_save('M', 'pct', 50, ${until})`)).toMatch(/الكود/);
    expect(await fails(`select admin_coupon_save('MH0', 'pct', 0, ${until})`)).toMatch(/الخصم/);
    expect(await fails(`select admin_coupon_save('MH50', 'pct', 50, null)`)).toMatch(/آخر يوم/);             // expiry required
    expect(await fails(`select admin_coupon_save('MH50', 'pct', 50, now() - interval '1 day')`)).toMatch(/بعد النهارده/);
    await db.query(`select admin_coupon_save('mh50', 'pct', 50, ${until})`);                                  // saved upper-case
    await db.query(`select admin_coupon_save('MH100', 'pct', 100, ${until})`);
    await db.query(`select admin_coupon_save('OLD', 'pct', 30, ${until}, null, null, '', false)`);
    await as(C1);
    expect(await fails(`select coupon_check($1, 'MH50')`, [shop])).toMatch(/صاحب المحل/);
    await as(OWNER);
    expect((await one<{ c: { pct: number; kind: string } }>(`select coupon_check($1, ' mh50 ') as c`, [shop]))!.c).toMatchObject({ pct: 50, kind: 'pct' });
    expect(await fails(`select coupon_check($1, 'NOPE')`, [shop])).toMatch(/مش صحيح/);
    expect(await fails(`select coupon_check($1, 'OLD')`, [shop])).toMatch(/مش صحيح/);
    const full = (await one<{ q: { egp: number } }>(`select plan_quote_for($1, 'chain', 'month') as q`, [shop]))!.q.egp;
    const preview = await one(`select checkout_quote($1,'chain','month','MH50')->'payable' as egp`, [shop]);
    const half = (await one<{ o: { egp: number; coupon: string; coupon_pct: number } }>(`select plan_order($1, 'chain', 'month', 'instapay', 'MH50') as o`, [shop]))!.o;
    expect(preview).toEqual({ egp: half.egp });
    expect(half).toMatchObject({ egp: Math.round(full / 2), coupon: 'MH50', coupon_pct: 50 });
    await db.query(`select plan_order_cancel($1)`, [shop]);
    const free = (await one<{ o: { id: string; egp: number; status: string; provider: string; free: boolean } }>(`select plan_order($1, 'chain', 'month', '', 'MH100') as o`, [shop]))!.o;
    expect(free).toMatchObject({ egp: 0, status: 'paid', provider: 'coupon', free: true });
    expect((await one<{ status: string; plan: string }>(`select status, plan from subscriptions where shop_id = $1`, [shop]))!).toEqual({ status: 'active', plan: 'chain' });
    expect(await fails(`select plan_order($1, 'chain', 'month', 'instapay', 'MH100')`, [shop])).toMatch(/قبل كده/);   // one use only
    await as(ADMIN);
    const list = (await one<{ l: { code: string; uses: number; used_by: string }[] }>(`select admin_coupons() as l`))!.l;
    expect(list.find((x) => x.code === 'MH100')).toMatchObject({ uses: 1, used_by: expect.stringMatching(/صالون التجربة/) });
    expect(await fails(`select admin_coupon_save('MH100', 'pct', 90, ${until})`)).toMatch(/اتستخدم/);   // a used code can only be stopped
    await db.query(`select admin_coupon_set_active('MH100', false)`);
  });

  it('coupons: an unsent order with a code can be placed again; once used, the code is spent (20261212000136)', async () => {
    await as(ADMIN);
    await db.query(`select admin_coupon_save('MH30', 'pct', 30, now() + interval '30 days')`);
    await db.query(`select admin_coupon_save('FREEALL', 'pct', 100, now() + interval '30 days')`);
    await as(OWNER);
    await db.query(`select plan_order($1, 'chain', 'month', 'instapay', 'MH30')`, [shop]);
    const again = (await one<{ o: { coupon: string } }>(`select plan_order($1, 'chain', 'month', 'instapay', 'MH30') as o`, [shop]))!.o;
    expect(again.coupon).toBe('MH30');                             // the first (unsent) order was voided
    await db.query(`select plan_order_cancel($1)`, [shop]);
    expect((await one<{ o: { status: string } }>(`select plan_order($1, 'chain', 'month', '', 'FREEALL') as o`, [shop]))!.o.status).toBe('paid');
    expect(await fails(`select plan_order($1, 'chain', 'month', '', 'FREEALL')`, [shop])).toMatch(/قبل كده/);
    expect(await fails(`select coupon_check($1, 'FREEALL')`, [shop])).toMatch(/قبل كده/);
    expect((await one<{ c: { pct: number } }>(`select coupon_check($1, 'MH30') as c`, [shop]))!.c.pct).toBe(30);   // cancelled: still free to use
  });
});

describe('the owner previews the customer page before the shop is live (20261212000107_shop_preview.sql)', () => {
  it('staff see it marked «preview»; customers and visitors see nothing', async () => {
    const slug = (await one<{ slug: string }>(`select slug from shops where id = $1`, [shop]))!.slug;
    await db.query(`update shops set is_verified = false where id = $1`, [shop]);
    try {
      await as(C1); expect((await one<{ p: unknown }>(`select shop_public($1) as p`, [slug]))!.p).toBeNull();
      await as(null); expect((await one<{ p: unknown }>(`select shop_public($1) as p`, [slug]))!.p).toBeNull();
      await as(OWNER);
      const p = (await one<{ p: { id: string; preview: boolean } }>(`select shop_public($1) as p`, [slug]))!.p;
      expect(p).toMatchObject({ id: shop, preview: true });
    } finally {
      await db.query(`update shops set is_verified = true where id = $1`, [shop]);
    }
    await as(C1);
    expect((await one<{ p: { preview: boolean } }>(`select shop_public($1) as p`, [slug]))!.p.preview).toBe(false);
  });
});

describe('«+ زبون دخل»: a walk-in counts in the numbers, never on the plan', () => {
  it('a street receipt adds a customer and income, the plan usage stays', async () => {
    await as(OWNER);
    const d = (await one<{ d: string }>(`select ((now() at time zone 'Africa/Cairo')::date)::text as d`))!.d;
    const usage = async () => (await one<{ n: number }>(`select coalesce((select tickets from shop_usage where shop_id = $1 and month = month_key(now())), 0) as n`, [shop]))!.n;
    const before = (await one<{ r: { customers: number; income: number } }>(`select shop_report($1, $2::date, $2::date) as r`, [shop, d]))!.r;
    const used = await usage();
    const r = (await one<{ r: { id: string } }>(`select shop_receipt_create($1, '[{"name":"قص","price":120}]'::jsonb, 'street') as r`, [shop]))!.r;
    const after = (await one<{ r: { customers: number; income: number } }>(`select shop_report($1, $2::date, $2::date) as r`, [shop, d]))!.r;
    expect(after.customers).toBe(before.customers + 1);
    expect(after.income).toBe(before.income + 120);
    expect(await usage()).toBe(used);
    await db.query(`select shop_receipt_delete($1)`, [r.id]);   // «تراجع»
    expect((await one<{ r: { customers: number } }>(`select shop_report($1, $2::date, $2::date) as r`, [shop, d]))!.r.customers).toBe(before.customers);
  });
});

describe('default home-visit price (U-1.7)', () => {
  it('the owner sets it, staff read it, others are refused', async () => {
    await as(C1);
    expect(await fails(`select shop_home_price_set($1, 200)`, [shop])).toMatch(/صاحب المحل/);
    expect(await fails(`select shop_home_price_get($1)`, [shop])).not.toBeNull();
    await as(OWNER);
    expect(await fails(`select shop_home_price_set($1, 0)`, [shop])).toMatch(/سعر الحلاقة في البيت/);
    await db.query(`select shop_home_price_set($1, 250)`, [shop]);
    expect((await one<{ p: number }>(`select shop_home_price_get($1) as p`, [shop]))!.p).toBe(250);
    await db.query(`select shop_home_price_set($1, null)`, [shop]);
  });
});

describe('QR referrals: customers a barber brings count towards free months', () => {
  const R1 = '00000000-0000-0000-0000-0000000003a1';
  it('a new customer from the shop page counts after a confirmed phone and one finished visit; no partial discount', async () => {
    await db.exec(`alter table auth.users add column if not exists created_at timestamptz default now()`);
    await db.query('insert into auth.users (id) values ($1)', [R1]);
    await as(R1); await one(`select ensure_profile('زبون QR', '01055555559')`);
    expect((await one<{ ok: boolean }>(`select referral_claim($1) as ok`, [shop]))!.ok).toBe(true);
    expect((await one<{ ok: boolean }>(`select referral_claim($1) as ok`, [shop]))!.ok).toBe(false);   // once
    await as(OWNER);
    expect((await one<{ ok: boolean }>(`select referral_claim($1) as ok`, [shop]))!.ok).toBe(false);   // the shop's own people never
    let r = (await one<{ r: { joined: number; qualified: number; next_pct: number } }>(`select shop_referrals($1) as r`, [shop]))!.r;
    expect(r).toMatchObject({ joined: 1, qualified: 0, next_pct: 0 });
    // phone confirmed + one finished visit at the shop
    await db.query(`update profiles set phone_verified = true where id = $1`, [R1]);
    await db.query(`insert into tickets (shop_id, customer_id, no, name, source, services, duration_min, price, status, queue_pos, requested_at)
                    values ($1, $2, 0, 'زبون QR', 'app', array['hair'], 30, 80, 'done', 0, now())`, [shop, R1]);
    r = (await one<{ r: { joined: number; qualified: number; next_pct: number; available: number; toward: number; months: number } }>(`select shop_referrals($1) as r`, [shop]))!.r;
    expect(r).toMatchObject({ qualified: 1, toward: 1, months: 0, available: 0, next_pct: 0 });   // 1 of 10, no 10 % any more
    const full = (await one<{ q: { egp: number } }>(`select plan_quote_for($1, 'pro', 'month') as q`, [shop]))!.q.egp;
    const o = (await one<{ o: { egp: number; ref_credits: number; ref_pct: number } }>(`select plan_order($1, 'pro', 'month', 'instapay') as o`, [shop]))!.o;
    expect(o).toMatchObject({ egp: full, ref_credits: 0, ref_pct: 0 });
    await db.query(`select plan_order_cancel($1)`, [shop]);
    await as(C1);
    expect(await fails(`select shop_referrals($1)`, [shop])).toMatch(/صاحب المحل/);
  });

  it('the invite code works like the QR, once, for a new account', async () => {
    await as(OWNER);
    const code = (await one<{ r: { code: string } }>(`select shop_referrals($1) as r`, [shop]))!.r.code;
    expect(code).toMatch(/^[A-Z2-9]{6}$/);
    const R2 = '00000000-0000-0000-0000-0000000003a2';
    await db.query('insert into auth.users (id) values ($1)', [R2]);
    await as(R2); await one(`select ensure_profile('زبون كود', '01055555560')`);
    expect(await fails(`select referral_claim_code('NOPE99')`)).toMatch(/مش صحيح/);
    expect((await one<{ r: { shop: string } }>(`select referral_claim_code($1) as r`, [code.toLowerCase()]))!.r.shop).toBeTruthy();
    expect(await fails(`select referral_claim_code($1)`, [code])).toMatch(/مرة واحدة/);
    await as(OWNER);
    expect((await one<{ r: { joined: number } }>(`select shop_referrals($1) as r`, [shop]))!.r.joined).toBe(2);
  });
});

describe('security: staff invites', () => {
  it('removes Supabase-style direct anon grants while keeping authenticated RPC access', async () => {
    const rpcs = [
      'register_owner(text,text,text,text,double precision,double precision)',
      'shop_setup_get(uuid)', 'shop_setup_dismiss(uuid)',
      'shop_service_configure(uuid,text,text,integer,boolean,text,text,integer)', 'shop_service_remove(uuid,text)',
      'join_as_worker(text,text,text)', 'request_shop_join(text,text,text)', 'my_shop_join_requests()',
      'shop_join_pending(uuid)', 'shop_join_decide(uuid,uuid,boolean,uuid)',
    ];
    await db.exec(`grant execute on function ${rpcs.join(', ')} to anon`);
    const migration = FILES.find((name) => name.endsWith('_restrict_barber_rpc_grants.sql'))!;
    await db.exec(fs.readFileSync(path.join(DIR, migration), 'utf8'));
    for (const rpc of rpcs) {
      expect(await one(`select has_function_privilege('anon', $1::text, 'execute') as anon,
        has_function_privilege('authenticated', $1::text, 'execute') as authenticated`, [rpc]))
        .toEqual({ anon: false, authenticated: true });
    }
  });

  it('does not grant raw request access or the guest guard to browser roles', async () => {
    for (const role of ['anon', 'authenticated']) {
      expect(await one(`select has_table_privilege($1, 'shop_join_requests', 'SELECT') as can_read,
        has_table_privilege($1, 'shop_join_requests', 'INSERT') as can_insert,
        has_function_privilege($1, 'enforce_guest_booking_limits(uuid,text,timestamptz)', 'EXECUTE') as can_guard`, [role]))
        .toEqual({ can_read: false, can_insert: false, can_guard: false });
    }
    expect(await one(`select has_function_privilege('anon', 'request_shop_join(text,text,text)', 'EXECUTE') as anon,
      has_function_privilege('authenticated', 'request_shop_join(text,text,text)', 'EXECUTE') as authenticated`))
      .toEqual({ anon: false, authenticated: true });
  });

  it('new codes are 12 strong characters and only the owner can read them', async () => {
    const code = (await one<{ c: string }>(`select invite_code as c from shops where id = $1`, [shop]))!.c;
    expect(code).toMatch(/^[A-HJ-NP-Z2-9]{12}$/);
    await as(OWNER);
    expect((await one<{ c: string }>(`select shop_invite_code($1) as c`, [shop]))!.c).toBe(code);
    await as(C1);
    expect(await fails(`select shop_invite_code($1)`, [shop])).toMatch(/صاحب المحل/);
    expect(await one(`select request_shop_join('حد', '01077777777', 'ABC123')->>'status' as status`)).toEqual({ status: 'bad_code' });
  });

  it('a new shop gets its own strong code', async () => {
    await as(C3);
    const id = (await one<{ id: string }>(
      `select register_owner('مينا', '01033333333', 'صالون مينا', 'شبرا', 30.09, 31.24, '', array['مينا'], '{"hair":70}'::jsonb) as id`))!.id;
    const codes = (await db.query<{ c: string }>(`select invite_code as c from shops where id in ($1, $2)`, [id, shop])).rows.map((r) => r.c);
    expect(codes[0]).toMatch(/^[A-HJ-NP-Z2-9]{12}$/);
    expect(codes[0]).not.toBe(codes[1]);
  });

  it('requires owner approval before any staff access and supports existing codes', async () => {
    const applicant = '00000000-0000-0000-0000-000000009501';
    await db.query('insert into auth.users (id) values ($1)', [applicant]);
    await as(OWNER);
    const id = (await one<{ id: string }>(`select register_owner('سيد', '01055555555', 'صالون الأمن', '', 30, 31, '', array['سيد','حسام'], '{}'::jsonb) as id`))!.id;
    await db.query(`update shops set invite_code = 'GHJKMNPQ23' where id = $1`, [id]);
    const chair = (await one<{ id: string }>(`select id from chairs where shop_id = $1 and position = 1`, [id]))!.id;
    await as(applicant);
    const req = (await one<{ r: string }>(`select join_as_worker('حسام', '01095010000', 'ghjkmnpq23') as r`))!.r;
    expect(req).toBeTruthy();
    expect(await one(`select is_shop_staff($1) as staff`, [id])).toEqual({ staff: false });
    expect(await fails(`select shop_requests($1)`, [id])).toMatch(/مش مسموح/);
    expect(await fails(`select shop_join_decide($1, $2, true, $3)`, [id, req, chair])).toMatch(/صاحب المحل/);
    await as(C2);
    expect(await one(`select my_shop_join_requests() as requests`)).toEqual({ requests: [] });
    expect(await fails(`select shop_join_pending($1)`, [id])).toMatch(/صاحب المحل/);
    await as(OWNER);
    expect(await one(`select shop_join_pending($1) as requests`, [id])).toEqual({ requests: [{ id: req, name: 'حسام' }] });
    await one(`select shop_join_decide($1, $2, true, $3)`, [id, req, chair]);
    await as(applicant);
    expect(await one(`select is_shop_staff($1) as staff`, [id])).toEqual({ staff: true });
    expect(await one(`select profile_id from chairs where id = $1`, [chair])).toEqual({ profile_id: applicant });
  });

  it('records invalid codes before limiting and releases no permission on rejection', async () => {
    const applicant = '00000000-0000-0000-0000-000000009502';
    const limited = '00000000-0000-0000-0000-000000009503';
    await db.query('insert into auth.users (id) values ($1), ($2)', [applicant, limited]);
    const code = (await one<{ code: string }>(`select invite_code as code from shops where id = $1`, [shop]))!.code;
    await as(limited);
    for (let i = 0; i < 5; i++) {
      expect(await one(`select request_shop_join('حلاق', '01095020000', 'INVALID')->>'status' as status`)).toEqual({ status: 'bad_code' });
    }
    expect(await one(`select request_shop_join('حلاق', '01095020000', $1)->>'status' as status`, [code])).toEqual({ status: 'limited' });
    await as(applicant);
    const req = (await one<{ r: string }>(`select request_shop_join('حلاق', '01095020001', $1)->>'id' as r`, [code]))!.r;
    await as(OWNER); await one(`select shop_join_decide($1, $2, false)`, [shop, req]);
    await as(applicant);
    expect(await one(`select is_shop_staff($1) as staff, request_shop_join('حلاق', '01095020001', $2)->>'status' as status`, [shop, code]))
      .toEqual({ staff: false, status: 'rejected' });
  });
});

describe('shared rate limits', () => {
  it('allows up to the max per window, per key', async () => {
    const take = async (k: string) => (await one<{ ok: boolean }>(`select rate_take($1, 60, 3) as ok`, [k]))!.ok;
    expect([await take('t:a'), await take('t:a'), await take('t:a'), await take('t:a')]).toEqual([true, true, true, false]);
    expect(await take('t:b')).toBe(true);
    await db.query(`update rate_hits set at = now() - interval '2 minutes' where key = 't:a'`);
    expect(await take('t:a')).toBe(true);
  });
});

describe('haircut style and loyalty card', () => {
  it('the customer sets a style per person on their own request; the barber sees it', async () => {
    await as(C2);
    await db.query(`update tickets set status = 'cancelled' where customer_id = $1 and status in ('requested','booked','queued','called','serving')`, [C2]);
    const g = '00000000-0000-0000-0000-00000000ee77';
    await db.query(
      `insert into tickets (shop_id, customer_id, group_id, group_index, group_size, no, name, source, services, duration_min, price, status, queue_pos, requested_at)
       values ($1, $2, $3, 1, 2, 0, 'كريم', 'app', array['hair'], 30, 80, 'requested', 0, now()),
              ($1, $2, $3, 2, 2, 0, 'كريم · فرد 2', 'app', array['beard'], 15, 40, 'requested', 0, now())`, [shop, C2, g]);
    await as(C1);
    expect(await fails(`select set_request_style($1, '[{"style":"fade"}]'::jsonb)`, [g])).toMatch(/مش بتاعك/);
    await as(C2);
    expect(await fails(`select set_request_style($1, '[{"style":"Fade!!"}]'::jsonb)`, [g])).toMatch(/شكل القصة/);
    await db.query(`select set_request_style($1, '[{"style":"fade","note":"خفيف من فوق"},{"style":"beard_shape"}]'::jsonb)`, [g]);
    await as(OWNER);
    const r = (await one<{ r: { request_id: string; members: { style: string; note: string | null }[] }[] }>(`select shop_requests($1) as r`, [shop]))!.r
      .find((x) => x.request_id === g)!;
    expect(r.members.map((m) => [m.style, m.note])).toEqual([['fade', 'خفيف من فوق'], ['beard_shape', null]]);
    await db.query(`update tickets set status = 'cancelled' where group_id = $1`, [g]);
  });

  it('every 10th visit is free when the shop runs the card; closing it applies the discount', async () => {
    await as(OWNER);
    await db.query(`select shop_set_loyalty($1, true)`, [shop]);
    await db.query(`delete from reviews where customer_id = $1`, [C3]);
    await db.query(`delete from tickets where customer_id = $1`, [C3]);
    for (let i = 0; i < 9; i++) {
      await db.query(`insert into tickets (shop_id, customer_id, no, name, source, services, duration_min, price, status, queue_pos, finished_at)
                      values ($1, $2, 8000 + $3::int, 'مينا', 'app', array['hair'], 30, 90, 'paid', 8000 + $3::int, now())`, [shop, C3, i]);
    }
    await as(C3);
    expect((await one<{ l: { stamps: number; free_next: boolean } }>(`select shop_loyalty($1) as l`, [shop]))!.l).toMatchObject({ stamps: 9, free_next: true });
    expect((await one<{ l: { stamps: number }[] }>(`select my_loyalty() as l`))!.l[0].stamps).toBe(9);
    const tk = (await one<{ id: string }>(
      `insert into tickets (shop_id, customer_id, group_index, no, name, source, services, duration_min, price, status, queue_pos)
       values ($1, $2, 1, 8100, 'مينا', 'app', array['hair'], 30, 90, 'queued', 8100) returning id`, [shop, C3]))!.id;
    await as(OWNER);
    const acc = (await one<{ a: { id: string; free_visit: boolean }[] }>(`select shop_accepted($1) as a`, [shop]))!.a.find((x) => x.id === tk)!;
    expect(acc.free_visit).toBe(true);
    await db.query(`select shop_close_ticket($1, 'done')`, [tk]);
    expect(await one(`select status, pay_discount, paid_total from tickets where id = $1`, [tk])).toEqual({ status: 'paid', pay_discount: 90, paid_total: 0 });
    await as(C3);
    expect((await one<{ l: { stamps: number; free_next: boolean } }>(`select shop_loyalty($1) as l`, [shop]))!.l).toMatchObject({ stamps: 0, free_next: false });
    await as(OWNER);
    await db.query(`select shop_set_loyalty($1, false)`, [shop]);
    await as(C3);
    expect((await one<{ l: unknown }>(`select shop_loyalty($1) as l`, [shop]))!.l).toBeNull();
  });
});


describe('growth tools: offers, expenses, team, rebook, no-show pause, review replies, referrals', () => {
  it('offers go to past customers, once a week, owner only', async () => {
    await as(OWNER);
    const n = (await one<{ n: number }>(`select shop_offer_audience($1) as n`, [shop]))!.n;
    expect(n).toBeGreaterThanOrEqual(1);
    expect((await one<{ n: number }>(`select shop_offer_send($1, 'خصم 20%', 'الأسبوع ده بس على الحلاقة') as n`, [shop]))!.n).toBe(n);
    expect(await fails(`select shop_offer_send($1, 'تاني', 'عرض تاني')`, [shop])).toMatch(/كل أسبوع/);
    await as(C1);
    expect(await fails(`select shop_offer_send($1, 'هاك', 'هاك هاك')`, [shop])).toMatch(/صاحب المحل/);
  });

  it('expenses make the profit; per-barber numbers come from receipts', async () => {
    await as(OWNER);
    const d = (await one<{ d: string }>(`select ((now() at time zone 'Africa/Cairo')::date)::text as d`))!.d;
    await db.query(`select shop_receipt_create($1, '[{"name":"قص","price":100}]'::jsonb, 'street', '', null, 0, 'cash', 'سيد')`, [shop]);
    const before = (await one<{ r: { income: number; profit: number } }>(`select shop_report($1, $2::date, $2::date) as r`, [shop, d]))!.r;
    await db.query(`select shop_expense_add($1, 'bills', 150, 'كهربا')`, [shop]);
    expect(await fails(`select shop_expense_add($1, 'moon', 10)`, [shop])).toMatch(/نوع المصروف/);
    const r = (await one<{ r: { income: number; expenses: number; profit: number; by_barber: { barber: string; n: number }[] } }>(`select shop_report($1, $2::date, $2::date) as r`, [shop, d]))!.r;
    expect(r.expenses).toBeGreaterThanOrEqual(150);
    expect(r.profit).toBe(before.profit - 150);
    expect(r.by_barber.find((b) => b.barber === 'سيد')!.n).toBeGreaterThanOrEqual(1);
  });

  it('limits with codes: a service price up to 5,000, an expense up to a million; an expense can be edited', async () => {
    await as(OWNER);
    expect(await fails(`select shop_expense_add($1, 'bills', 2000000)`, [shop])).toMatch(/مليون/);
    const id = (await one<{ id: string }>(`select shop_expense_add($1, 'bills', 300, 'ميه') as id`, [shop]))!.id;
    await as(C1);
    expect(await fails(`select shop_expense_update($1, 'rent', 400, '')`, [id])).toMatch(/صاحب المحل/);
    await as(OWNER);
    await db.query(`select shop_expense_update($1, 'rent', 400, 'إيجار')`, [id]);
    expect(await one(`select category, amount, note from shop_expenses where id = $1`, [id])).toEqual({ category: 'rent', amount: 400, note: 'إيجار' });
    expect(await fails(`select shop_expense_update($1, 'rent', 2000000, '')`, [id])).toMatch(/مليون/);
    await db.query(`select shop_expense_delete($1)`, [id]);
    expect(await fails(`select shop_expense_update($1, 'rent', 10, '')`, [id])).toMatch(/مش موجود/);
    expect(await fails(`update shop_services set price = 9000 where shop_id = $1 and key = 'hair'`, [shop])).toMatch(/٥٬٠٠٠/);
  });

  it('team: owner sees invite code and members, sets roles; barbers check in and out', async () => {
    await as(OWNER);
    const t = (await one<{ t: { invite_code: string; members: { chair_id: string; linked: boolean; barber: string }[] } }>(`select shop_team($1) as t`, [shop]))!.t;
    expect(t.invite_code).toMatch(/^[A-HJ-NP-Z2-9]{12}$/);
    const worker = t.members.find((m) => m.linked && m.barber === 'كريم');
    if (worker) await db.query(`select shop_team_set($1, 'manager', 35)`, [worker.chair_id]);
    expect(await fails(`select shop_team_set($1, 'boss', 35)`, [t.members[0].chair_id])).toMatch(/الدور/);
    const fresh = (await one<{ c: string }>(`select shop_invite_reset($1) as c`, [shop]))!.c;
    expect(fresh).not.toBe(t.invite_code);
    if (worker) {
      await as(WORKER);
      await db.query(`select staff_check($1, true)`, [shop]);
      expect((await one<{ m: { in_since: string | null } }>(`select staff_me($1) as m`, [shop]))!.m.in_since).not.toBeNull();
      await db.query(`select staff_check($1, false)`, [shop]);
      expect((await one<{ m: { in_since: string | null } }>(`select staff_me($1) as m`, [shop]))!.m.in_since).toBeNull();
    }
    await as(C1);
    expect(await fails(`select shop_team($1)`, [shop])).toMatch(/صاحب المحل/);
  });

  it('three no-shows in a month pause new app bookings for a week', async () => {
    for (let i = 0; i < 3; i++) {
      await db.query(`insert into tickets (shop_id, customer_id, no, name, source, services, duration_min, price, status, queue_pos, called_at)
                      values ($1, $2, 7000 + $3::int, 'مينا', 'app', array['hair'], 30, 80, 'no_show', 7000 + $3::int, now() - interval '2 days')`, [shop, C3, i]);
    }
    expect(await fails(
      `insert into tickets (shop_id, customer_id, no, name, source, services, duration_min, price, status, queue_pos, requested_at)
       values ($1, $2, 0, 'مينا', 'app', array['hair'], 30, 80, 'requested', 0, now())`, [shop, C3])).toMatch(/موقوف مؤقتًا/);
    await db.query(`update tickets set called_at = now() - interval '40 days' where customer_id = $1 and status = 'no_show'`, [C3]);
  });

  it('rebook reminder after the period the customer picked, once, only when turned on', async () => {
    await db.query(`update tickets set created_at = now() - interval '60 days' where customer_id = $1`, [C3]);
    await db.query(`insert into tickets (shop_id, customer_id, no, name, source, services, duration_min, price, status, queue_pos, finished_at, created_at)
                    values ($1, $2, 7100, 'مينا', 'app', array['hair'], 30, 80, 'paid', 7100, now() - interval '21 days 6 hours', now() - interval '21 days 7 hours')`, [shop, C3]);
    // opt-in (Ehlaqly 2.0 decision 88): nothing until the customer turns it on
    expect((await one<{ n: number }>(`select rebook_tick() as n`))!.n).toBe(0);
    await as(C3);
    expect(await fails(`select my_haircut_reminder_set(10)`)).toMatch(/المدة/);
    await db.query(`select my_haircut_reminder_set(21)`);
    expect(await one(`select my_haircut_reminder() as d`)).toEqual({ d: 21 });
    await as(null);
    await db.query(`update tickets set rebook_nudged_at = null where customer_id = $1 and no = 7100`, [C3]);
    expect((await one<{ n: number }>(`select rebook_tick() as n`))!.n).toBeGreaterThanOrEqual(1);
    expect((await one<{ n: number }>(`select rebook_tick() as n`))!.n).toBe(0);
    await as(C3);
    await db.query(`select my_haircut_reminder_set(null)`);
    await as(null);
  });

  it('owner replies to reviews; admin hides an abusive one and the rating is recounted', async () => {
    await as(OWNER);
    const list = (await one<{ l: { ticket_id: string }[] }>(`select shop_review_list($1) as l`, [shop]))!.l;
    expect(list.length).toBeGreaterThanOrEqual(1);
    await db.query(`select shop_review_reply($1, 'شكرًا يا كريم، نورتنا')`, [list[0].ticket_id]);
    await as(null);
    // no public reply from the barber (R23.2): the public list never carries it
    expect((await one<{ r: { reply?: string }[] }>(`select shop_reviews($1) as r`, [shop]))!.r[0].reply).toBeUndefined();
    await as(OWNER);
    expect(await fails(`select admin_review_hide($1, true)`, [list[0].ticket_id])).toMatch(/مش مسموح/);
    await as(ADMIN);
    const before = (await one<{ n: number }>(`select rating_count as n from shops where id = $1`, [shop]))!.n;
    await db.query(`select admin_review_hide($1, true)`, [list[0].ticket_id]);
    expect((await one<{ n: number }>(`select rating_count as n from shops where id = $1`, [shop]))!.n).toBe(before - 1);
    await as(null);
    expect((await one<{ r: unknown[] }>(`select shop_reviews($1) as r`, [shop]))!.r.length).toBe(before - 1);
  });

  it('referral: the new shop adds a code before paying; the inviter gets a free month on its first real payment (20261212000136)', async () => {
    await as(OWNER);
    const code = (await one<{ c: string }>(`select shop_referral_code($1) as c`, [shop]))!.c;
    await as(C1);
    const mine = (await one<{ id: string }>(`select id from shops where owner_id = $1 order by created_at desc limit 1`, [C1]))!.id;
    await db.query(`delete from invoices where shop_id = $1`, [mine]);
    expect(await fails(`select shop_apply_referral($1, 'NOPE1234')`, [mine])).toMatch(/مش مظبوط/);
    expect((await one<{ n: string }>(`select shop_apply_referral($1, $2) as n`, [mine, code]))!.n).toBeTruthy();
    expect(await fails(`select shop_apply_referral($1, $2)`, [mine, code])).toMatch(/قبل كده/);
    await as(OWNER);
    const refEnd = (await one<{ e: string }>(`select period_end as e from subscriptions where shop_id = $1`, [shop]))!.e;
    const inv = (await one<{ id: string }>(`insert into invoices (shop_id, plan, cycle, usd, egp_per_usd, rate_date, egp, status) values ($1, 'pro', 'month', 10, 50, now(), 500, 'pending') returning id`, [mine]))!.id;
    await db.query(`select settle_invoice($1, true)`, [inv]);
    const after = (await one<{ e: string }>(`select period_end as e from subscriptions where shop_id = $1`, [shop]))!.e;
    expect(new Date(after).getTime() - new Date(refEnd).getTime()).toBeGreaterThan(27 * 86400000);
    expect(await one(`select kind, months, status from shop_rewards where shop_id = $1 and ref = $2`, [shop, mine])).toEqual({ kind: 'invite', months: 1, status: 'applied' });
    expect(await one(`select count(*)::int as n from shop_rewards where shop_id = $1`, [mine])).toEqual({ n: 0 });   // the admin set nothing for the invited shop
  });
});


describe('admin tools: numbers, all shops, badge, reviews, payments', () => {
  it('only the admin sees the numbers, the shop list, reviews and payment history', async () => {
    await as(OWNER);
    for (const sql of [`select admin_stats()`, `select admin_stats((now() at time zone 'Africa/Cairo')::date, (now() at time zone 'Africa/Cairo')::date)`, `select admin_shops('')`, `select admin_reviews()`, `select admin_payment_history()`]) {
      expect(await fails(sql)).toMatch(/مش مسموح/);
    }
    await as(ADMIN);
    const s = (await one<{ s: { shops: number; customers: number; by_day: unknown[]; days: number } }>(`select admin_stats(7) as s`))!.s;
    expect(s.days).toBe(7);
    expect(s.shops).toBeGreaterThanOrEqual(1);
    expect(s.customers).toBeGreaterThanOrEqual(1);
    const ranged = (await one<{ s: { from: string; to: string; previous: Record<string, number>; by_period: { day: string; bookings: number }[] } }>(
      `select admin_stats((now() at time zone 'Africa/Cairo')::date, (now() at time zone 'Africa/Cairo')::date) as s`))!.s;
    expect(ranged.from).toBe(ranged.to);
    expect(ranged.previous).toHaveProperty('bookings');
    expect(Array.isArray(ranged.by_period)).toBe(true);
    expect(ranged.by_period).toHaveLength(1);
    expect(ranged.by_period[0].day).toBe(ranged.from);
    expect(await fails(`select admin_stats((now() at time zone 'Africa/Cairo')::date, ((now() at time zone 'Africa/Cairo')::date - 1))`)).toMatch(/غير صالحة/);
    const list = (await one<{ l: { id: string; name: string; phone: string }[] }>(`select admin_shops('التجربة') as l`))!.l;
    expect(list.some((x) => x.id === shop)).toBe(true);
    expect((await one<{ l: unknown[] }>(`select admin_shops('01055555555') as l`))!.l.length).toBeGreaterThanOrEqual(1);
    expect((await one<{ l: unknown[] }>(`select admin_shops('مفيش محل بالاسم ده') as l`))!.l).toEqual([]);
    expect(Array.isArray((await one<{ l: unknown[] }>(`select admin_reviews() as l`))!.l)).toBe(true);
    expect(Array.isArray((await one<{ l: unknown[] }>(`select admin_payment_history() as l`))!.l)).toBe(true);
  });

  it('keeps platform money apart from shop sales and expected apart from collected (A3.10)', async () => {
    await as(ADMIN);
    type Money = { shop_sales_egp: number; platform_collected_egp: number; platform_expected_egp: number; platform_waiting_egp: number;
      revenue_period_egp: number; bucket: string; by_period: unknown[] };
    const today = `admin_stats(${CAIRO_TODAY}, ${CAIRO_TODAY})`;
    const read = async () => (await one<{ s: Money }>(`select ${today} as s`))!.s;
    await db.query('begin');
    try {
      await db.query(`update invoices set status = 'void' where shop_id = $1 and status = 'pending'`, [shop]);
      const base = await read();
      expect(base.bucket).toBe('day');
      // A shop's own cashier sale is shop money, never احلقلي revenue.
      await db.query(`insert into receipts (shop_id, no, source, items, total) values ($1, 990, 'street', '[{"name":"x","price":120}]', 120)`, [shop]);
      let s = await read();
      expect(s.shop_sales_egp - base.shop_sales_egp).toBe(120);
      expect(s.platform_collected_egp).toBe(base.platform_collected_egp);
      expect(s.revenue_period_egp).toBe(base.revenue_period_egp);
      // An issued plan invoice is expected, not collected; sending proof marks it waiting.
      await db.query(`insert into invoices (shop_id, plan, cycle, usd, egp_per_usd, rate_date, egp, status) values ($1, 'pro', 'month', 10, 50, now(), 500, 'pending')`, [shop]);
      s = await read();
      expect(s.platform_expected_egp - base.platform_expected_egp).toBe(500);
      expect(s.platform_waiting_egp).toBe(base.platform_waiting_egp);
      expect(s.platform_collected_egp).toBe(base.platform_collected_egp);
      // a manual report always carries its transfer picture (20261215174112_payment_proof_required.sql)
      await db.query(`insert into subscription_transfer_receipts (invoice_id, mime, image) select id, 'image/png', decode('89504e470d0a1a0a', 'hex') from invoices where shop_id = $1 and status = 'pending'`, [shop]);
      await db.query(`update invoices set submitted_at = now() where shop_id = $1 and status = 'pending'`, [shop]);
      expect((await read()).platform_waiting_egp - base.platform_waiting_egp).toBe(500);
      await db.query(`insert into invoices (shop_id, plan, cycle, usd, egp_per_usd, rate_date, egp, status, settled_at) values ($1, 'pro', 'month', 6, 50, now(), 300, 'paid', now())`, [shop]);
      s = await read();
      expect(s.platform_collected_egp - base.platform_collected_egp).toBe(300);
      expect(s.revenue_period_egp - base.revenue_period_egp).toBe(300);
      expect(s.shop_sales_egp - base.shop_sales_egp).toBe(120);
    } finally { await db.query('rollback'); }
    // «كل الوقت» starts in 1900 but draws only from the first real record, not ~1,500 empty months.
    const all = (await one<{ s: Money }>(`select admin_stats('1900-01-01', ${CAIRO_TODAY}) as s`))!.s;
    expect(all.bucket).toBe('month');
    expect(all.by_period.length).toBeLessThanOrEqual(24);
  });

  it('gives the admin plan states, urgent tasks and push health from real rows only (A3.10 part 2)', async () => {
    type Ops = { by_plan: { plan: string; trial: number; active: number; grace: number; ended: number; total: number }[];
      tasks: Record<string, number>; health: { push_backlog: number; push_failed_24h: number; push_sent_24h: number } };
    await as(OWNER);
    expect(await fails(`select admin_ops_summary()`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    const read = async () => (await one<{ s: Ops }>(`select admin_ops_summary() as s`))!.s;
    const base = await read();
    const shops = (await one<{ n: number }>(`select count(*)::int as n from shops s where deleted_at is null and not is_test_shop(s.id)`))!.n;
    expect(base.by_plan.reduce((a, p) => a + p.total, 0)).toBe(shops);
    for (const p of base.by_plan) expect(p.trial + p.active + p.grace + p.ended).toBe(p.total);
    await db.query('begin');
    try {
      await db.query(`update invoices set status = 'void' where shop_id = $1 and status = 'pending'`, [shop]);
      const zero = (await read()).tasks.payments_waiting;
      const waiting = (await one<{ id: string }>(`insert into invoices (shop_id, plan, cycle, usd, egp_per_usd, rate_date, egp, status) values ($1, 'pro', 'month', 10, 50, now(), 500, 'pending') returning id`, [shop]))!.id;
      await db.query(`insert into subscription_transfer_receipts (invoice_id, mime, image) values ($1, 'image/png', decode('89504e470d0a1a0a', 'hex'))`, [waiting]);
      await db.query(`update invoices set submitted_at = now() where id = $1`, [waiting]);
      const owner = (await one<{ id: string }>(`select owner_id as id from shops where id = $1`, [shop]))!.id;
      await db.query(`insert into notifications (user_id, kind, title, body, created_at) values ($1, 'info', 'x', 'y', now() - interval '10 minutes')`, [owner]);
      await db.query(`insert into notifications (user_id, kind, title, body, created_at, failed_at) values ($1, 'info', 'x', 'y', now() - interval '1 hour', now())`, [owner]);
      const s = await read();
      expect(s.tasks.payments_waiting - zero).toBe(1);
      expect(s.health.push_backlog - base.health.push_backlog).toBe(1);
      expect(s.health.push_failed_24h - base.health.push_failed_24h).toBe(1);
    } finally { await db.query('rollback'); }
    // Test shops never count.
    await db.query('begin');
    try {
      const owned = (await one<{ n: number }>(`select count(*)::int as n from shops o where o.deleted_at is null and o.owner_id = (select owner_id from shops where id = $1)`, [shop]))!.n;
      await db.query(`update profiles set phone = '01599990098' where id = (select owner_id from shops where id = $1)`, [shop]);
      const s = await read();
      expect(s.by_plan.reduce((a, p) => a + p.total, 0)).toBe(shops - owned);
    } finally { await db.query('rollback'); }
  });

  it('lets the platform team set from which number each urgent task alerts (V4 3.9)', async () => {
    type Alerts = { min: Record<string, number>; can_edit: boolean };
    await db.query('begin');
    try {
      const refused = async (sql: string, args: unknown[] = []) => {
        await db.query('savepoint s'); const m = await fails(sql, args); await db.query('rollback to savepoint s'); return m;
      };
      await as(OWNER);
      expect(await refused('select admin_ops_alerts()')).toMatch(/مش مسموح/);
      expect(await refused(`select admin_ops_alerts_save('{"shops_grace":5}')`)).toMatch(/مش مسموح/);
      expect(await one(`select has_function_privilege('anon','admin_ops_alerts()','execute') as r, has_function_privilege('anon','admin_ops_alerts_save(jsonb)','execute') as w,
        has_function_privilege('authenticated','admin_ops_alerts_save(jsonb)','execute') as staff`)).toEqual({ r: false, w: false, staff: true });
      await as(ADMIN);
      const read = async () => (await one<{ a: Alerts }>('select admin_ops_alerts() as a'))!.a;
      const first = await read();
      expect(first.can_edit).toBe(true);
      expect(Object.values(first.min)).toEqual(Array(6).fill(1));
      await db.query(`select admin_ops_alerts_save('{"shops_grace":5,"location_review":0}')`);
      await db.query(`select admin_ops_alerts_save('{"payments_waiting":2}')`);
      expect((await read()).min).toEqual({ ...first.min, shops_grace: 5, location_review: 0, payments_waiting: 2 });
      for (const bad of ['{"other":1}', '{"shops_grace":-1}', '{"shops_grace":1000}', '{"shops_grace":1.5}', '{"shops_grace":null}', '[1]']) {
        expect(await refused('select admin_ops_alerts_save($1::jsonb)', [bad])).toMatch(/حد التنبيه/);
      }
      expect(await refused('select admin_ops_alerts_save(null)')).toMatch(/حد التنبيه/);
      expect((await one<{ n: number }>(`select count(*)::int as n from platform_audit_log where target_table = 'app_settings' and target_id = 'ops_alerts'`))!.n).toBe(2);
    } finally { await db.query('rollback'); }
  });

  it('leaves the 0159999 test accounts and their shops out of the numbers and the shop list', async () => {
    await as(ADMIN);
    const before = (await one<{ s: { shops: number } }>(`select admin_stats(7) as s`))!.s.shops;
    const { phone, owned } = (await one<{ phone: string; owned: number }>(`select p.phone, (select count(*)::int from shops o where o.owner_id = p.id and o.deleted_at is null) as owned
      from shops s join profiles p on p.id = s.owner_id where s.id = $1`, [shop]))!;
    await db.query(`update profiles set phone = '01599990099' where id = (select owner_id from shops where id = $1)`, [shop]);
    try {
      expect((await one<{ s: { shops: number } }>(`select admin_stats(7) as s`))!.s.shops).toBe(before - owned);
      const list = (await one<{ l: { id: string }[] }>(`select admin_shops('') as l`))!.l;
      expect(list.some((x) => x.id === shop)).toBe(false);
    } finally {
      await db.query(`update profiles set phone = $2 where id = (select owner_id from shops where id = $1)`, [shop, phone]);
    }
    expect((await one<{ s: { shops: number } }>(`select admin_stats(7) as s`))!.s.shops).toBe(before);
    expect(await one(`select has_function_privilege('authenticated', 'is_test_shop(uuid)', 'execute') as a,
      has_function_privilege('anon', 'is_test_profile(uuid)', 'execute') as b`)).toEqual({ a: false, b: false });
  });

  it('the badge shows on the shop page and the nearby list', async () => {
    await as(OWNER);
    expect(await fails(`select admin_set_badge($1, true)`, [shop])).toMatch(/مش مسموح/);
    await as(ADMIN);
    await db.query(`select admin_set_badge($1, true)`, [shop]);
    await as(null);
    const slug = (await one<{ slug: string }>(`select slug from shops where id = $1`, [shop]))!.slug;
    const pub = (await one<{ p: { badge: boolean } | null }>(`select shop_public($1) as p`, [slug]))!.p;
    if (pub) expect(pub.badge).toBe(true);
    const near = await one<{ badge: boolean }>(`select badge from nearby_shops(29.96, 31.25, 5) where id = $1`, [shop]);
    if (near) expect(near.badge).toBe(true);
  });
});


describe('2.0 phase 0.5: my bookings and opening hours', () => {
  it('my_bookings lists only my own requests, grouped, with the right tab', async () => {
    const g1 = '00000000-0000-0000-0000-00000000aa01', g2 = '00000000-0000-0000-0000-00000000aa02';
    await db.query(`update tickets set status = 'cancelled' where customer_id = $1 and status in ('requested','booked','queued','called','serving')`, [C2]);
    await db.query(
      `insert into tickets (shop_id, customer_id, group_id, group_index, group_size, no, name, source, services, duration_min, price, status, queue_pos, requested_at)
       values ($1, $2, $3, 1, 2, 0, 'كريم', 'app', array['hair'], 30, 80, 'requested', 0, now()),
              ($1, $2, $3, 2, 2, 0, 'كريم · فرد 2', 'app', array['beard'], 15, 40, 'requested', 0, now()),
              ($1, $2, $4, 1, 1, 0, 'كريم', 'app', array['hair'], 30, 80, 'paid', 0, now() - interval '3 days')`, [shop, C2, g1, g2]);
    await as(C2);
    const list = (await one<{ b: { request_id: string; tab: string; people: number; price: number }[] }>(`select my_bookings() as b`))!.b;
    expect(list.find((x) => x.request_id === g1)).toMatchObject({ tab: 'upcoming', people: 2, price: 120 });
    expect(list.find((x) => x.request_id === g2)).toMatchObject({ tab: 'completed' });
    await as(C1);
    const other = (await one<{ b: { request_id: string }[] }>(`select my_bookings() as b`))!.b;
    expect(other.some((x) => x.request_id === g1)).toBe(false);
    await db.query(`update tickets set status = 'cancelled' where group_id = $1`, [g1]);
    await as(C2);
    expect((await one<{ b: { request_id: string; tab: string }[] }>(`select my_bookings() as b`))!.b.find((x) => x.request_id === g1)!.tab).toBe('cancelled');
    // decision 85: the barber who served a finished visit comes with its id, for «احجز عند حلاقك المعتاد»
    const chair = (await one<{ id: string; barber_name: string }>(`select id, barber_name from chairs where shop_id = $1 order by position limit 1`, [shop]))!;
    await db.query(`update tickets set chair_id = $2 where group_id = $1`, [g2, chair.id]);
    expect((await one<{ b: { request_id: string; barber_id: string; barber: string }[] }>(`select my_bookings() as b`))!.b.find((x) => x.request_id === g2))
      .toMatchObject({ barber_id: chair.id, barber: chair.barber_name });
    await db.query(`update tickets set chair_id = null where group_id = $1`, [g2]);
  });

  it('owner sets weekly hours; open-at handles past-midnight; slots and appointments follow them', async () => {
    const week = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dow: d, opens: '12:00', closes: '02:00', closed: d === 5 }));
    await as(C1);
    expect(await fails(`select shop_hours_set($1, $2::jsonb)`, [shop, JSON.stringify(week)])).toMatch(/صاحب المحل/);
    await as(OWNER);
    expect(await fails(`select shop_hours_set($1, '[]'::jsonb)`, [shop])).toMatch(/7 أيام/);
    await db.query(`select shop_hours_set($1, $2::jsonb)`, [shop, JSON.stringify(week)]);
    // Monday 2027-01-04 (dow 1) in Cairo
    const at = (s: string) => `${s}+02`;
    const open = async (ts: string) => (await one<{ o: boolean }>(`select shop_open_at($1, $2::timestamptz) as o`, [shop, at(ts)]))!.o;
    expect(await open('2027-01-04 11:30')).toBe(false);
    expect(await open('2027-01-04 12:00')).toBe(true);
    expect(await open('2027-01-04 23:30')).toBe(true);
    expect(await open('2027-01-05 01:30')).toBe(true);    // Monday night, after midnight
    expect(await open('2027-01-05 02:30')).toBe(false);
    expect(await open('2027-01-08 15:00')).toBe(false);   // Friday closed (dow 5)
    expect(await open('2027-01-09 01:00')).toBe(false);   // Friday's night closed too
    await as(null);
    expect(((await one<{ h: unknown[] }>(`select shop_hours_get($1) as h`, [shop]))!.h).length).toBe(7);
    // an appointment request outside the hours is refused
    expect(await fails(
      `insert into tickets (shop_id, customer_id, no, name, source, services, duration_min, price, status, queue_pos, requested_at, scheduled_at)
       values ($1, $2, 0, 'x', 'app', array['hair'], 30, 80, 'requested', 0, now(), $3::timestamptz)`, [shop, C3, at('2030-01-07 10:00')])).toMatch(/مقفول/);
    // the customer-facing hours text follows the per-day hours (one source)
    expect((await one<{ hours: string }>(`select hours from shops where id = $1`, [shop]))!.hours)
      .toBe('السبت لـ الخميس: ١٢ الضهر – ٢ بالليل · الجمعة: مقفول');
    await as(OWNER);
    await db.query(`delete from shop_hours where shop_id = $1`, [shop]);   // back to the default for other tests
  });

  it('hours words: every day the same reads «كل يوم»', async () => {
    expect((await one<{ t: string }>(`select hour_words('00:00') || ' / ' || hour_words('13:30') || ' / ' || hour_words('09:00') as t`))!.t)
      .toBe('١٢ بالليل / ١:٣٠ الضهر / ٩ الصبح');
  });
});

describe('2.0 phase 1: barber profiles, choosing a barber, favorites', () => {
  const chairs = async () => (await db.query<{ id: string; profile_id: string | null }>(
    `select id, profile_id from chairs where shop_id = $1 order by position`, [shop])).rows;

  it('a barber edits only their own profile; the owner edits any; prices stay the shop', async () => {
    const all = await chairs();
    // link the worker to the second chair (as joining with the invite code does)
    await as(WORKER); await one(`select ensure_profile('كريم الحلاق', '01066666666')`);
    await db.query(`update chairs set profile_id = $1 where id = $2`, [WORKER, all[1].id]);
    await as(WORKER);
    const me = (await one<{ m: { chair_id: string } }>(`select staff_me($1) as m`, [shop]))!.m;
    expect(me.chair_id).toBe(all[1].id);
    const p = (await one<{ p: { bio: string; skills: string[]; services: { key: string }[] } }>(
      `select barber_profile_update($1, $2::jsonb) as p`,
      [all[1].id, JSON.stringify({ bio: 'متخصص فيد', skills: ['فيد', 'فيد', 'دقن'], experience_years: 6, services: ['hair'], days_off: [5] })]))!.p;
    expect(p.bio).toBe('متخصص فيد');
    expect(p.skills.sort()).toEqual(['دقن', 'فيد']);
    expect(p.services.map((s) => s.key)).toEqual(['hair', 'beard', 'style']);   // fixed (2026-12-08): every barber does every shop service
    expect(await fails(`select barber_profile_update($1, '{"bio":"x"}'::jsonb)`, [all[0].id])).toMatch(/مش مسموح/);
    expect(await fails(`select barber_profile_update($1, '{"services":["nope"]}'::jsonb)`, [all[1].id])).toMatch(/الخدمة/);
    expect(await fails(`select barber_profile_update($1, '{"days_off":[0,1,2,3,4,5,6]}'::jsonb)`, [all[1].id])).toMatch(/الأسبوع/);
    expect(await fails(`select barber_profile_update($1, '{"photo_url":"javascript:x"}'::jsonb)`, [all[1].id])).toMatch(/الصورة/);
    // the barber cannot touch the shop prices
    expect(await fails(`select shop_edit($1, p_prices => '{"hair":1}'::jsonb)`, [shop])).toMatch(/صاحب المحل/);
    await as(C1);
    expect(await fails(`select barber_profile_get($1)`, [all[1].id])).toMatch(/مش مسموح/);
    await as(OWNER);
    await db.query(`select barber_profile_update($1, '{"bio":"صاحب المحل"}'::jsonb)`, [all[0].id]);
    // customers see shown barbers only, with the shop rating (no barber rating)
    await as(null);
    const list = (await one<{ b: { chair_id: string; bio: string; rating_avg?: number }[] }>(`select shop_barbers($1) as b`, [shop]))!.b;
    expect(list.map((b) => b.chair_id)).toEqual([all[0].id, all[1].id]);
    expect(list[1].rating_avg).toBeUndefined();
    const pub = (await one<{ b: { barber: string; shop: { slug: string; rating_avg: number } } }>(`select barber_public($1) as b`, [all[1].id]))!.b;
    expect(pub.shop.slug).toBeTruthy();
    await as(OWNER);
    await db.query(`select barber_profile_update($1, '{"active":false}'::jsonb)`, [all[0].id]);
    await as(null);
    expect((await one<{ b: unknown[] }>(`select shop_barbers($1) as b`, [shop]))!.b.length).toBe(1);
    expect((await one<{ b: unknown }>(`select barber_public($1) as b`, [all[0].id]))!.b).toBeNull();
  });

  it('booking a barber by name: hidden is refused; no per-barber services or days off (fixed 2026-12-08)', async () => {
    const all = await chairs();
    const ins = (chair: string, svc: string, at: string | null) => fails(
      `insert into tickets (shop_id, customer_id, no, name, source, services, duration_min, price, status, queue_pos, requested_at, scheduled_at, preferred_chair_id)
       values ($1, $2, 0, 'عمر', 'app', array[$3], 30, 80, 'requested', 0, now(), $4::timestamptz, $5)`, [shop, C1, svc, at, chair]);
    expect(await ins(all[0].id, 'hair', null)).toMatch(/مش متاح/);            // hidden
    expect(await ins(all[1].id, 'beard', '2030-01-12 15:00+02')).toBeNull();   // asked for hair only: kept empty
    expect(await ins(all[1].id, 'hair', '2030-01-11 15:00+02')).toBeNull();    // asked for Friday off: kept empty
    expect(await ins(all[1].id, 'hair', '2030-01-12 15:00+02')).toBeNull();        // Saturday fine
    await db.query(`delete from tickets where customer_id = $1 and preferred_chair_id = $2`, [C1, all[1].id]);
    await as(OWNER);
    await db.query(`select barber_profile_update($1, '{"active":true}'::jsonb)`, [all[0].id]);
  });

  it('favorites: no duplicates, private to their owner', async () => {
    const all = await chairs();
    await as(null);
    expect(await fails(`select favorite_set($1)`, [shop])).not.toBeNull();
    await as(C1);
    await db.query(`select favorite_set($1)`, [shop]);
    await db.query(`select favorite_set($1)`, [shop]);
    await db.query(`select favorite_set($1, $2)`, [shop, all[1].id]);
    expect(await fails(`select favorite_set($1, $2)`, [shop, '00000000-0000-0000-0000-0000000000ff'])).toMatch(/مش في المحل/);
    const mine = (await one<{ f: { chair_id: string | null }[] }>(`select my_favorites() as f`))!.f;
    expect(mine.length).toBe(2);
    expect((await one<{ i: { shops: string[]; chairs: string[] } }>(`select my_favorite_ids() as i`))!.i).toEqual({ shops: [shop], chairs: [all[1].id] });
    await as(C2);
    expect((await one<{ f: unknown[] }>(`select my_favorites() as f`))!.f).toEqual([]);
    await as(C1);
    await db.query(`select favorite_set($1, null, false)`, [shop]);
    expect((await one<{ f: unknown[] }>(`select my_favorites() as f`))!.f.length).toBe(1);
    await db.query(`select favorite_set($1, $2, false)`, [shop, all[1].id]);
  });
});

describe('custom services: a shop or one barber adds what they do', () => {
  const chairs = async () => (await db.query<{ id: string }>(`select id from chairs where shop_id = $1 order by position`, [shop])).rows;

  it('a barber adds their own service; it is booked with them only; the owner can add one for the shop', async () => {
    const all = await chairs();
    await as(WORKER);   // linked to the second chair in the phase 1 tests
    expect(await fails(`select custom_service_add($1, 'x', 50, 20)`, [all[1].id])).toMatch(/اسم الخدمة/);
    expect(await fails(`select custom_service_add($1, 'تحديد', 0, 20)`, [all[1].id])).toMatch(/السعر/);
    expect(await fails(`select custom_service_add($1, 'تحديد', 50, 20)`, [all[0].id])).toMatch(/مش مسموح/);
    expect(await fails(`select custom_service_add($1, 'قص شعر', 50, 20)`, [all[1].id])).toMatch(/موجودة/);
    const mine = (await one<{ k: string }>(`select custom_service_add($1, 'تحديد بالموس', 50, 20, false) as k`, [all[1].id]))!.k;
    expect(mine).toMatch(/^c[0-9a-f]{8}:تحديد بالموس$/);
    // a barber cannot make it shop-wide
    expect((await one<{ c: string | null }>(`select chair_id as c from service_catalog where key = $1`, [mine]))!.c).toBe(all[1].id);
    const prof = (await one<{ p: { custom: { key: string; editable: boolean }[]; services: { key: string }[] } }>(`select barber_profile_get($1) as p`, [all[1].id]))!.p;
    expect(prof.custom.find((x) => x.key === mine)?.editable).toBe(true);
    expect(prof.services.some((s) => s.key === mine)).toBe(true);
    // the shop still offers its fixed price list too (adding a custom one does not hide the rest)
    await as(null);
    expect((await one<{ o: boolean }>(`select svc_offered($1, 'hair') as o`, [shop]))!.o).toBe(true);
    expect((await one<{ o: boolean }>(`select svc_offered($1, $2) as o`, [shop, mine]))!.o).toBe(true);
    // the other barber by id (the list order changes with who works today)
    const first = (await one<{ b: { chair_id: string; services: { key: string }[] }[] }>(`select shop_barbers($1) as b`, [shop]))!.b.find((b) => b.chair_id !== all[1].id)!;
    expect(first.services.some((s) => s.key === mine)).toBe(false);   // not on the other barber
    expect((await one<{ c: { key: string; chair_id: string }[] }>(`select shop_custom_services($1) as c`, [shop]))!.c)
      .toContainEqual(expect.objectContaining({ key: mine, chair_id: all[1].id }));
    // booking it without that barber is refused; with them it is fine and priced
    const ins = (chair: string | null) => fails(
      `insert into tickets (shop_id, customer_id, no, name, source, services, duration_min, price, status, queue_pos, requested_at, scheduled_at, preferred_chair_id)
       values ($1, $2, 0, 'عمر', 'app', array[$3], 20, 50, 'requested', 0, now(), '2030-01-12 15:00+02', $4)`, [shop, C1, mine, chair]);
    expect(await ins(null)).toMatch(/حلاق معيّن/);
    expect(await ins(all[1].id)).toBeNull();
    await db.query(`delete from tickets where customer_id = $1 and $2 = any (services)`, [C1, mine]);
    expect((await one<{ p: number }>(`select svc_price(s, $2) as p from shops s where s.id = $1`, [shop, mine]))!.p).toBe(50);
    // other people cannot change it; the barber and the owner can
    await as(C1);
    expect(await fails(`select custom_service_update($1, 60, 20)`, [mine])).toMatch(/مش مسموح/);
    await as(WORKER);
    await db.query(`select custom_service_update($1, 60, 25)`, [mine]);
    await as(OWNER);
    const wide = (await one<{ k: string }>(`select custom_service_add($1, 'حمام كريم', 90, 30, false) as k`, [all[0].id]))!.k;
    expect((await one<{ c: string | null }>(`select chair_id as c from service_catalog where key = $1`, [wide]))!.c).toBeNull();
    await db.query(`select custom_service_delete($1)`, [mine]);
    await db.query(`select custom_service_delete($1)`, [wide]);
    expect((await one<{ n: number }>(`select count(*)::int as n from service_catalog where shop_id = $1`, [shop]))!.n).toBe(0);
  });
});

describe('recovery e-mail for «نسيت كلمة السر»', () => {
  it('only the server writes it; the owner reads it masked and can remove it; codes accept the e-mail purposes', async () => {
    // the server (service role, no RLS here) saves it after the code is checked
    await db.query(`insert into recovery_emails (user_id, email) values ($1, 'omar.test@gmail.com')`, [C1]);
    expect(await fails(`insert into recovery_emails (user_id, email) values ($1, 'not-an-email')`, [C2])).not.toBeNull();
    await as(C1);
    expect((await one<{ e: string }>(`select my_recovery_email() as e`))!.e).toBe('o***@gmail.com');
    await as(C2);
    expect((await one<{ e: string | null }>(`select my_recovery_email() as e`))!.e).toBeNull();
    await db.query(`select recovery_email_remove()`);   // C2 has none: nothing happens to C1's
    await as(C1);
    expect((await one<{ e: string | null }>(`select my_recovery_email() as e`))!.e).toBe('o***@gmail.com');
    await db.query(`select recovery_email_remove()`);
    expect((await one<{ e: string | null }>(`select my_recovery_email() as e`))!.e).toBeNull();
    await db.query(`insert into otp_codes (phone, purpose, code_hash, expires_at, email) values ('+201011111111', 'email_reset', 'x', now(), 'a@b.co')`);
    expect(await fails(`insert into otp_codes (phone, purpose, code_hash, expires_at) values ('+201011111111', 'other', 'x', now())`)).not.toBeNull();
  });
});

describe('more ways in: e-mail accounts, linking a phone, one account per number', () => {
  const MAIL = '00000000-0000-0000-0000-00000000ab01';
  const SQUAT = '00000000-0000-0000-0000-00000000ab02';
  const LINKED = '00000000-0000-0000-0000-00000000ab03';
  beforeAll(async () => {
    // the columns of Supabase's auth.users these functions read
    await db.exec(`alter table auth.users add column if not exists email text,
      add column if not exists email_confirmed_at timestamptz, add column if not exists last_sign_in_at timestamptz,
      add column if not exists raw_app_meta_data jsonb not null default '{}'`);
    await db.query(`insert into auth.users (id, email, email_confirmed_at) values ($1, 'mail.user@gmail.com', now())`, [MAIL]);
    // started outside the app before sign-ups on the alias were blocked (an old row: insert, then unconfirm)
    await db.query(`insert into auth.users (id, email, email_confirmed_at, raw_app_meta_data) values ($1, '201077777777@phone.ehlaqly.app', now(), '{"made_by":"ehlaqly-server"}')`, [SQUAT]);
    await db.query(`update auth.users set email_confirmed_at = null where id = $1`, [SQUAT]);
    await db.query(`insert into auth.users (id, email, email_confirmed_at) values ($1, 'linked@gmail.com', now())`, [LINKED]);
    await db.query(`update auth.users set email = '201011111111@phone.ehlaqly.app', email_confirmed_at = now() where id = $1`, [C1]);
  });

  it('codes can be for an e-mail alone (sign-up) or for linking a phone, never for nothing', async () => {
    await db.query(`insert into otp_codes (purpose, code_hash, expires_at, email) values ('email_signup', 'x', now(), 'new@gmail.com')`);
    await db.query(`insert into otp_codes (phone, purpose, code_hash, expires_at) values ('+201088888888', 'link', 'x', now())`);
    expect(await fails(`insert into otp_codes (purpose, code_hash, expires_at) values ('email_signup', 'x', now())`)).not.toBeNull();
    expect(await fails(`insert into otp_codes (phone, purpose, code_hash, expires_at) values ('0101', 'link', 'x', now())`)).not.toBeNull();
  });

  it('finds who owns a phone: its sign-in alias first, else a verified phone on a profile; unverified never counts', async () => {
    const owner = async (login: string, local: string) => (await one<{ u: string | null }>(`select phone_owner($1, $2) as u`, [login, local]))!.u;
    expect(await owner('201011111111@phone.ehlaqly.app', '01011111111')).toBe(C1);
    await as(LINKED); await one(`select ensure_profile('ليلى', '01066666666')`);
    expect(await owner('201066666666@phone.ehlaqly.app', '01066666666')).toBeNull();   // typed, not proven
    await db.query(`update profiles set phone_verified = true where id = $1`, [LINKED]);  // the server, after the code
    expect(await owner('201066666666@phone.ehlaqly.app', '01066666666')).toBe(LINKED);
    expect(await owner('201099999999@phone.ehlaqly.app', '01099999999')).toBeNull();
    expect((await one<{ e: string }>(`select auth_email_of($1) as e`, [LINKED]))!.e).toBe('linked@gmail.com');
  });

  it('only a sign-up nobody finished can be cleared: never confirmed, never signed in, no profile', async () => {
    const unfinished = async (u: string) => (await one<{ b: boolean }>(`select auth_user_unfinished($1) as b`, [u]))!.b;
    expect(await unfinished(SQUAT)).toBe(true);
    expect(await unfinished(MAIL)).toBe(false);     // confirmed
    expect(await unfinished(C1)).toBe(false);       // has a profile and a confirmed alias
    await db.query(`update auth.users set last_sign_in_at = now() where id = $1`, [SQUAT]);
    expect(await unfinished(SQUAT)).toBe(false);    // signed in once: never removed
  });

  it('only the server can make a phone-alias account: a public sign-up on @phone / @demo is refused at commit', async () => {
    const A = '00000000-0000-0000-0000-00000000ab10', B = '00000000-0000-0000-0000-00000000ab11', C = '00000000-0000-0000-0000-00000000ab12';
    const count = async (id: string) => (await one<{ n: number }>(`select count(*)::int as n from auth.users where id = $1`, [id]))!.n;
    // the public sign-up: an unconfirmed user on the alias domain
    expect(await fails(`insert into auth.users (id, email) values ('${A}', '201055555555@PHONE.ehlaqly.app')`)).toMatch(/made by the app only/);
    expect(await fails(`insert into auth.users (id, email) values ('${A}', '0000@demo.ehlaqly.app')`)).toMatch(/made by the app only/);
    expect(await count(A)).toBe(0);
    // a public sign-up while «confirm e-mail» is off: confirmed at once, still refused (refactor PR 6)
    expect(await fails(`insert into auth.users (id, email, email_confirmed_at) values ('${A}', '201055555557@phone.ehlaqly.app', now())`)).toMatch(/made by the app only/);
    expect(await count(A)).toBe(0);
    // the admin API with the server's mark (app_metadata, server key only): insert, then confirm, in one transaction
    await db.exec(`begin; insert into auth.users (id, email, raw_app_meta_data) values ('${B}', '201055555556@phone.ehlaqly.app', '{"made_by":"ehlaqly-server"}');
      update auth.users set email_confirmed_at = now() where id = '${B}'; commit;`);
    expect(await count(B)).toBe(1);
    // any other address is not touched (e-mail accounts confirm later with their code)
    await db.query(`insert into auth.users (id, email) values ($1, 'someone@gmail.com')`, [C]);
    expect(await count(C)).toBe(1);
  });

  it('restores the alias trigger on a restored auth schema without duplicating it', async () => {
    const repair = fs.readFileSync(path.join(DIR, '20261212104103_restore_alias_signup_trigger.sql'), 'utf8');
    await db.exec('begin');
    try {
      await db.exec('drop trigger block_alias_signup on auth.users');
      await db.exec(repair);
      await db.exec(repair);
      const trigger = await one<{ enabled: string; delayed: boolean }>(`
        select tgenabled as enabled, tgdeferrable and tginitdeferred as delayed
        from pg_trigger where tgrelid = 'auth.users'::regclass and tgname = 'block_alias_signup'
          and tgfoid = 'public.auth_block_alias_signup()'::regprocedure
      `);
      expect(trigger).toEqual({ enabled: 'O', delayed: true });
    } finally {
      await db.exec('rollback');
    }
  });

  it('public sign-up can never make an admin: a new profile is a customer, whatever it sends', async () => {
    await as(MAIL);
    const p = (await one<{ role: string }>(`select (ensure_profile('ضيف', '')).role as role`))!;
    expect(p.role).toBe('customer');
    expect((await one<{ a: boolean }>(`select is_admin() as a`))!.a).toBe(false);
  });

  it('«حسابي» link: a phone account links an e-mail that then signs in to it; one account per e-mail', async () => {
    const owner = async (e: string) => (await one<{ u: string | null }>(`select login_owner($1) as u`, [e]))!.u;
    expect(await owner('MAIL.user@gmail.com')).toBe(MAIL);          // its own sign-in address
    expect(await owner('c1.linked@gmail.com')).toBeNull();
    await db.query(`insert into recovery_emails (user_id, email) values ($1, 'C1.Linked@gmail.com')`, [C1]);   // the server, after the code
    expect(await owner('c1.linked@gmail.com')).toBe(C1);            // the linked e-mail signs in to the phone account
    // the same e-mail can't be linked to a second account (any case)
    expect(await fails(`insert into recovery_emails (user_id, email) values ($1, 'c1.linked@GMAIL.com')`, [LINKED])).toMatch(/unique|duplicate/i);
  });

  it('«حسابي» shows how the account signs in, the linked e-mail (masked) and the phone', async () => {
    // Supabase's auth.identities: one row per way in (email = password sign-in, google, facebook)
    await db.exec(`create table if not exists auth.identities (user_id uuid, provider text)`);
    await db.query(`insert into auth.identities values ($1, 'email'), ($2, 'google')`, [LINKED, MAIL]);
    await as(MAIL);
    expect((await one<{ w: Record<string, unknown> }>(`select my_sign_in_ways() as w`))!.w.login).toBe('social');   // Google only: no password
    await as(C1);
    const c1 = (await one<{ w: Record<string, unknown> }>(`select my_sign_in_ways() as w`))!.w;
    expect(c1.login).toBe('phone');
    expect(c1.email).toBe('C***@gmail.com');
    await as(LINKED);
    const l = (await one<{ w: Record<string, unknown> }>(`select my_sign_in_ways() as w`))!.w;
    expect(l).toMatchObject({ login: 'email', email: null, phone: '01066666666', phone_verified: true });
  });

  it('a linked phone can be removed, but never the number a phone account signs in with', async () => {
    await as(C1);
    expect(await fails(`select phone_unlink()`)).toMatch(/مينفعش تشيله/);
    await as(LINKED);
    await one(`select phone_unlink()`);
    expect(await one(`select phone, phone_verified from profiles where id = $1`, [LINKED])).toEqual({ phone: null, phone_verified: false });
    expect((await one<{ u: string | null }>(`select phone_owner('201066666666@phone.ehlaqly.app', '01066666666') as u`))!.u).toBeNull();
  });
});

describe('POS: services, products, drinks, one-call sale, customers and sales report', () => {
  // since phase 08 the till, the customer book, shifts and shop-wide reports need a role: the worker is a manager here
  const workerRole = (r: string) => db.query(`update chairs set role = $2 where shop_id = $1 and profile_id = $3`, [shop, r, WORKER]);
  beforeAll(() => workerRole('manager'));
  afterAll(() => workerRole('barber'));
  const day = `(now() at time zone 'Africa/Cairo')::date`;
  const sell = async (key: string, lines: unknown[], extra: Record<string, unknown> = {}) =>
    (await one<{ r: Record<string, unknown> }>(
      `select pos_sell(p_shop => $1, p_key => $2, p_lines => $3::jsonb, p_discount => $4, p_pay => $5, p_customer => $6,
                       p_name => $7, p_phone => $8, p_ticket => $9) as r`,
      [shop, key, JSON.stringify(lines), extra.discount ?? 0, extra.pay ?? 'cash', extra.customer ?? null,
       extra.name ?? '', extra.phone ?? null, extra.ticket ?? null]))!.r;
  const stock = async (id: string) => (await one<{ s: number }>(`select stock as s from shop_items where id = $1`, [id]))!.s;
  const report = async () => (await one<{ r: { customers: number; income: number } }>(`select shop_report($1, ${day}, ${day}) as r`, [shop]))!.r;
  type Sales = { invoices: number; total: number; average: number; voided: number; by_kind: Record<string, number>;
    by_pay: Record<string, { n: number }>; top_products: { name: string; n: number }[]; top_services: { name: string }[] };
  const sales = async () => (await one<{ r: Sales }>(`select shop_sales_report($1, ${day}, ${day}) as r`, [shop]))!.r;
  let gel = '', tea = '';
  let base: Sales;

  it('services get a description, a photo and an on/off switch; off = not offered, still listed', async () => {
    await as(WORKER);
    expect(await fails(`select shop_service_save($1, 'hair', 90)`, [shop])).toMatch(/صاحب المحل/);
    await as(OWNER);
    base = await sales();
    await db.query(`select shop_service_save($1, 'hair', 80)`, [shop]);
    expect(await fails(`select shop_service_save($1, 'hair', 90, true, '', 'https://evil.com/x.jpg')`, [shop])).toMatch(/الصورة/);
    await db.query(`select shop_service_save($1, 'beard', 45, false, 'دقن بالموس')`, [shop]);
    expect((await one<{ o: boolean }>(`select svc_offered($1, 'beard') as o`, [shop]))!.o).toBe(false);
    expect((await one<{ o: boolean }>(`select svc_offered($1, 'hair') as o`, [shop]))!.o).toBe(true);
    const list = (await one<{ l: { key: string; active: boolean; description: string; price: number; listed: boolean }[] }>(`select shop_service_list($1) as l`, [shop]))!.l;
    expect(list.find((s) => s.key === 'beard')).toMatchObject({ active: false, description: 'دقن بالموس', price: 45, listed: true });
    await db.query(`select shop_service_save($1, 'beard', 40, true, 'دقن بالموس')`, [shop]);
    expect((await one<{ o: boolean }>(`select svc_offered($1, 'beard') as o`, [shop]))!.o).toBe(true);
  });

  it('products and drinks: the owner manages them, the cost is the owner\'s, stock changes only by moves', async () => {
    await as(WORKER);
    expect(await fails(`select shop_item_save($1, null, 'product', 'جل', 50)`, [shop])).toMatch(/صاحب المحل/);
    await as(OWNER);
    const g = (await one<{ i: { id: string; stock: number } }>(
      `select shop_item_save($1, null, 'product', 'جل شعر', 60, p_cost => 35, p_category => 'شعر', p_opening_stock => 3, p_low_stock => 2) as i`, [shop]))!.i;
    gel = g.id; expect(g.stock).toBe(3);
    tea = (await one<{ i: { id: string } }>(`select shop_item_save($1, null, 'drink', 'شاي', 10, p_track_stock => false) as i`, [shop]))!.i.id;
    expect(await fails(`select shop_item_stock($1, -10, 'adjust')`, [gel])).toMatch(/أقل من صفر/);
    await db.query(`select shop_item_stock($1, 2, 'restock', 'وصلت كرتونة')`, [gel]);
    await as(WORKER);
    const seen = (await one<{ l: { id: string; cost: number | null; stock: number }[] }>(`select shop_item_list($1) as l`, [shop]))!.l;
    expect(seen.find((x) => x.id === gel)).toMatchObject({ cost: null, stock: 5 });
    expect(await fails(`select shop_item_stock($1, 5)`, [gel])).toMatch(/صاحب المحل/);
    await as(C1);
    expect(await fails(`select shop_item_list($1)`, [shop])).toMatch(/مش مسموح/);
    for (const t of ['shop_items', 'stock_moves', 'shop_customers']) {
      expect((await one<{ r: boolean }>(`select relrowsecurity as r from pg_class where relname = $1`, [t]))!.r).toBe(true);
    }
  });

  it('a sale is one call: priced on the server, stock taken once, a retry returns the same invoice', async () => {
    await as(WORKER);
    const usedBefore = await used();
    const lines = [{ kind: 'service', key: 'hair', qty: 1 }, { kind: 'product', item_id: gel, qty: 2 }, { kind: 'drink', item_id: tea, qty: 2 }];
    const r = await sell('sale-0000001', lines, { discount: 10, pay: 'wallet', name: 'حسن', phone: '01077777777' });
    expect(r).toMatchObject({ total: 80 + 120 + 20 - 10, discount: 10, pay_method: 'wallet', source: 'regular', shop_name: expect.stringContaining('صالون') });
    const again = await sell('sale-0000001', lines, { discount: 10, pay: 'wallet' });
    expect(again).toMatchObject({ id: r.id, no: r.no, repeat: true });
    expect(await stock(gel)).toBe(3);
    expect((await one<{ n: number }>(`select count(*)::int as n from stock_moves where item_id = $1 and reason = 'sale'`, [gel]))!.n).toBe(1);
    expect(await used()).toBe(usedBefore);   // never counted on the plan
    const L = (x: unknown[]) => JSON.stringify(x);
    expect(await fails(`select pos_sell($1, 'sale-0000002', $2::jsonb)`, [shop, L([{ kind: 'product', item_id: gel, qty: 9 }])])).toMatch(/المخزون مش مكفي/);
    expect(await stock(gel)).toBe(3);   // rolled back
    expect(await fails(`select pos_sell($1, 'sale-0000002', '[]'::jsonb)`, [shop])).toMatch(/السلة فاضية/);
    expect(await fails(`select pos_sell($1, 'sale-0000002', $2::jsonb, 999)`, [shop, L([{ kind: 'drink', item_id: tea }])])).toMatch(/الخصم/);
    expect(await fails(`select pos_sell($1, 'sale-0000002', $2::jsonb)`, [shop, L([{ kind: 'drink', item_id: gel }])])).toMatch(/صنف مش معروف/);
    expect(await fails(`select pos_sell($1, 'x', $2::jsonb)`, [shop, L([{ kind: 'drink', item_id: tea }])])).toMatch(/مفتاح/);
    expect(await fails(`select pos_sell($1, 'sale-0000002', $2::jsonb, p_pay => 'bitcoin')`, [shop, L([{ kind: 'drink', item_id: tea }])])).toMatch(/طريقة دفع/);
    await as(C1);
    expect(await fails(`select pos_sell($1, 'sale-0000003', $2::jsonb)`, [shop, L([{ kind: 'drink', item_id: tea }])])).toMatch(/مش مسموح/);
    // the phone put the customer in the shop's book
    await as(WORKER);
    const found = (await one<{ l: { id: string; visits: number; spent: number }[] }>(`select shop_customer_search($1, '0107777') as l`, [shop]))!.l;
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ visits: 1, spent: 210 });
  });

  it('a booking opens in the POS, is closed and paid by the sale, and can never be sold twice', async () => {
    await clearQueue();
    const t = (await one<{ id: string }>(
      `insert into tickets (shop_id, no, name, phone, source, services, duration_min, price, status, queue_pos)
       values ($1, 900, 'زبون الحجز', '01088888888', 'walk_in', array['hair'], 30, 80, 'queued', 900) returning id`, [shop]))!.id;
    await as(WORKER);
    const before = await report();
    const r = await sell('sale-tkt-0001', [{ kind: 'service', key: 'hair' }, { kind: 'drink', item_id: tea }], { ticket: t, pay: 'card' });
    expect(r).toMatchObject({ ticket_id: t, total: 90, source: 'app', source_kind: 'direct', customer_name: 'زبون الحجز' });
    expect(await one(`select status, paid_total, pay_method from tickets where id = $1`, [t])).toEqual({ status: 'paid', paid_total: 90, pay_method: 'card' });
    const L = JSON.stringify([{ kind: 'service', key: 'hair' }]);
    expect(await fails(`select pos_sell($1, 'sale-tkt-0002', $2::jsonb, p_ticket => $3)`, [shop, L, t])).toMatch(/اتعمله فاتورة/);
    expect(await fails(`select shop_receipt_create($1, '[{"key":"hair"}]'::jsonb, 'app', p_ticket => $2)`, [shop, t])).toMatch(/اتعمله فاتورة/);
    // the old report counts it once (the invoice), not the finished booking too
    const after = await report();
    expect(after.customers - before.customers).toBe(1);
    expect(after.income - before.income).toBe(90);
  });

  it('invoices are never deleted: voiding keeps the record, gives the stock back and leaves the reports', async () => {
    await as(WORKER);
    const before = await sales();
    const r = await sell('sale-void-001', [{ kind: 'product', item_id: gel, qty: 1 }]);
    expect(await stock(gel)).toBe(2);
    expect(await fails(`delete from receipts where id = $1`, [r.id])).toMatch(/مبتتمسحش/);
    await db.query(`select pos_void($1, 'غلط')`, [r.id]);
    await db.query(`select pos_void($1, 'غلط')`, [r.id]);   // twice is harmless
    expect(await stock(gel)).toBe(3);
    expect((await one<{ v: string | null }>(`select voided_at as v from receipts where id = $1`, [r.id]))!.v).not.toBeNull();
    const after = await sales();
    expect(after).toMatchObject({ invoices: before.invoices, total: before.total });
    expect(after.voided).toBe(before.voided + 1);
    // the old «delete» button cancels too
    const old = (await one<{ r: { id: string } }>(`select shop_receipt_create($1, '[{"key":"hair"}]'::jsonb, 'street') as r`, [shop]))!.r;
    await as(OWNER);
    await db.query(`select shop_receipt_delete($1)`, [old.id]);
    expect((await one<{ n: number }>(`select count(*)::int as n from receipts where id = $1 and voided_at is not null`, [old.id]))!.n).toBe(1);
  });

  it('the sales report and the dashboard read real invoices: by kind, by payment, top items, average', async () => {
    await as(WORKER);
    const s = await sales();
    expect(s.invoices - base.invoices).toBe(2);
    expect(s.total - base.total).toBe(300);
    if (!base.invoices) expect(s.average).toBe(150);
    expect(s.by_kind.service - base.by_kind.service).toBe(160);
    expect(s.by_kind.product - base.by_kind.product).toBe(120);
    expect(s.by_kind.drink - base.by_kind.drink).toBe(30);
    expect(s.by_pay.wallet.n).toBe(1);
    expect(s.by_pay.card.n - (base.by_pay.card?.n ?? 0)).toBe(1);
    expect(s.top_products).toEqual([expect.objectContaining({ name: 'شاي', kind: 'drink', n: 3 }), expect.objectContaining({ name: 'جل شعر', kind: 'product', n: 2 })]);
    expect(s.top_services[0].name).toBe('قص شعر');
    const d = (await one<{ d: { sales: { total: number }; served: number; upcoming: unknown[]; free_slots: number } }>(`select shop_dashboard($1) as d`, [shop]))!.d;
    expect(d.sales.total).toBe(s.total);
    expect(d.served).toBeGreaterThanOrEqual(2);
    expect(Array.isArray(d.upcoming)).toBe(true);
    expect(typeof d.free_slots).toBe('number');
    await as(C2);
    expect(await fails(`select shop_dashboard($1)`, [shop])).toMatch(/مش مسموح/);
    expect(await fails(`select shop_sales_report($1, ${day}, ${day})`, [shop])).toMatch(/مش مسموح/);
  });

  it('customer book: add, search by name or phone, private notes, history and total spent; other people can\'t read it', async () => {
    await as(WORKER);
    expect(await fails(`select shop_customer_save($1, null, '', '')`, [shop])).toMatch(/اسم الزبون/);
    expect(await fails(`select shop_customer_save($1, null, 'حد', '0107777777')`, [shop])).toMatch(/رقم/);
    expect(await fails(`select shop_customer_save($1, null, 'تاني', '01077777777')`, [shop])).toMatch(/متسجل/);
    const c = (await one<{ c: { id: string } }>(`select shop_customer_save($1, null, 'سامح', '01099999999', 'بيحب الدقن قصيرة') as c`, [shop]))!.c;
    const byName = (await one<{ l: { id: string }[] }>(`select shop_customer_search($1, 'سامح') as l`, [shop]))!.l;
    expect(byName.map((x) => x.id)).toContain(c.id);
    await sell('sale-cust-001', [{ kind: 'service', key: 'hair' }], { customer: c.id });
    const g = (await one<{ g: { notes: string; visits: number; spent: number; invoices: unknown[]; top: { name: string }[] } }>(`select shop_customer_get($1) as g`, [c.id]))!.g;
    expect(g).toMatchObject({ notes: 'بيحب الدقن قصيرة', visits: 1, spent: 80 });
    expect(g.top[0].name).toBe('قص شعر');
    await as(C3);
    expect(await fails(`select shop_customer_get($1)`, [c.id])).toMatch(/مش مسموح/);
    expect(await fails(`select shop_customer_search($1)`, [shop])).toMatch(/مش مسموح/);
  });

  // ---- review fixes (20261205000000_pos_fixes.sql)
  const doneTicket = async (no: number, price: number, services: string[]) => (await one<{ id: string }>(
    `insert into tickets (shop_id, no, name, phone, source, services, duration_min, price, status, queue_pos, finished_at)
     values ($1, $2::int, 'زبون ' || $2::int, null, 'walk_in', $3::text[], 30, $4::int, 'done', $2::int, now()) returning id`, [shop, no, services, price]))!.id;

  it('search by name returns only the matching customers, not everyone with a phone', async () => {
    await as(WORKER);
    const all = (await one<{ l: { id: string }[] }>(`select shop_customer_search($1) as l`, [shop]))!.l;
    expect(all.length).toBeGreaterThan(1);   // other customers with phones exist
    const byName = (await one<{ l: { name: string }[] }>(`select shop_customer_search($1, 'سامح') as l`, [shop]))!.l;
    expect(byName.length).toBeGreaterThan(0);
    expect(byName.every((x) => x.name.includes('سامح'))).toBe(true);
    expect((await one<{ l: unknown[] }>(`select shop_customer_search($1, 'مفيش حد بالاسم ده') as l`, [shop]))!.l).toEqual([]);
  });

  it('a voided booking invoice does not come back as income through the booking', async () => {
    await as(WORKER);
    const before = await report();
    const t = await doneTicket(901, 80, ['hair']);
    const r = await sell('sale-void-tkt-01', [{ kind: 'service', key: 'hair' }], { ticket: t });
    expect((await report()).income - before.income).toBe(80);
    await db.query(`select pos_void($1, 'الزبون مدفعش')`, [r.id]);
    expect((await report()).income - before.income).toBe(0);
    // billed again, corrected: counted once, at the new invoice
    await sell('sale-void-tkt-02', [{ kind: 'service', key: 'hair' }], { ticket: t, discount: 10 });
    expect((await report()).income - before.income).toBe(70);
  });

  it('a booking is billed at the booked price, not today\'s; extra units at today\'s price', async () => {
    await as(WORKER);
    const now = (await one<{ p: number }>(`select svc_price(s, 'hair') as p from shops s where s.id = $1`, [shop]))!.p;
    const t = await doneTicket(902, now - 15, ['hair']);   // booked before a price rise
    const r = await sell('sale-booked-001', [{ kind: 'service', key: 'hair', qty: 2 }], { ticket: t });
    expect(r.total).toBe(now - 15 + now);
    expect((r.items as { price: number; qty: number }[]).map((l) => [l.price, l.qty])).toEqual([[now - 15, 1], [now, 1]]);
    // a walk-in sale (no booking) is still at today's price
    expect((await sell('sale-booked-002', [{ kind: 'service', key: 'hair' }])).total).toBe(now);
  });
});

describe('POS review, minor fixes (20261206000000_pos_input_checks.sql)', () => {
  const day = `(now() at time zone 'Africa/Cairo')::date`;
  const sellRaw = (key: string, lines: string) => db.query(`select pos_sell($1, $2, $3::jsonb) as r`, [shop, key, lines]);

  it('malformed cart values get the Arabic message, not a raw cast error', async () => {
    await as(OWNER);
    expect(await fails(`select pos_sell($1, 'sale-bad-0001', '[{"kind":"service","key":"hair","qty":"1.5"}]'::jsonb)`, [shop])).toMatch(/الكمية من 1 لـ 99/);
    expect(await fails(`select pos_sell($1, 'sale-bad-0002', '[{"kind":"drink","item_id":"not-a-uuid"}]'::jsonb)`, [shop])).toMatch(/صنف مش معروف/);
    expect(await fails(`select pos_sell($1, 'sale-bad-0003', '[{"kind":"custom","name":"هدية","price":"12.5"}]'::jsonb)`, [shop])).toMatch(/السعر مش مظبوط/);
  });

  it('custom lines are their own kind in the sales report, not service income', async () => {
    await as(OWNER);
    const rep = async () => (await one<{ r: { by_kind: Record<string, number> } }>(`select shop_sales_report($1, ${day}, ${day}) as r`, [shop]))!.r.by_kind;
    const before = await rep();
    await sellRaw('sale-custom-001', '[{"kind":"custom","name":"كارت هدية","price":200}]');
    const after = await rep();
    expect(after.custom - (before.custom ?? 0)).toBe(200);
    expect(after.service - before.service).toBe(0);
  });
});

describe('plan prices: one source (the plans table)', () => {
  it('plans_public is what every screen shows, and a price change in the table shows everywhere', async () => {
    type P = { key: string; monthly_tickets: number | null; month: { egp: number; intro_egp: number | null; intro_pct: number }; year: { egp: number } };
    const read = async () => (await one<{ p: P[] }>(`select plans_public() as p`))!.p;
    const before = await read();
    expect(before.map((p) => p.key)).toEqual(['system', 'start', 'pro', 'chain']);
    expect(before.find((p) => p.key === 'start')).toMatchObject({ monthly_tickets: 500, month: { egp: 500, intro_egp: 250, intro_pct: 50 }, year: { egp: 5000 } });
    await db.query(`update plans set usd = 12 where key = 'start'`);   // the owner raises «محل بسيط»
    const after = (await read()).find((p) => p.key === 'start');
    expect(after).toMatchObject({ month: { egp: 600, intro_egp: 300 }, year: { egp: 6000 } });
    await db.query(`update plans set usd = 10 where key = 'start'`);
  });
});

describe('#18: a customer deletes their own account; barbers cannot', () => {
  const GONE = '00000000-0000-0000-0000-0000000000d1';
  it('wipes the personal data, cancels live bookings, keeps the shop\'s records without a name, and is safe to repeat', async () => {
    await db.query('insert into auth.users values ($1)', [GONE]);
    await as(GONE);
    await one(`select ensure_profile('سارة المحذوفة', '01044444444')`);
    await db.query(`insert into favorites (customer_id, shop_id) values ($1, $2)`, [GONE, shop]);
    await db.query(`insert into push_tokens (token, user_id) values ('tok-gone', $1)`, [GONE]);
    const r = (await one<{ r: { ticket_ids: string[] } }>(`select book($1, '[["hair"]]'::jsonb) as r`, [shop]))!.r;
    const t = r.ticket_ids[0];

    await db.query(`select delete_my_account()`);
    expect(await one(`select full_name, phone, phone_verified, deleted_at is not null as gone from profiles where id = $1`, [GONE]))
      .toEqual({ full_name: 'زبون', phone: null, phone_verified: false, gone: true });
    expect(await one(`select status, name, phone from tickets where id = $1`, [t])).toEqual({ status: 'cancelled', name: 'زبون', phone: null });
    expect((await one<{ n: number }>(`select (select count(*) from favorites where customer_id = $1) + (select count(*) from push_tokens where user_id = $1) as n`, [GONE]))!.n).toBe(0);
    await db.query(`select delete_my_account()`);   // repeating is harmless
    // the phone is free for a new account
    const NEW = '00000000-0000-0000-0000-0000000000d2';
    await db.query('insert into auth.users values ($1)', [NEW]);
    await as(NEW);
    expect((await one<{ phone: string }>(`select (ensure_profile('سارة', '01044444444')).phone as phone`))!.phone).toBe('01044444444');
  });

  it('a barber, a shop owner or the admin is refused and pointed to the request', async () => {
    await as(OWNER);
    expect(await fails(`select delete_my_account()`)).toMatch(/إدارة احلقلي/);
    await as(WORKER);
    expect(await fails(`select delete_my_account()`)).toMatch(/إدارة احلقلي/);
    await as(ADMIN);
    expect(await fails(`select delete_my_account()`)).toMatch(/إدارة احلقلي/);
    await as(null);
    expect(await fails(`select delete_my_account()`)).toMatch(/سجل دخول/);
  });
});

describe('admin edits plan prices from the dashboard (20261208000000_admin_plan_prices.sql)', () => {
  type A = { key: string; egp_month: number; egp_per_usd: number; monthly_tickets: number | null; discount_pct: number };
  it('the admin reads and sets price, limit and discount; every screen follows', async () => {
    await as(ADMIN);
    const list = (await one<{ p: A[] }>(`select admin_plans() as p`))!.p;
    expect(list.find((p) => p.key === 'start')).toMatchObject({ egp_month: 500, egp_per_usd: 50, monthly_tickets: 500, discount_pct: 50 });
    const r = (await one<{ r: A }>(`select admin_set_plan('start', 650, 800, 25) as r`))!.r;
    expect(r).toMatchObject({ key: 'start', egp_month: 650, monthly_tickets: 800, discount_pct: 25 });
    const pub = (await one<{ p: { key: string; monthly_tickets: number | null; month: { egp: number; intro_pct: number }; year: { egp: number } }[] }>(`select plans_public() as p`))!.p.find((x) => x.key === 'start');
    expect(pub).toMatchObject({ monthly_tickets: 800, month: { egp: 650, intro_pct: 25 }, year: { egp: 6500 } });
    await one(`select admin_set_plan('start', 500, null, 50)`);
    expect((await one<{ t: number | null }>(`select monthly_tickets as t from plans where key = 'start'`))!.t).toBeNull();
    await one(`select admin_set_plan('start', 500, 500, 50)`);
  });

  it('bad values get an Arabic message; nobody but the admin may read or change', async () => {
    await as(ADMIN);
    expect(await fails(`select admin_set_plan('start', 520, 500, 50)`)).toMatch(/مضاعفات 50/);
    expect(await fails(`select admin_set_plan('start', 0, 500, 50)`)).toMatch(/السعر/);
    expect(await fails(`select admin_set_plan('start', 500, 0, 50)`)).toMatch(/عدد العملاء/);
    expect(await fails(`select admin_set_plan('start', 500, 500, 95)`)).toMatch(/خصم/);
    expect(await fails(`select admin_set_plan('nope', 500, 500, 0)`)).toMatch(/مش موجودة/);
    for (const who of [OWNER, C1, null]) {
      await as(who);
      expect(await fails(`select admin_plans()`)).toMatch(/مش مسموح/);
      expect(await fails(`select admin_set_plan('start', 1000, 500, 50)`)).toMatch(/مش مسموح/);
    }
    expect((await one<{ usd: number }>(`select usd from plans where key = 'start'`))!.usd).toBe(10);
  });
});

describe('scheduled clean-up (20261208000100_housekeeping.sql)', () => {
  it('deletes day-old codes and checks and 90-day-old notifications, keeps the fresh ones', async () => {
    await db.exec(`delete from otp_codes; delete from wa_checks`);
    await db.query(`insert into otp_codes (phone, purpose, code_hash, expires_at, created_at) values
      ('+201011111111', 'signup', 'x', now(), now() - interval '2 days'), ('+201011111112', 'signup', 'x', now(), now())`);
    await db.query(`insert into wa_checks (phone, purpose, code_hash, expires_at, created_at) values
      ('+201011111111', 'signup', 'x', now(), now() - interval '2 days'), ('+201011111112', 'signup', 'x', now(), now())`);
    await db.query(`insert into notifications (user_id, kind, title, body, created_at) values
      ($1, 'info', 'old', 'old', now() - interval '91 days'), ($1, 'info', 'new', 'new', now() - interval '89 days')`, [C1]);
    const r = (await one<{ r: { otp_codes: number; wa_checks: number; notifications: number; transfer_pictures: number; cron_log: number } }>(`select housekeeping() as r`))!.r;
    expect(r).toEqual({ otp_codes: 1, wa_checks: 1, notifications: 1, transfer_pictures: 0, cron_log: 0, activity_days: 0 });
    expect((await one<{ n: number }>(`select count(*)::int as n from otp_codes`))!.n).toBe(1);
    expect((await one<{ n: number }>(`select count(*)::int as n from wa_checks`))!.n).toBe(1);
    expect((await one<{ n: number }>(`select count(*)::int as n from notifications where title in ('old', 'new')`))!.n).toBe(1);
  });

  it('keeps 14 days of the pg_cron run log', async () => {
    await db.exec(`create schema cron; create table cron.job_run_details (runid int, start_time timestamptz);
      insert into cron.job_run_details values (1, now() - interval '15 days'), (2, now() - interval '13 days'), (3, now())`);
    try {
      expect((await one<{ n: number }>(`select (housekeeping()->>'cron_log')::int as n`))!.n).toBe(1);
      expect((await db.query<{ runid: number }>(`select runid from cron.job_run_details order by 1`)).rows.map((r) => r.runid)).toEqual([2, 3]);
    } finally { await db.exec(`drop schema cron cascade`); }
    expect((await one<{ n: number }>(`select (housekeeping()->>'cron_log')::int as n`))!.n).toBe(0);
  });
});

describe('stable error codes (20261208000200_error_codes.sql)', () => {
  const hintOf = async (sql: string, params: unknown[] = []) => {
    try { await db.query(sql, params); } catch (e) { return (e as { hint?: string }).hint ?? null; }
    return 'no error';
  };
  it('book() raises booking_active and slot_full as codes, next to the Arabic message', async () => {
    await clearQueue();
    await request(C2, '[["hair"]]');
    await as(C2);
    expect(await fails(`select book($1, '[["hair"]]'::jsonb)`, [shop])).toMatch(/حجز شغال/);
    expect(await hintOf(`select book($1, '[["hair"]]'::jsonb)`, [shop])).toBe('booking_active');
    await clearQueue();
    const chairs = (await one<{ n: number }>(`select count(*)::int as n from chairs where shop_id = $1`, [shop]))!.n;
    // tomorrow 1 PM Cairo: inside opening hours whatever time the test runs (now + 3 hours fell after closing at night)
    const at = (await one<{ t: string }>(`select ((date_trunc('day', now() at time zone 'Africa/Cairo') + interval '1 day 13 hours') at time zone 'Africa/Cairo')::text as t`))!.t;
    expect(chairs).toBeLessThan(5);   // one more person than chairs fits in one booking (max 5)
    const many = JSON.stringify(Array.from({ length: chairs + 1 }, () => ['hair']));
    await as(C3);
    expect(await hintOf(`select book($1, $2::jsonb, null, 'walk', 10, null, $3::timestamptz)`, [shop, many, at])).toBe('slot_full');
    await clearQueue();
  });
});

describe('admin deletes a barber or shop owner account (20261208000201_admin_delete_account.sql)', () => {
  const O2 = '00000000-0000-0000-0000-0000000001d1';   // owner of the shop that gets deleted
  const W2 = '00000000-0000-0000-0000-0000000001d2';   // a barber working in that shop
  const K1 = '00000000-0000-0000-0000-0000000001d3';   // customers with live bookings there
  const K2 = '00000000-0000-0000-0000-0000000000e4';
  const W3 = '00000000-0000-0000-0000-0000000001d5';   // a barber working in the main test shop
  const ADM2 = '00000000-0000-0000-0000-0000000000e6';
  let shop2 = '';
  let paid = '';
  let pending = '';
  let receipt = '';
  let code2 = '';
  const count = async (sql: string, params: unknown[] = []) => (await one<{ n: number }>(sql, params))!.n;

  beforeAll(async () => {
    for (const id of [O2, W2, K1, K2, W3, ADM2]) await db.query('insert into auth.users values ($1)', [id]);
    await as(O2);
    shop2 = (await one<{ id: string }>(
      `select register_owner('حسن', '01066666601', 'صالون حسن', 'شبرا', 30.07, 31.24, '', array['حسن','علي'], '{"hair":70}'::jsonb) as id`))!.id;
    code2 = (await one<{ c: string }>(`select shop_invite_code($1) as c`, [shop2]))!.c;
    await as(W2);
    const request2 = (await one<{ id: string }>(`select request_shop_join('علي', '01066666602', $1)->>'id' as id`, [code2]))!.id;
    await as(O2);
    await one(`select shop_join_decide($1, $2, true, (select id from chairs where shop_id = $1 and position = 1))`, [shop2, request2]);
    await as(ADMIN); await db.query(`select admin_set_verified($1, true)`, [shop2]);
    await as(ADM2); await one(`select ensure_profile('إدارة تانية', '01066666606')`);
    await db.query(`update profiles set role = 'admin' where id = $1`, [ADM2]);
    // احلقلي's plan: one paid invoice and one waiting for payment
    await as(O2);
    paid = (await one<{ id: string }>(`select plan_checkout($1, 'start', 'month', false, true, 'del-key-001') as id`, [shop2]))!.id;
    await db.query(`select settle_invoice($1, true, 'pm-del')`, [paid]);
    pending = (await one<{ o: { id: string } }>(`select plan_order($1, 'start', 'month', 'vodafone_cash') as o`, [shop2]))!.o.id;
    await db.query(`update subscriptions set plan = 'pro' where shop_id = $1`, [shop2]);   // cashier invoices need a plan with money (R5.5)
    receipt = (await one<{ r: { id: string } }>(`select shop_receipt_create($1, '[{"key":"hair"}]'::jsonb, 'street') as r`, [shop2]))!.r.id;
    // two customers: one request waiting, one accepted
    await as(K1); await one(`select ensure_profile('زبون أول', '01066666603')`);
    await one(`select book($1, '[["hair"]]'::jsonb)`, [shop2]);
    await as(K2); await one(`select ensure_profile('زبون تاني', '01066666604')`);
    const g = (await one<{ r: { request_id: string } }>(`select book($1, '[["hair"]]'::jsonb) as r`, [shop2]))!.r.request_id;
    await as(O2); await one(`select shop_respond($1, true)`, [g]);
    // W3 works in the main test shop
    await as(OWNER);
    const code = (await one<{ c: string }>(`select shop_invite_code($1) as c`, [shop]))!.c;
    await as(W3);
    const request3 = (await one<{ id: string }>(`select request_shop_join('سامح', '01066666605', $1)->>'id' as id`, [code]))!.id;
    await as(OWNER); await one(`select shop_join_decide($1, $2, true)`, [shop, request3]);
  });

  it("only the admin may delete, never their own or another admin's account", async () => {
    for (const who of [OWNER, C1, O2, null]) {
      await as(who);
      expect(await fails(`select admin_delete_account($1)`, [W2])).toMatch(/مش مسموح/);
      expect(await fails(`select admin_accounts('حسن')`)).toMatch(/مش مسموح/);
    }
    await as(ADMIN);
    expect(await fails(`select admin_delete_account($1)`, [ADMIN])).toMatch(/حسابك/);
    expect(await fails(`select admin_delete_account($1)`, [ADM2])).toMatch(/حساب إدارة/);
    expect(await fails(`select admin_delete_account('00000000-0000-0000-0000-0000000000ff')`)).toMatch(/مش موجود/);
  });

  it('the admin finds the owner by name or phone, with what deleting them would touch', async () => {
    await as(ADMIN);
    type A = { id: string; owns: { id: string; live_bookings: number; team: number; pending_invoices: number; paid_invoices: number; receipts: number }[] };
    const byName = (await one<{ a: A[] }>(`select admin_accounts('حسن') as a`))!.a;
    expect(byName.map((a) => a.id)).toContain(O2);
    const byPhone = (await one<{ a: A[] }>(`select admin_accounts('01066666601') as a`))!.a;
    expect(byPhone).toHaveLength(1);
    expect(byPhone[0].owns[0]).toMatchObject({ id: shop2, live_bookings: 2, team: 1, pending_invoices: 1, paid_invoices: 1, receipts: 1 });
    // customers and admins are not listed; too short a search returns nothing
    expect((await one<{ a: A[] }>(`select admin_accounts('01066666603') as a`))!.a).toEqual([]);
    expect((await one<{ a: A[] }>(`select admin_accounts('إدارة') as a`))!.a).toEqual([]);
    expect((await one<{ a: A[] }>(`select admin_accounts('ح') as a`))!.a).toEqual([]);
  });

  it('deleting an owner closes the shop: bookings cancelled and customers told, unpaid invoice voided, records kept', async () => {
    await as(ADMIN);
    const r = (await one<{ r: { already: boolean; shops: string[]; bookings_cancelled: number; invoices_voided: number; team_unlinked: number } }>(
      `select admin_delete_account($1) as r`, [O2]))!.r;
    expect(r).toMatchObject({ already: false, shops: [shop2], bookings_cancelled: 2, invoices_voided: 1, team_unlinked: 1 });
    // the account
    expect(await one(`select full_name, phone, deleted_at is not null as gone from profiles where id = $1`, [O2]))
      .toEqual({ full_name: 'زبون', phone: null, gone: true });
    // the shop: hidden for good, not bookable, invite code replaced
    const s = await one<{ is_verified: boolean; is_open: boolean; gone: boolean; invite_code: string }>(
      `select is_verified, is_open, deleted_at is not null as gone, invite_code from shops where id = $1`, [shop2]);
    expect(s).toMatchObject({ is_verified: false, is_open: false, gone: true });
    expect(s!.invite_code).not.toBe(code2);
    expect(await one(`select shop_bookable($1) as b, sub_state($1) as st`, [shop2])).toEqual({ b: false, st: 'ended' });
    // bookings cancelled, each customer told
    expect(await count(`select count(*)::int as n from tickets where shop_id = $1 and status in ('requested','booked','queued','called','serving')`, [shop2])).toBe(0);
    for (const k of [K1, K2]) {
      expect(await count(`select count(*)::int as n from notifications where user_id = $1 and title = 'حجزك اتلغى'`, [k])).toBe(1);
    }
    // the plan: unpaid voided, paid kept; the cashier invoice kept
    expect(await one(`select status from invoices where id = $1`, [pending])).toEqual({ status: 'void' });
    expect(await one(`select status from invoices where id = $1`, [paid])).toEqual({ status: 'paid' });
    expect(await count(`select count(*)::int as n from receipts where id = $1`, [receipt])).toBe(1);
    // the worker: unlinked and told, account kept
    expect(await count(`select count(*)::int as n from chairs where shop_id = $1 and profile_id is not null`, [shop2])).toBe(0);
    expect(await count(`select count(*)::int as n from notifications where user_id = $1 and title = 'المحل اتقفل'`, [W2])).toBe(1);
    expect(await one(`select deleted_at is null as kept from profiles where id = $1`, [W2])).toEqual({ kept: true });
  });

  it("a deleted shop stays deleted: no re-activation, and the old owner's login can't change it", async () => {
    await as(ADMIN);
    expect(await fails(`select admin_set_verified($1, true)`, [shop2])).toMatch(/اتمسح/);
    await as(O2);
    expect(await fails(`select shop_edit($1, 'اسم جديد')`, [shop2])).toMatch(/الحساب ده اتمسح/);
    expect(await fails(`select plan_order($1, 'start', 'month', 'vodafone_cash')`, [shop2])).toMatch(/الحساب ده اتمسح/);
    await as(W2);
    expect(await one(`select request_shop_join('علي', '01066666602', $1)->>'status' as status`, [code2])).toEqual({ status: 'bad_code' });
    await as(ADMIN);
    // admin lists: not waiting for activation, marked in «all shops»
    const pend = (await one<{ p: { id: string }[] }>(`select admin_pending_shops() as p`))!.p;
    expect(pend.map((x) => x.id)).not.toContain(shop2);
    const all = (await one<{ p: { id: string; deleted_at: string | null }[] }>(`select admin_shops('صالون حسن') as p`))!.p;
    expect(all.find((x) => x.id === shop2)?.deleted_at).toBeTruthy();
    // repeating is harmless
    expect((await one<{ r: { already: boolean } }>(`select admin_delete_account($1) as r`, [O2]))!.r.already).toBe(true);
  });

  it("deleting a barber who works in someone else's shop unlinks the chair and tells the owner; the shop stays", async () => {
    await as(ADMIN);
    const chair = (await one<{ id: string }>(`select id from chairs where shop_id = $1 and profile_id = $2`, [shop, W3]))!.id;
    const r = (await one<{ r: { shops: string[]; chairs_unlinked: number } }>(`select admin_delete_account($1) as r`, [W3]))!.r;
    expect(r).toMatchObject({ shops: [], chairs_unlinked: 1 });
    expect(await one(`select profile_id, barber_name from chairs where id = $1`, [chair])).toEqual({ profile_id: null, barber_name: 'سامح' });
    expect(await count(`select count(*)::int as n from notifications where user_id = $1 and title = 'حساب حلاق اتمسح'`, [OWNER])).toBe(1);
    expect(await one(`select is_verified, deleted_at is null as kept from shops where id = $1`, [shop])).toEqual({ is_verified: true, kept: true });
    await as(W3);
    expect(await fails(`select staff_me($1)`, [shop])).toMatch(/الحساب ده اتمسح/);
  });
});

describe('database: user settings and notification switches', () => {
  const n = async (uid: string, title: string) =>
    (await one<{ n: number }>(`select count(*)::int as n from notifications where user_id = $1 and title = $2`, [uid, title]))!.n;

  it('saves only known keys, and each person reads only their own', async () => {
    await as(C1);
    const saved = (await one<{ p: Record<string, unknown> }>(`select settings_save('{"theme":"dark","lang":"en","hack":1,"notify":{"chat":false}}'::jsonb) as p`))!.p;
    expect(saved).toEqual({ theme: 'dark', lang: 'en', notify: { chat: false } });
    expect((await one<{ p: Record<string, unknown> }>(`select my_settings() as p`))!.p).toEqual(saved);
    await as(C2);
    expect((await one<{ p: Record<string, unknown> }>(`select my_settings() as p`))!.p).toEqual({});
    await as(null);
    expect(await fails(`select settings_save('{}'::jsonb)`)).toMatch(/ادخل/);
    expect(await fails(`select settings_save('[1]'::jsonb)`)).toBeTruthy();
  });

  it('a switched-off type is not sent; other types and warnings still are', async () => {
    await as(C1);
    await db.query(`select settings_save('{"notify":{"chat":false,"booking":true,"offers":false}}'::jsonb)`);
    const before = { chat: await n(C1, 'رسالة من الحلاق'), ok: await n(C1, 'المحل قبل حجزك'), warn: await n(C1, 'حجزك اتلغى') };
    await db.query(`select notify_user($1, $2, 'bell', 'رسالة من الحلاق', 'أهلا')`, [C1, shop]);
    await db.query(`select notify_user($1, $2, 'ok', 'المحل قبل حجزك', 'تمام')`, [C1, shop]);
    await db.query(`select notify_user($1, $2, 'warn', 'حجزك اتلغى', 'آسفين')`, [C1, shop]);
    await db.query(`select notify_user($1, $2, 'info', 'خصم 20% الأسبوع ده', 'تعالى')`, [C1, shop]);
    expect(await n(C1, 'رسالة من الحلاق')).toBe(before.chat);
    expect(await n(C1, 'المحل قبل حجزك')).toBe(before.ok + 1);
    expect(await n(C1, 'حجزك اتلغى')).toBe(before.warn + 1);
    expect(await n(C1, 'خصم 20% الأسبوع ده')).toBe(0);
    // someone with no settings gets everything
    await db.query(`select notify_user($1, $2, 'bell', 'رسالة من الحلاق', 'أهلا')`, [C3, shop]);
    expect(await n(C3, 'رسالة من الحلاق')).toBeGreaterThanOrEqual(1);
  });

  it('sorts notifications into the switches shown in Settings', async () => {
    const t = async (kind: string, title: string, withShop = true) =>
      (await one<{ t: string | null }>(`select notify_topic($1, $2, $3) as t`, [kind, withShop ? shop : null, title]))!.t;
    expect(await t('bell', 'اتحرك دلوقتي')).toBe('move');
    expect(await t('bell', 'دورك جه!')).toBe('turn');
    expect(await t('bell', 'طلب حجز جديد')).toBe('request');
    expect(await t('info', 'عمر بيقول دفع 120 ج.م')).toBe('payment');
    expect(await t('bell', 'دفعة اشتراك محتاجة تأكيد', false)).toBe('admin_payment');
    expect(await t('bell', 'عرض سعر جديد')).toBe('home');
    expect(await t('warn', 'المحل لغى ميعادك')).toBeNull();
    expect(await t('info', 'استخدمت 80% من باقتك')).toBeNull();
    // decision 91: the haircut reminder and booking changes have their own switches
    expect(await t('info', 'جه وقت الحلاقة؟')).toBe('reminder');
    expect(await t('bell', 'المحل اقترح ميعاد تاني')).toBe('changes');
    expect(await t('bell', 'زبون هيتأخر')).toBe('changes');
    expect(await t('info', 'المحل اتقفل للطلبات')).toBe('changes');
    expect(await t('info', 'خصم 20% الأسبوع ده')).toBe('offers');
  });

  it('admins hear about a new shop, unless they switched it off', async () => {
    const title = 'محل جديد مستني التفعيل';
    const before = await n(ADMIN, title);
    await db.query(`insert into auth.users values ('00000000-0000-0000-0000-00000000f5e1'), ('00000000-0000-0000-0000-00000000f5e2')`);
    await as('00000000-0000-0000-0000-00000000f5e1');
    await one(`select register_owner('حمدي', '01077777701', 'صالون الإعدادات', 'الدقي', 30.03, 31.21, '10 ص – 12', array['حمدي'], '{"hair":80}'::jsonb) as id`);
    expect(await n(ADMIN, title)).toBe(before + 1);
    await as(ADMIN);
    await db.query(`select settings_save('{"notify":{"admin_shop":false}}'::jsonb)`);
    await as('00000000-0000-0000-0000-00000000f5e2');
    await one(`select register_owner('رامي', '01077777702', 'صالون الإعدادات 2', 'الدقي', 30.03, 31.21, '10 ص – 12', array['رامي'], '{"hair":80}'::jsonb) as id`);
    expect(await n(ADMIN, title)).toBe(before + 1);
  });
});

describe('tier desks: each plan keeps its own features, on the server too', () => {
  const setPlan = (plan: string) => db.query(`update subscriptions set plan = $2 where shop_id = $1`, [shop, plan]);
  const sale = (key: string) => fails(`select pos_sell($1, $2, '[{"kind":"service","key":"hair"}]'::jsonb)`, [shop, key]);
  const day = `(now() at time zone 'Africa/Cairo')::date`;

  it('Basic can not use the POS, products, the customer book or receipts (R5.5)', async () => {
    await setPlan('start');
    expect((await one<{ t: number }>(`select shop_tier($1) as t`, [shop]))!.t).toBe(3);
    await as(OWNER);
    expect(await sale('tier-sale-0001')).toMatch(/الاحترافي/);
    expect(await fails(`select shop_item_save($1, null, 'drink', 'قهوة', 15)`, [shop])).toMatch(/الاحترافي/);
    expect(await fails(`select shop_customer_save($1, null, 'وليد', '01066666666')`, [shop])).toMatch(/الاحترافي/);
    expect(await fails(`select shop_receipt_create($1, '[{"key":"hair"}]'::jsonb, 'street')`, [shop])).toMatch(/الاحترافي/);
    // the team can still help any shop
    await as(ADMIN);
    expect(await fails(`select shop_customer_save($1, null, 'وليد', '01066666666')`, [shop])).toBeNull();
    await setPlan('pro');
    await as(OWNER);
    expect(await sale('tier-sale-0002')).toBeNull();
  });

  it('«محل كبير» customises the desk and the invoice line; lower tiers are refused', async () => {
    await as(OWNER);
    expect(await fails(`select shop_custom_set($1, array['drinks'], 'أهلاً بيك')`, [shop])).toMatch(/بيزنس/);
    expect(await fails(`select shop_barber_report($1, ${day}, ${day})`, [shop])).toMatch(/بيزنس/);
    await setPlan('chain');
    expect(await fails(`select shop_custom_set($1, array['nope'], '')`, [shop])).toMatch(/قسم مش معروف/);
    await db.query(`select shop_custom_set($1, array['drinks','products','drinks'], ' أهلاً بيك ')`, [shop]);
    const c = (await one<{ c: { tier: number; hide: string[]; receipt_note: string } }>(`select shop_custom_get($1) as c`, [shop]))!.c;
    expect(c.tier).toBe(1);
    expect([...c.hide].sort()).toEqual(['drinks', 'products']);
    expect(c.receipt_note).toBe('أهلاً بيك');
    // a barber reads it but can't change it or see commissions
    await as(WORKER);
    expect((await one<{ c: { hide: string[] } }>(`select shop_custom_get($1) as c`, [shop]))!.c.hide).toHaveLength(2);
    expect(await fails(`select shop_custom_set($1, '{}', '')`, [shop])).toMatch(/صاحب المحل/);
    expect(await fails(`select shop_barber_report($1, ${day}, ${day})`, [shop])).toMatch(/صاحب المحل/);
    await as(OWNER);
    const rep = (await one<{ r: { barber: string; total: number; commission_pct: number | null }[] }>(`select shop_barber_report($1, ${day}, ${day}) as r`, [shop]))!.r;
    expect(rep.length).toBeGreaterThan(0);
    expect(rep.reduce((a, x) => a + x.total, 0)).toBe((await one<{ t: number }>(
      `select coalesce(sum(total), 0)::int as t from receipts where shop_id = $1 and voided_at is null and (created_at at time zone 'Africa/Cairo')::date = ${day}`, [shop]))!.t);
    await db.query(`select shop_custom_set($1, '{}', '')`, [shop]);
    await setPlan('pro');
  });

  it('the admin shop list shows each shop\'s usage against its plan limit', async () => {
    await setUsed(1500);
    await as(ADMIN);
    const list = (await one<{ l: { id: string; used: number; limit: number | null; usage_pct: number | null }[] }>(`select admin_shops('') as l`))!.l;
    expect(list.find((s) => s.id === shop)).toMatchObject({ used: 1500, limit: 2000, usage_pct: 75 });
    await setUsed(0);
  });
});

describe('الحسابات: accounts, ledger, shift, staff pay, suppliers, reports, tiers', () => {
  // since phase 08 the till, the customer book, shifts and shop-wide reports need a role: the worker is a manager here
  const workerRole = (r: string) => db.query(`update chairs set role = $2 where shop_id = $1 and profile_id = $3`, [shop, r, WORKER]);
  beforeAll(() => workerRole('manager'));
  afterAll(() => workerRole('barber'));
  const setPlan = (plan: string) => db.query(`update subscriptions set plan = $2 where shop_id = $1`, [shop, plan]);
  type Acc = { id: string; name: string; kind: string; pay_method: string | null; balance: number | null };
  const overview = async () => (await one<{ o: { accounts: Acc[]; categories: { key: string }[]; shift: { id: string } | null; owner: boolean } }>(`select acc_overview($1) as o`, [shop]))!.o;
  const bal = async (kind: string) => Number((await overview()).accounts.find((a) => a.kind === kind)!.balance);
  const day = `(now() at time zone 'Africa/Cairo')::date`;
  let cash = '', bank = '', gel = '';

  it('a new shop gets its accounts and categories by itself; sales and expenses move the balances', async () => {
    await setPlan('pro');
    await as(OWNER);
    const o = await overview();
    expect(o.accounts.map((a) => a.kind)).toEqual(['cash', 'wallet', 'instapay', 'bank']);
    expect(o.categories.map((c) => c.key)).toContain('rent');
    cash = o.accounts.find((a) => a.kind === 'cash')!.id;
    bank = o.accounts.find((a) => a.kind === 'bank')!.id;
    const c0 = await bal('cash'), w0 = await bal('wallet');
    await one(`select pos_sell($1, 'acc-sale-0001', '[{"kind":"service","key":"hair"}]'::jsonb, p_pay => 'cash')`, [shop]);
    const w = (await one<{ r: { id: string } }>(`select pos_sell($1, 'acc-sale-0002', '[{"kind":"service","key":"hair"}]'::jsonb, p_pay => 'wallet') as r`, [shop]))!.r;
    expect(await bal('cash') - c0).toBe(80);
    expect(await bal('wallet') - w0).toBe(80);
    await db.query(`select pos_void($1, 'غلط')`, [w.id]);
    expect(await bal('wallet') - w0).toBe(0);   // a voided invoice leaves the balance
    const e = (await one<{ id: string }>(`select acc_expense_add($1, 'bills', 30, $2, 'كهربا') as id`, [shop, cash]))!.id;
    expect(await bal('cash') - c0).toBe(50);
    await db.query(`select shop_expense_delete($1)`, [e]);   // the old delete now voids
    expect(await bal('cash') - c0).toBe(80);
    expect(await fails(`delete from shop_expenses where id = $1`, [e])).toMatch(/مبتتمسحش/);
    expect(await fails(`delete from acc_ledger where shop_id = $1`, [shop])).toMatch(/مبتتمسحش/);
    // transfers between accounts; opening balance of a new account
    await db.query(`select acc_transfer($1, $2, $3, 50, 'للبنك')`, [shop, cash, bank]);
    expect(await bal('cash') - c0).toBe(30);
    const box = (await one<{ id: string }>(`select acc_account_save($1, null, 'خزنة احتياطي', 'custom', true, 200) as id`, [shop]))!.id;
    expect(Number((await overview()).accounts.find((a) => a.id === box)!.balance)).toBe(200);
    expect(await fails(`select acc_transfer($1, $2, $2, 5)`, [shop, cash])).toMatch(/مختلفين/);
  });

  it('shift: open, close with the count, the difference needs a reason and adjusts the drawer', async () => {
    await as(WORKER);   // a manager (or cashier) can open and close the day
    const s = (await one<{ s: { id: string } }>(`select acc_shift_open($1, 100) as s`, [shop]))!.s;
    expect(await fails(`select acc_shift_open($1, 100)`, [shop])).toMatch(/مفتوحة/);
    await one(`select pos_sell($1, 'acc-shift-001', '[{"kind":"service","key":"hair"}]'::jsonb, p_pay => 'cash')`, [shop]);
    expect(await fails(`select acc_shift_close($1, 170)`, [shop])).toMatch(/اكتب السبب/);
    const z = (await one<{ z: { expected_cash: number; counted_cash: number; diff: number; sales: number; invoices: number } }>(`select acc_shift_close($1, 170, 'فكّة ناقصة') as z`, [shop]))!.z;
    expect(Number(z.expected_cash)).toBe(180);
    expect(Number(z.diff)).toBe(-10);
    expect(Number(z.sales)).toBe(80);
    expect(z.invoices).toBe(1);
    // the adjust row is on the ledger
    await as(OWNER);
    const adj = (await one<{ n: number }>(`select count(*)::int as n from acc_ledger where ref_id = $1 and kind = 'adjust' and amount = 10`, [s.id]))!.n;
    expect(adj).toBe(1);
    // decision 14: the difference and its reason stay on the closed day
    expect(await one(`select diff::int as d, note from acc_shifts where id = $1`, [s.id])).toEqual({ d: -10, note: 'فكّة ناقصة' });
    expect(await fails(`select acc_shift_close($1, 1)`, [shop])).toMatch(/مفيش وردية/);
  });

  it('staff pay: commission per service, salary, advance, payout; owner only', async () => {
    await as(OWNER);
    const chair = (await one<{ id: string; name: string }>(`select id, barber_name as name from chairs where shop_id = $1 order by position limit 1`, [shop]))!;
    await db.query(`update chairs set commission_pct = 40 where id = $1`, [chair.id]);
    await db.query(`select acc_staff_set($1, 3000, '{"hair": 50}'::jsonb)`, [chair.id]);
    const s0 = (await one<{ s: { commission: number; due: number } }>(`select acc_staff_statement($1) as s`, [chair.id]))!.s;
    const sale = `select pos_sell($1, 'acc-staff-001', '[{"kind":"service","key":"hair"},{"kind":"service","key":"beard"}]'::jsonb, p_barber => $2) as receipt`;
    const original = (await one<{ receipt: { id: string } }>(sale, [shop, chair.name]))!.receipt;
    const retried = (await one<{ receipt: { id: string; repeat: boolean } }>(sale, [shop, chair.name]))!.receipt;
    expect(retried).toMatchObject({ id: original.id, repeat: true });
    await db.query(`select acc_staff_move($1, 'advance', 500, null, $2, 'سلفة')`, [chair.id, cash]);
    await db.query(`select acc_staff_move($1, 'deduction', 100)`, [chair.id]);
    const st = (await one<{ s: { commission: number; salary: number; advances: number; deductions: number; due: number } }>(`select acc_staff_statement($1) as s`, [chair.id]))!.s;
    expect(Number(st.commission) - Number(s0.commission)).toBe(80 * 0.5 + 40 * 0.4);   // hair at 50%, beard at the barber's 40%
    expect(Number(st.due) - Number(s0.due)).toBe(56 - 500 - 100);
    const p = (await one<{ id: string }>(`select acc_staff_move($1, 'payout', $2) as id`, [chair.id, Number(st.due)]))!.id;
    expect(Number((await one<{ s: { due: number } }>(`select acc_staff_statement($1) as s`, [chair.id]))!.s.due)).toBe(0);
    await db.query(`select acc_staff_move_void($1)`, [p]);
    expect(Number((await one<{ s: { due: number } }>(`select acc_staff_statement($1) as s`, [chair.id]))!.s.due)).toBe(Number(st.due));
    // a barber can't see anyone's pay
    await as(WORKER);
    expect(await fails(`select acc_staff_statement($1)`, [chair.id])).toMatch(/مش مسموح|صاحب المحل/);
    expect(await fails(`select acc_staff_list($1)`, [shop])).toMatch(/صاحب المحل/);
    expect((await overview()).accounts.every((a) => a.balance === null)).toBe(true);   // balances are the owner's
  });

  it('suppliers: a purchase adds stock and is owed; payments lower it; voiding takes the stock back', async () => {
    await as(OWNER);
    gel = (await one<{ i: { id: string } }>(`select shop_item_save($1, null, 'product', 'شمع شعر', 70, p_opening_stock => 2) as i`, [shop]))!.i.id;
    const sp = (await one<{ id: string }>(`select acc_supplier_save($1, null, 'مورد التجربة', '01055550000') as id`, [shop]))!.id;
    const pu = (await one<{ id: string }>(`select acc_purchase_add($1, $2::jsonb, 100, $3) as id`, [sp, JSON.stringify([{ item_id: gel, qty: 10, cost: 40 }]), cash]))!.id;
    expect((await one<{ s: number }>(`select stock as s from shop_items where id = $1`, [gel]))!.s).toBe(12);
    const due = () => one<{ l: { id: string; due: number }[] }>(`select acc_suppliers_list($1) as l`, [shop]).then((r) => Number(r!.l.find((x) => x.id === sp)!.due));
    expect(await due()).toBe(300);
    await db.query(`select acc_supplier_pay($1, 200)`, [sp]);
    expect(await due()).toBe(100);
    await db.query(`select acc_purchase_void($1)`, [pu]);
    expect((await one<{ s: number }>(`select stock as s from shop_items where id = $1`, [gel]))!.s).toBe(2);
    expect(await due()).toBe(-300);   // paid 300 for a purchase that was cancelled: the supplier owes the shop
  });

  it('report: P&L, cash flow per account, top customers; all from live rows', async () => {
    await as(OWNER);
    const r = (await one<{ r: { pnl: { income: number; expenses: number; staff: number; profit: number; by_day: unknown[] }; cashflow: { kind: string; opening: number; in: number; out: number; closing: number }[] } }>(`select acc_report($1, ${day}, ${day}) as r`, [shop]))!.r;
    const live = (await one<{ t: number }>(`select coalesce(sum(total), 0)::int as t from receipts where shop_id = $1 and voided_at is null and (created_at at time zone 'Africa/Cairo')::date = ${day}`, [shop]))!.t;
    expect(Number(r.pnl.income)).toBe(live);
    expect(Number(r.pnl.staff)).toBe(500);   // the advance (the payout was voided)
    expect(r.pnl.by_day).toHaveLength(1);
    const c = r.cashflow.find((x) => x.kind === 'cash')!;
    expect(Number(c.opening) + Number(c.in) - Number(c.out)).toBe(Number(c.closing));
    await as(WORKER);
    expect(await fails(`select acc_report($1, ${day}, ${day})`, [shop])).toMatch(/صاحب المحل/);
    await as(C3);
    expect(await fails(`select acc_overview($1)`, [shop])).toMatch(/مش مسموح/);
    for (const t of ['acc_accounts', 'acc_ledger', 'acc_shifts', 'acc_staff', 'acc_staff_moves', 'acc_suppliers', 'acc_purchases', 'acc_settings', 'acc_categories', 'acc_recurring', 'platform_expenses']) {
      expect((await one<{ r: boolean }>(`select relrowsecurity as r from pg_class where relname = $1`, [t]))!.r).toBe(true);
    }
  });

  it('tiers: Basic has no money system (R5.5); settings and consolidated books are Business', async () => {
    await as(OWNER);
    expect(await fails(`select acc_settings_set($1, 14, 0, 2, 'أهلاً', '{}')`, [shop])).toMatch(/بيزنس/);
    expect(await fails(`select acc_consolidated(${day}, ${day})`)).toMatch(/محل كبير|بيزنس/);
    await setPlan('start');
    expect(await fails(`select acc_overview($1)`, [shop])).toMatch(/الاحترافي/);
    expect(await fails(`select acc_transfer($1, $2, $3, 1)`, [shop, cash, bank])).toMatch(/الاحترافي/);
    expect(await fails(`select shop_expense_add($1, 'rent', 1000)`, [shop])).toMatch(/الاحترافي/);   // no money system on Basic
    await setPlan('chain');
    expect(await fails(`select acc_settings_set($1, 14, 0, 2, 'أهلاً', array['nope'])`, [shop])).toMatch(/كارت/);
    await db.query(`select acc_settings_set($1, 14, 10, 2, 'أهلاً', array['customers'])`, [shop]);
    const st = (await one<{ o: { settings: { tax_pct: number; decimals: number; hide_cards: string[] } } }>(`select acc_overview($1) as o`, [shop]))!.o.settings;
    expect(Number(st.tax_pct)).toBe(14);
    expect(st.hide_cards).toEqual(['customers']);
    await as(WORKER);   // every desk reads the invoice settings
    expect(Number((await one<{ g: { tax_pct: number } }>(`select acc_settings_get($1) as g`, [shop]))!.g.tax_pct)).toBe(14);
    await as(OWNER);
    const cons = (await one<{ c: { shops: { id: string }[]; income: number } }>(`select acc_consolidated(${day}, ${day}) as c`))!.c;
    expect(cons.shops.map((s) => s.id)).toContain(shop);
    await setPlan('pro');
  });

  it('admin books: revenue, MRR and platform expenses; admin only; expenses void, never delete', async () => {
    await as(C1);
    expect(await fails(`select admin_books(${day} - 30, ${day})`)).toMatch(/مش مسموح/);
    expect(await fails(`select admin_expense_add('ads', 100)`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    const e = (await one<{ id: string }>(`select admin_expense_add('hosting', 250.5, 'Railway') as id`))!.id;
    const b = (await one<{ b: { expenses: number; revenue_egp: number; profit_egp: number; mrr_egp: number; shops: Record<string, number> } }>(`select admin_books(${day} - 30, ${day}) as b`))!.b;
    expect(Number(b.expenses)).toBe(250.5);
    expect(Number(b.profit_egp)).toBe(Number(b.revenue_egp) - 250.5);
    expect(typeof b.mrr_egp).toBe('number');
    // a void needs a reason, keeps the row, and never runs twice; an unknown id fails loudly
    expect(await fails(`select admin_expense_void($1, ' x ')`, [e])).toMatch(/سبب الإلغاء/);
    expect(await fails(`select admin_expense_void(gen_random_uuid(), 'مكرر')`)).toMatch(/مش موجود/);
    expect(await fails(`update platform_expenses set amount = 1 where id = $1`, [e])).toMatch(/مبيتعدلش/);
    await db.query(`select admin_expense_void($1, '  اتسجل مرتين  ')`, [e]);
    expect(await fails(`select admin_expense_void($1, 'مكرر')`, [e])).toMatch(/ملغي قبل كده/);
    expect(await fails(`update platform_expenses set note = 'x' where id = $1`, [e])).toMatch(/مبيتعدلش/);
    const voided = (await one<{ void_reason: string; amount: string }>(`select void_reason, amount from platform_expenses where id = $1`, [e]))!;
    expect(voided).toEqual({ void_reason: 'اتسجل مرتين', amount: '250.50' });
    expect(Number((await one<{ b: { expenses: number } }>(`select admin_books(${day} - 30, ${day}) as b`))!.b.expenses)).toBe(0);
    expect(await fails(`delete from platform_expenses where id = $1`, [e])).toMatch(/مبتتمسحش/);
    // a retried add with the same request id returns the first row instead of a second expense
    const req = 'a4050000-0000-4000-8000-000000000001';
    const r1 = (await one<{ id: string }>(`select admin_expense_add('tools', 10, '', null, $1) as id`, [req]))!.id;
    const r2 = (await one<{ id: string }>(`select admin_expense_add('tools', 10, '', null, $1) as id`, [req]))!.id;
    expect(r2).toBe(r1);
    expect(Number((await one<{ c: string }>(`select count(*) c from platform_expenses where request_id = $1`, [req]))!.c)).toBe(1);
    expect(await fails(`select admin_expense_add('tools', 1.005)`)).toMatch(/اكتب المبلغ/);
    await db.query(`select admin_expense_void($1, 'تنضيف الاختبار')`, [r1]);
  });

  it('an expense receipt is private, replaceable with the old one kept, and closed on a voided expense', async () => {
    const png = 'iVBORw0KGgoAAAX1', png2 = 'iVBORw0KGgoAAAX2';
    await as(ADMIN);
    const e = (await one<{ id: string }>(`select admin_expense_add('tools', 20, 'Figma') as id`))!.id;
    const set = (image: string, mime = 'image/png') => [`select admin_expense_receipt_set($1, $2, $3)`, [e, mime, image]] as [string, unknown[]];
    const shown = async () => (await one<{ r: { mime: string; image: string } | null }>(`select admin_expense_receipt($1) as r`, [e]))!.r;
    const listed = async () => (await one<{ b: { expense_list: { id: string; has_receipt: boolean; image?: string }[] } }>(`select admin_books(${day} - 30, ${day}) as b`))!.b.expense_list.find((x) => x.id === e)!;
    expect(await shown()).toBeNull();
    expect((await listed()).has_receipt).toBe(false);
    await as(C1);
    expect(await fails(...set(png))).toMatch(/مش مسموح/);
    expect(await fails(`select admin_expense_receipt($1)`, [e])).toMatch(/مش مسموح/);
    expect(await one(`select has_function_privilege('anon','admin_expense_receipt(uuid)','execute') as a, has_function_privilege('anon','admin_expense_receipt_set(uuid,text,text)','execute') as b,
      has_table_privilege('authenticated','platform_expense_receipts','SELECT,INSERT,UPDATE,DELETE') as c`)).toEqual({ a: false, b: false, c: false });
    await as(ADMIN);
    expect(await fails(...set(png, 'image/jpeg'))).toMatch(/مش مظبوطة/);   // a PNG named JPEG
    expect(await fails(...set(png, 'image/svg+xml'))).toMatch(/JPG أو PNG/);
    await db.query(...set(png));
    await db.query(...set(png));   // sent twice: still one
    expect(await shown()).toEqual({ mime: 'image/png', image: png });
    expect(await listed()).toMatchObject({ has_receipt: true });
    expect((await listed()).image).toBeUndefined();
    await db.query(...set(png2));
    expect((await shown())!.image).toBe(png2);
    expect(await one(`select count(*)::int as n, count(replaced_at)::int as old from platform_expense_receipts where expense_id = $1`, [e])).toEqual({ n: 2, old: 1 });
    await db.query(`select admin_expense_void($1, 'تنضيف الاختبار')`, [e]);
    expect(await fails(...set(png))).toMatch(/ملغي/);
    expect((await shown())!.image).toBe(png2);
  });

  it('month close: super admin only, in order, after the month ends; shuts its days to money; reopens with a reason', async () => {
    type Totals = { expenses: number; result: number };
    type Status = { closed_until: string | null; super: boolean; next: { month: string; needs_note: boolean; totals: Totals; open: { no_receipt: number } } | null;
      closes: { month: string; note: string; totals: Totals; reopened_at: string | null; reopen_reason: string | null }[] };
    const status = async () => (await one<{ s: Status }>(`select admin_period_status() as s`))!.s;
    const month = async (k: number) => (await one<{ d: string }>(`select (date_trunc('month', ${day}) - interval '${k} months')::date::text as d`))!.d;
    const failsIn = async (sql: string, params: unknown[] = []) => {
      await db.query('savepoint px'); const e = await fails(sql, params); await db.query('rollback to savepoint px'); return e;
    };
    await db.query('begin');
    try {
      const [m0, m1, m2] = [await month(0), await month(1), await month(2)];
      await as(C1);
      expect(await failsIn(`select admin_period_status()`)).toMatch(/مش مسموح/);
      expect(await failsIn(`select admin_period_close('${m2}', 'x x x')`)).toMatch(/للمدير العام/);
      await as(ADMIN);
      const e = (await one<{ id: string }>(`select admin_expense_add('tools', 75.5, 'Figma', '${m2}') as id`))!.id;
      // close whatever older months other tests left, up to the one just written
      for (let i = 0; i < 60; i++) {
        const next = (await status()).next!;
        if (next.month === m2) break;
        await db.query(`select admin_period_close($1, 'مراجعة قديمة')`, [next.month]);
      }
      const before = (await status()).next!;
      expect(before).toMatchObject({ month: m2, needs_note: true });
      expect(before.open.no_receipt).toBeGreaterThanOrEqual(1);
      expect(Number(before.totals.expenses)).toBeGreaterThanOrEqual(75.5);
      expect(await failsIn(`select admin_period_close('${m1}', 'قبل دوره')`)).toMatch(/بالترتيب/);
      expect(await failsIn(`select admin_period_close('${m2}')`)).toMatch(/اكتب ملاحظة/);
      // an accountant reads the status and cannot close
      await db.query(`insert into platform_roles (user_id, role) values ($1, 'accountant') on conflict (user_id) do update set role = 'accountant'`, [ADMIN]);
      expect((await status()).super).toBe(false);
      expect(await failsIn(`select admin_period_close('${m2}', 'مراجعة')`)).toMatch(/للمدير العام/);
      expect(await failsIn(`select admin_period_reopen('${m2}', 'مراجعة')`)).toMatch(/للمدير العام/);
      await db.query(`update platform_roles set role = 'super_admin' where user_id = $1`, [ADMIN]);

      await db.query(`select admin_period_close('${m2}', 'اتراجع')`);
      await db.query(`select admin_period_close('${m2}', 'اتراجع')`);   // sent twice: one close
      let s = await status();
      expect(s.closes.filter((c) => c.month === m2)).toHaveLength(1);
      expect(s.next!.month).toBe(m1);
      expect(s.closes.find((c) => c.month === m2)).toMatchObject({ note: 'اتراجع', totals: before.totals, reopened_at: null });
      // its days take no money and its expenses stay; today still works
      expect(await failsIn(`select admin_expense_add('tools', 5, '', '${m2}')`)).toMatch(/مقفول/);
      expect(await failsIn(`select admin_expense_void($1, 'اتسجل غلط')`, [e])).toMatch(/مقفول/);
      expect(await failsIn(`select platform_ledger_post('${m2}', 'fee', '[{"account":"fee","amount":100},{"account":"suspense","amount":-100}]'::jsonb)`)).toMatch(/مقفول/);
      expect(await failsIn(`select admin_expense_add('tools', 5, '', '${m1}')`)).toBeNull();
      expect(await failsIn(`select admin_expense_add('tools', 5)`)).toBeNull();

      await db.query(`select admin_period_close('${m1}', 'اتراجع')`);
      s = await status();
      expect(s.next).toBeNull();   // the current month has not ended
      expect(await failsIn(`select admin_period_close('${m0}', 'بدري')`)).toMatch(/بالترتيب/);
      expect(await failsIn(`select admin_period_reopen('${m2}', 'غلطة')`)).toMatch(/آخر شهر/);
      expect(await failsIn(`select admin_period_reopen('${m1}', ' ')`)).toMatch(/السبب/);
      await db.query(`select admin_period_reopen('${m1}', 'مصروف ناقص')`);
      await db.query(`select admin_period_reopen('${m2}', 'مصروف غلط')`);
      expect((await status()).closes.find((c) => c.month === m2)).toMatchObject({ reopen_reason: 'مصروف غلط' });
      await db.query(`select admin_expense_void($1, 'اتسجل غلط')`, [e]);

      expect(await one(`select bool_and(has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')) as ok, count(*)::int as n
        from pg_proc p where proname in ('admin_period_status', 'admin_period_close', 'admin_period_reopen')`)).toEqual({ ok: true, n: 3 });
      expect(await one(`select bool_or(has_function_privilege('authenticated', p.oid, 'execute')) as ok from pg_proc p
        where proname in ('platform_period_until', 'platform_period_open', 'platform_period_totals', 'platform_journal_period')`)).toEqual({ ok: false });
      expect(await one(`select has_table_privilege('authenticated', 'platform_period_closes', 'SELECT,INSERT,UPDATE,DELETE') as ok`)).toEqual({ ok: false });
    } finally { await db.query('rollback'); }
  });

  it('platform suppliers: one per name, linked beside a write-once expense, totals skip voided, next month keeps the supplier', async () => {
    const uuid = (n: number) => `a4060000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    type Row = { id: string; name: string; active: boolean; paid: number; payments: number; paid_total: number; recent: { id: string }[] };
    const list = async () => (await one<{ v: { suppliers: Row[] } }>(`select admin_suppliers(${day} - 30, ${day}) as v`))!.v.suppliers;
    const linked = async (id: string) => (await one<{ b: { expense_list: { id: string; supplier_id: string | null }[] } }>(`select admin_books(${day} - 30, ${day}) as b`))!.b.expense_list.find((x) => x.id === id)!.supplier_id;
    const id = async (sql: string, params: unknown[] = []) => (await one<{ id: string }>(`select ${sql} as id`, params))!.id;
    const failsIn = async (sql: string, params: unknown[] = []) => {
      await db.query('savepoint sx'); const e = await fails(sql, params); await db.query('rollback to savepoint sx'); return e;
    };
    await db.query('begin');
    try {
      await as(C1);
      expect(await failsIn(`select admin_suppliers(${day}, ${day})`)).toMatch(/مش مسموح/);
      expect(await failsIn(`select admin_supplier_save(null, 'Railway')`)).toMatch(/مش مسموح/);
      await as(ADMIN);
      const railway = await id(`admin_supplier_save(null, ' Railway ', 'help@example.com', 'شهري', '${uuid(1)}')`);
      expect(await id(`admin_supplier_save(null, 'Railway', '', '', '${uuid(1)}')`)).toBe(railway);   // sent twice
      expect(await failsIn(`select admin_supplier_save(null, 'RAILWAY')`)).toMatch(/بنفس الاسم/);
      expect(await failsIn(`select admin_supplier_save(null, ' x ')`)).toMatch(/اسم المورد/);
      expect(await failsIn(`select admin_supplier_save($1, 'Other')`, [uuid(99)])).toMatch(/مش موجود/);
      const figma = await id(`admin_supplier_save(null, 'Figma')`);

      const e1 = await id(`admin_expense_add('hosting', 100, 'شهر', null, '${uuid(2)}', null, $1)`, [railway]);
      expect(await id(`admin_expense_add('hosting', 100, 'شهر', null, '${uuid(2)}', null, $1)`, [railway])).toBe(e1);
      const e2 = await id(`admin_expense_add('hosting', 50.5)`);
      expect([await linked(e1), await linked(e2)]).toEqual([railway, null]);
      expect(await failsIn(`select admin_expense_add('hosting', 5, '', null, null, null, $1)`, [uuid(99)])).toMatch(/مش موجود أو متوقف/);
      await db.query(`select admin_expense_supplier_set($1, $2)`, [e2, railway]);
      let r = (await list()).find((x) => x.id === railway)!;
      expect([r.name, Number(r.paid), Number(r.payments), Number(r.paid_total), r.recent.length]).toEqual(['Railway', 150.5, 2, 150.5, 2]);
      // moved, cleared, and the expense itself untouched
      await db.query(`select admin_expense_supplier_set($1, $2)`, [e2, figma]);
      expect(await linked(e2)).toBe(figma);
      await db.query(`select admin_expense_supplier_set($1, null)`, [e2]);
      expect(await linked(e2)).toBeNull();
      expect(await one(`select amount::text as a from platform_expenses where id = $1`, [e2])).toEqual({ a: '50.50' });
      expect((await one<{ n: number }>(`select count(*)::int as n from platform_audit_log where target_table = 'platform_expense_suppliers' and target_id = $1`, [e2]))!.n).toBe(3);

      // a fixed monthly expense: the next month goes to the same supplier, unless it was stopped
      const month = async (k: number) => (await one<{ d: string }>(`select (date_trunc('month', ${day}) - interval '${k} months')::date::text as d`))!.d;
      const sid = await id(`admin_expense_schedule_save(null, 'Figma team', 'tools', 20, null, 1, '${await month(2)}')`);
      const m2 = await id(`admin_expense_schedule_pay($1, '${await month(2)}', '${uuid(3)}')`, [sid]);
      expect(await linked(m2)).toBeNull();
      await db.query(`select admin_expense_supplier_set($1, $2)`, [m2, figma]);
      expect(await linked(await id(`admin_expense_schedule_pay($1, '${await month(1)}', '${uuid(4)}')`, [sid]))).toBe(figma);
      await db.query(`select admin_supplier_active($1, false)`, [figma]);
      expect(await linked(await id(`admin_expense_schedule_pay($1, '${await month(0)}', '${uuid(5)}')`, [sid]))).toBeNull();
      expect(await failsIn(`select admin_expense_supplier_set($1, $2)`, [e2, figma])).toMatch(/متوقف/);

      await db.query(`select admin_expense_void($1, 'اتسجل غلط')`, [e1]);
      expect(await failsIn(`select admin_expense_supplier_set($1, null)`, [e1])).toMatch(/ملغي/);
      r = (await list()).find((x) => x.id === railway)!;
      expect([Number(r.paid), Number(r.paid_total), r.recent.length]).toEqual([0, 0, 0]);
      expect(await one(`select bool_and(has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')) as ok, count(*)::int as n
        from pg_proc p where proname in ('admin_suppliers', 'admin_supplier_save', 'admin_supplier_active', 'admin_expense_supplier_set', 'admin_expense_add')`)).toEqual({ ok: true, n: 5 });
      expect(await one(`select has_table_privilege('authenticated', 'platform_suppliers', 'SELECT,INSERT,UPDATE,DELETE') as a,
        has_table_privilege('authenticated', 'platform_expense_suppliers', 'SELECT,INSERT,UPDATE,DELETE') as b`)).toEqual({ a: false, b: false });
    } finally { await db.query('rollback'); }
  });

  it('platform ledger (A4-04b): balanced, write-once, one entry per source, admin read only', async () => {
    const post = (lines: object[], extra = '') =>
      `select platform_ledger_post(${day}, 'revenue', '${JSON.stringify(lines)}'::jsonb${extra}) as id`;
    const cash = (amount: number) => ({ account: 'treasury', treasury: 'unassigned', amount });
    // unbalanced, a single line, an unknown treasury or account: nothing is written
    expect(await fails(post([cash(1000), { account: 'revenue:subscriptions', amount: -900 }]))).toMatch(/مش متوازن/);
    expect(await fails(post([cash(1000)]))).toMatch(/مش متوازن/);
    expect(await fails(post([{ account: 'treasury', treasury: 'nope', amount: 5 }, { account: 'revenue:subscriptions', amount: -5 }]))).toMatch(/الخزنة مش موجودة/);
    expect(await fails(post([cash(5), { account: 'revenue:shop_sales', amount: -5 }]))).toMatch(/check/);
    // earlier tests already posted through the A4-04c triggers: count from here
    const count = async () => Number((await one<{ n: string }>(`select count(*) n from platform_journal`))!.n);
    const before = await count();
    const unassigned = async () => Number((await one<{ b: string }>(`select coalesce(sum(l.amount), 0) b from platform_journal_lines l join platform_treasuries t on t.id = l.treasury_id where t.key = 'unassigned'`))!.b);
    const bal0 = await unassigned();
    // one entry per source, and per request id
    const lines = [cash(25000), { account: 'revenue:subscriptions', amount: -25000 }];
    const a = (await one<{ id: string }>(post(lines, `, 'invoice', 'inv-a4-04b'`)))!.id;
    expect((await one<{ id: string }>(post(lines, `, 'invoice', 'inv-a4-04b'`)))!.id).toBe(a);
    const req = 'a4040000-0000-4000-8000-000000000002';
    const b = (await one<{ id: string }>(post(lines, `, null, null, '${req}'`)))!.id;
    expect((await one<{ id: string }>(post(lines, `, null, null, '${req}'`)))!.id).toBe(b);
    expect(await count()).toBe(before + 2);
    // write-once
    expect(await fails(`update platform_journal set memo = 'x' where id = $1`, [a])).toMatch(/مبيتعدلش/);
    expect(await fails(`delete from platform_journal_lines where journal_id = $1`, [a])).toMatch(/مبيتعدلش/);
    expect(await fails(`truncate platform_journal_lines`)).toMatch(/مبيتمسحش/);
    // a reversal needs a reason and points at its entry, once
    expect(await fails(`select platform_ledger_post(${day}, 'reversal', '${JSON.stringify([cash(-25000), { account: 'revenue:subscriptions', amount: 25000 }])}'::jsonb, null, null, null, '', null, '${b}')`)).toMatch(/check/);
    await db.query(`select platform_ledger_post(${day}, 'reversal', '${JSON.stringify([cash(-25000), { account: 'revenue:subscriptions', amount: 25000 }])}'::jsonb, null, null, null, '', 'اتسجل بالغلط', '${b}')`);
    // browser roles never post; only books staff read
    expect((await one<{ ok: boolean }>(`select has_function_privilege('authenticated', 'platform_ledger_post(date, text, jsonb, text, text, uuid, text, text, uuid)', 'execute') as ok`))!.ok).toBe(false);
    expect((await one<{ ok: boolean }>(`select has_function_privilege('anon', 'admin_ledger(date, date, text)', 'execute') as ok`))!.ok).toBe(false);
    await as(C1);
    expect(await fails(`select admin_ledger(${day} - 1, ${day})`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    const l = (await one<{ l: { treasuries: { key: string; balance: number }[]; entries: { id: string; kind: string; reversed_by: string | null }[] } }>(`select admin_ledger(${day} - 1, ${day}) as l`))!.l;
    expect(l.treasuries.map((t) => t.key).sort()).toEqual(['paymob_clearing', 'unassigned']);
    expect(Number(l.treasuries.find((t) => t.key === 'unassigned')!.balance)).toBe(bal0 + 25000);   // +25000 twice, -25000 reversed
    expect(await unassigned()).toBe(bal0 + 25000);
    expect(l.entries.find((e) => e.id === b)?.reversed_by).toBeTruthy();
    expect(l.entries.find((e) => e.id === a)?.reversed_by).toBeNull();
    expect(Number((await one<{ n: string }>(`select count(*) n from platform_audit_log where target_table = 'platform_journal'`))!.n)).toBeGreaterThanOrEqual(3);
  });

  it('platform ledger posts by itself (A4-04c): paid money, refunds, expenses and voids; never free or pending', async () => {
    await as(ADMIN);
    const entry = (type: string, id: string) =>
      one<{ kind: string; reverses: string | null; reason: string | null; lines: { account: string; amount: string }[] }>(
        `select j.kind, j.reverses, j.reason, (select jsonb_agg(jsonb_build_object('account', l.account, 'amount', l.amount) order by l.id)
           from platform_journal_lines l where l.journal_id = j.id) lines
         from platform_journal j where j.source_type = $1 and j.source_id = $2`, [type, id]);
    // every paid invoice with money has exactly one revenue entry for its amount; free, coupon and unpaid ones have none
    const paid = (await db.query<{ id: string; egp: number; kind: string }>(`select id, egp, kind from invoices where status = 'paid' and egp > 0 and provider <> 'coupon'`)).rows;
    expect(paid.length).toBeGreaterThan(0);
    for (const i of paid) {
      const e = (await entry('invoice', i.id))!;
      expect(e.kind).toBe('revenue');
      expect(e.lines.map((x) => [x.account, Number(x.amount)])).toEqual([['treasury', i.egp * 100], [i.kind === 'quota_addon' ? 'revenue:quota_addon' : i.kind === 'branches' ? 'revenue:branches' : 'revenue:subscriptions', -i.egp * 100]]);
    }
    expect(Number((await one<{ n: string }>(`select count(*) n from platform_journal j where j.source_type = 'invoice'
      and exists (select 1 from invoices i where i.id::text = j.source_id and not (i.status = 'paid' and i.egp > 0 and i.provider <> 'coupon'))`))!.n)).toBe(0);
    // ledger revenue and refunds equal what admin_books counts over all time
    const sums = (await one<{ rev: string; inv: string; ref: string; refl: string; exp: string; expl: string }>(`select
      -- entries of invoices that still exist (a purged shop's history stays in the ledger on purpose)
      (select -coalesce(sum(l.amount), 0) from platform_journal_lines l join platform_journal j on j.id = l.journal_id
         where l.account like 'revenue:%' and j.source_type = 'invoice' and exists (select 1 from invoices i where i.id::text = j.source_id)) rev,
      (select coalesce(sum(egp), 0) * 100 from invoices where status = 'paid' and provider <> 'coupon') inv,
      (select coalesce(sum(egp), 0) * 100 from plan_refunds) ref,
      (select coalesce(sum(l.amount), 0) from platform_journal_lines l join platform_journal j on j.id = l.journal_id
         where l.account = 'contra_revenue:refunds' and exists (select 1 from plan_refunds r where r.id::text = j.source_id)) refl,
      (select coalesce(round(sum(amount) * 100), 0) from platform_expenses where voided_at is null) exp,
      (select coalesce(sum(amount), 0) from platform_journal_lines where account like 'expense:%') expl`))!;
    expect(Number(sums.rev)).toBe(Number(sums.inv));
    expect(Number(sums.refl)).toBe(Number(sums.ref));
    expect(Number(sums.expl)).toBe(Number(sums.exp));
    // a new expense posts, its void posts the reversal with the reason, once
    const x = (await one<{ id: string }>(`select admin_expense_add('ads', 12.34, 'حملة') as id`))!.id;
    expect((await entry('expense', x))!.lines.map((l) => Number(l.amount))).toEqual([1234, -1234]);
    await db.query(`select admin_expense_void($1, 'اتكررت')`, [x]);
    const v = (await entry('expense_void', x))!;
    expect(v).toMatchObject({ kind: 'reversal', reason: 'اتكررت' });
    expect(v.lines.map((l) => Number(l.amount))).toEqual([-1234, 1234]);
    expect(Number((await one<{ n: string }>(`select count(*) n from platform_journal where source_id = $1`, [x]))!.n)).toBe(2);
  });

  it('treasuries (A4-05 part 2): opening, transfer with a fee, other income, reversal, routing and expenses', async () => {
    const uuid = (n: number) => `a4050000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    const id = async (sql: string) => (await one<{ id: string }>(`select ${sql} as id`))!.id;
    type T = { key: string; balance: number; active: boolean; opened: boolean };
    const tr = async (key: string) => (await one<{ l: { treasuries: T[] } }>(`select admin_ledger(${day} - 1, ${day}) as l`))!.l.treasuries.find((x) => x.key === key)!;
    const books = async () => (await one<{ b: { other_revenue_egp: number; fees_egp: number; profit_egp: number } }>(`select admin_books(${day}, ${day}) as b`))!.b;
    await as(C1);
    for (const sql of [`admin_treasury_add('كاش', 'cash', '${uuid(1)}')`, `admin_treasury_opening('unassigned', 1, '${uuid(1)}')`, `admin_treasury_set('unassigned', 'xx', true)`,
      `admin_ledger_transfer('unassigned', 'paymob_clearing', 1, '${uuid(1)}')`, `admin_ledger_revenue('unassigned', 'misc', 1, 'abc', '${uuid(1)}')`, `admin_ledger_reverse('${uuid(1)}', 'abc')`])
      expect(await fails(`select ${sql}`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    // a retried call returns the same treasury; names are not repeated
    const voda = await id(`admin_treasury_add('فودافون 1', 'vodafone_cash', '${uuid(1)}')`);
    expect(await id(`admin_treasury_add('فودافون 1', 'vodafone_cash', '${uuid(1)}')`)).toBe(voda);
    expect(await fails(`select admin_treasury_add('فودافون 1', 'cash', '${uuid(2)}')`)).toMatch(/بنفس الاسم/);
    expect(await fails(`select admin_treasury_add('Paymob 2', 'paymob_clearing', '${uuid(2)}')`)).toMatch(/اختار النوع/);
    const bank = await id(`admin_treasury_add('البنك', 'bank', '${uuid(2)}')`);
    // opening: once, again only after a reversal
    const open = await id(`admin_treasury_opening('${voda}', 1000.5, '${uuid(3)}')`);
    expect(await id(`admin_treasury_opening('${voda}', 1000.5, '${uuid(3)}')`)).toBe(open);
    expect(await tr(voda)).toMatchObject({ balance: 100050, opened: true });
    expect(await fails(`select admin_treasury_opening('${voda}', 5, '${uuid(4)}')`)).toMatch(/متسجل قبل كده/);
    await id(`admin_ledger_reverse('${open}', 'رقم غلط')`);
    expect(await tr(voda)).toMatchObject({ balance: 0, opened: false });
    expect(await fails(`select admin_ledger_reverse('${open}', 'رقم غلط')`)).toMatch(/معكوس قبل كده/);
    await id(`admin_treasury_opening('${voda}', 1000, '${uuid(4)}')`);
    // a transfer is not income or expense; only its fee touches the profit
    const b0 = await books();
    const move = await id(`admin_ledger_transfer('${voda}', '${bank}', 300, '${uuid(5)}', 1.5)`);
    expect(await id(`admin_ledger_transfer('${voda}', '${bank}', 300, '${uuid(5)}', 1.5)`)).toBe(move);
    expect([(await tr(voda)).balance, (await tr(bank)).balance]).toEqual([69850, 30000]);
    const b1 = await books();
    expect(Number(b1.fees_egp) - Number(b0.fees_egp)).toBe(1.5);
    expect(Number(b1.profit_egp) - Number(b0.profit_egp)).toBe(-1.5);
    // other income counts, and its reversal takes it back
    const inc = await id(`admin_ledger_revenue('${bank}', 'marketing', 200.25, 'تصميم بوستات', '${uuid(6)}')`);
    expect(Number((await books()).profit_egp) - Number(b1.profit_egp)).toBe(200.25);
    await id(`admin_ledger_reverse('${inc}', 'العميل رجع')`);
    expect(await books()).toMatchObject({ profit_egp: b1.profit_egp, other_revenue_egp: b0.other_revenue_egp });
    // refused: same treasury, future day, three decimals, no memo, no request id
    expect(await fails(`select admin_ledger_transfer('${bank}', '${bank}', 1, '${uuid(7)}')`)).toMatch(/مختلفتين/);
    expect(await fails(`select admin_ledger_transfer('${voda}', '${bank}', 1, '${uuid(7)}', 0, ${day} + 1)`)).toMatch(/لسه ما جاش/);
    expect(await fails(`select admin_ledger_transfer('${voda}', '${bank}', 1.005, '${uuid(7)}')`)).toMatch(/اكتب المبلغ/);
    expect(await fails(`select admin_ledger_revenue('${bank}', 'misc', 1, '', '${uuid(7)}')`)).toMatch(/من إيه/);
    expect(await fails(`select admin_ledger_transfer('${voda}', '${bank}', 1, null)`)).toMatch(/حدّث الصفحة/);
    // an expense leaves its treasury and its void brings it back; the entry is corrected there, not in the ledger
    const e = await id(`admin_expense_add('ads', 50, '', null, '${uuid(8)}', '${bank}')`);
    expect((await tr(bank)).balance).toBe(25000);
    expect(await fails(`update platform_expenses set treasury = null where id = $1`, [e])).toMatch(/مبيتعدلش/);
    const ej = (await one<{ id: string }>(`select id from platform_journal where source_type = 'expense' and source_id = $1`, [e]))!.id;
    expect(await fails(`select admin_ledger_reverse('${ej}', 'غلط')`)).toMatch(/مبيتعكسش من هنا/);
    await db.query(`select admin_expense_void($1, 'اتكررت')`, [e]);
    expect((await tr(bank)).balance).toBe(30000);
    // money routes by method only while one active treasury has that kind
    const route = async (m: string) => (await one<{ r: string }>(`select platform_treasury_route('${m}') r`))!.r;
    expect([await route('vodafone_cash'), await route('paymob'), await route('instapay'), await route('unassigned')]).toEqual([voda, 'unassigned', 'unassigned', 'unassigned']);
    const voda2 = await id(`admin_treasury_add('فودافون 2', 'vodafone_cash', '${uuid(9)}')`);
    expect(await route('vodafone_cash')).toBe('unassigned');
    // closing: never with money in it, and a closed one takes nothing
    expect(await fails(`select admin_treasury_set('${voda}', 'فودافون 1', false)`)).toMatch(/فيها رصيد/);
    expect(await fails(`select admin_treasury_set('paymob_clearing', 'xx', false)`)).toMatch(/مش موجودة/);
    await id(`admin_treasury_set('${voda2}', 'فودافون قديم', false)`);
    expect(await fails(`select admin_ledger_transfer('${bank}', '${voda2}', 1, '${uuid(10)}')`)).toMatch(/مقفولة/);
    // leave the shared database routing to «unassigned» again
    await id(`admin_ledger_reverse('${move}', 'نهاية الاختبار')`);
    await id(`admin_ledger_transfer('${voda}', 'unassigned', 1000, '${uuid(11)}')`);
    await id(`admin_treasury_set('${voda}', 'فودافون 1', false)`);
    await id(`admin_treasury_set('${bank}', 'البنك', false)`);
    expect((await one<{ ok: boolean }>(`select bool_or(has_function_privilege('authenticated', p.oid, 'execute')) as ok from pg_proc p
      where proname in ('platform_treasury_route', 'platform_treasury_usable', 'platform_piasters', 'platform_ledger_day')`))!.ok).toBe(false);
    expect((await one<{ ok: boolean }>(`select bool_and(has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')) as ok
      from pg_proc p where proname in ('admin_expense_add', 'admin_treasury_add', 'admin_treasury_opening', 'admin_treasury_set', 'admin_ledger_transfer', 'admin_ledger_revenue', 'admin_ledger_reverse')`))!.ok).toBe(true);
  });

  it('fixed monthly vs one-off expenses (A4-05c, #510): schedule, pay once per month, skip, edit, stop, ledger', async () => {
    const uuid = (n: number) => `a405c000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    type Month = { period: string; due: string; status: string; amount: number; expense_id: string | null; paid_amount: number | null; skip_reason: string | null };
    type Fixed = { monthly_total: number; fixed_paid: number; oneoff_paid: number; unpaid: { overdue: number; overdue_amount: number; due_soon: number };
      schedules: { id: string; name: string; amount: number; active: boolean; months: Month[] }[] };
    const today = (await one<{ d: string }>(`select (now() at time zone 'Africa/Cairo')::date::text as d`))!.d;
    const thisMonth = today.slice(0, 8) + '01';
    // the first of the month k months ago (negative: ahead)
    const ago = (k: number) => new Date(Date.UTC(+today.slice(0, 4), +today.slice(5, 7) - 1 - k, 1)).toISOString().slice(0, 10);
    const view = async () => (await one<{ v: Fixed }>(`select admin_expense_schedules(${day} - 400, ${day}) as v`))!.v;
    const failsIn = async (sql: string, params: unknown[] = []) => {
      await db.query('savepoint fx'); const e = await fails(sql, params); await db.query('rollback to savepoint fx'); return e;
    };
    await db.query('begin');
    try {
      await as(C1);
      expect(await failsIn(`select admin_expense_schedules(${day}, ${day})`)).toMatch(/مش مسموح/);
      expect(await failsIn(`select admin_expense_schedule_save(null, 'Railway', 'hosting', 500, null, 5, '${ago(2)}', 3, '${uuid(1)}')`)).toMatch(/مش مسموح/);
      await as(ADMIN);
      // the 31st on a short month falls on its last day
      expect(await one(`select platform_expense_due('2027-02-01', 31)::text as d`)).toEqual({ d: '2027-02-28' });
      expect(await one(`select platform_expense_due('2028-02-01', 30)::text as d`)).toEqual({ d: '2028-02-29' });
      expect(await one(`select platform_expense_due('2027-04-01', 31)::text as d`)).toEqual({ d: '2027-04-30' });
      // bad input is refused
      expect(await failsIn(`select admin_expense_schedule_save(null, 'x', 'hosting', 500, null, 5, '${ago(2)}')`)).toMatch(/اسم/);
      expect(await failsIn(`select admin_expense_schedule_save(null, 'Railway', 'hosting', 0, null, 5, '${ago(2)}')`)).toMatch(/المبلغ/);
      expect(await failsIn(`select admin_expense_schedule_save(null, 'Railway', 'hosting', 500, null, 32, '${ago(2)}')`)).toMatch(/يوم الاستحقاق/);
      // the same request makes one schedule
      const sid = (await one<{ id: string }>(`select admin_expense_schedule_save(null, 'Railway', 'hosting', 500, null, 31, '${ago(2)}', 3, '${uuid(1)}') as id`))!.id;
      expect((await one<{ id: string }>(`select admin_expense_schedule_save(null, 'Railway', 'hosting', 500, null, 31, '${ago(2)}', 3, '${uuid(1)}') as id`))!.id).toBe(sid);
      expect(await one(`select count(*)::int as n from platform_expense_schedules where name = 'Railway'`)).toEqual({ n: 1 });
      const exp0 = (await one<{ n: number }>(`select count(*)::int as n from platform_expenses`))!.n;
      const lines0 = (await one<{ n: number }>(`select count(*)::int as n from platform_journal_lines`))!.n;
      const lines0Max = (await one<{ m: number }>(`select coalesce(max(id), 0)::int as m from platform_journal_lines`))!.m;
      // a due month is a commitment, not money: nothing is written by itself
      let v = await view();
      let s = v.schedules.find((x) => x.id === sid)!;
      expect(v.monthly_total).toBe(500);
      expect(s.months.map((m) => m.period)).toEqual([ago(-1), thisMonth, ago(1), ago(2)]);
      expect(s.months.find((m) => m.period === ago(2))!.status).toBe('overdue');
      expect(await one(`select count(*)::int as n from platform_expenses`)).toEqual({ n: exp0 });
      // paying a month: one expense row and one balanced ledger entry, once per month and per request
      const pay = (period: string, req: number, extra = '') => `select admin_expense_schedule_pay('${sid}', '${period}', '${uuid(req)}'${extra}) as id`;
      const e1 = (await one<{ id: string }>(pay(ago(2), 10)))!.id;
      expect((await one<{ id: string }>(pay(ago(2), 10)))!.id).toBe(e1);
      expect(await failsIn(pay(ago(2), 11))).toMatch(/اتدفع قبل كده/);
      expect(await failsIn(pay(ago(-1), 12))).toMatch(/مش من شهور/);
      expect(await failsIn(pay(ago(3), 13))).toMatch(/مش من شهور/);
      expect(await one(`select category, amount::numeric::text as amount, schedule_id, period::text as period from platform_expenses where id = $1`, [e1]))
        .toEqual({ category: 'hosting', amount: '500.00', schedule_id: sid, period: ago(2) });
      expect(await one(`select sum(l.amount)::int as total, count(*)::int as n from platform_journal_lines l join platform_journal j on j.id = l.journal_id
        where j.source_type = 'expense' and j.source_id = $1`, [e1])).toEqual({ total: 0, n: 2 });
      // a schedule change applies to coming dues only: months already past due, paid or not, keep their amount
      await db.query(`select admin_expense_schedule_save($1, 'Railway Pro', 'hosting', 650, null, 31, '${ago(2)}', 5)`, [sid]);
      const e2 = (await one<{ id: string }>(pay(ago(1), 14)))!.id;
      expect(await one(`select amount::numeric::text as a from platform_expenses where id = $1`, [e2])).toEqual({ a: '500.00' });
      expect(Object.fromEntries((await view()).schedules.find((x) => x.id === sid)!.months.map((m) => [m.period, Number(m.amount)])))
        .toMatchObject({ [ago(1)]: 500, [thisMonth]: 650, [ago(-1)]: 650 });
      expect(await one(`select amount::numeric::text as a from platform_expenses where id = $1`, [e1])).toEqual({ a: '500.00' });
      // a skipped month owes nothing and can't be paid until the skip is undone; a paid month can't be skipped
      expect(await failsIn(`select admin_expense_schedule_skip($1, '${ago(1)}', true, 'اتقفل')`, [sid])).toMatch(/اتدفع/);
      await db.query(`select admin_expense_schedule_skip($1, '${thisMonth}', true, 'الخدمة كانت واقفة')`, [sid]);
      expect(await failsIn(pay(thisMonth, 15))).toMatch(/اتعدّى/);
      v = await view(); s = v.schedules.find((x) => x.id === sid)!;
      expect(Object.fromEntries(s.months.map((m) => [m.period, m.status]))).toMatchObject({ [ago(2)]: 'paid', [ago(1)]: 'paid', [thisMonth]: 'skipped' });
      await db.query(`select admin_expense_schedule_skip($1, '${thisMonth}', false)`, [sid]);
      // voiding a payment frees its month; the ledger gets the reversal
      await db.query(`select admin_expense_void($1, 'اتسجلت غلط')`, [e2]);
      const e3 = (await one<{ id: string }>(pay(ago(1), 16)))!.id;
      expect(e3).not.toBe(e2);
      // fixed vs one-off paid in the period, apart from what is still owed
      await db.query(`select admin_expense_add('tools', 40, 'Figma', null, '${uuid(20)}')`);
      v = await view();
      expect(v.fixed_paid).toBeGreaterThanOrEqual(1000);
      expect(v.oneoff_paid).toBeGreaterThanOrEqual(40);
      expect(v.monthly_total).toBe(650);
      // stopping keeps the payments and owes nothing more
      await db.query(`select admin_expense_schedule_active($1, false)`, [sid]);
      v = await view(); s = v.schedules.find((x) => x.id === sid)!;
      expect(v.monthly_total).toBe(0);
      expect(s.months.every((m) => m.status === 'paid')).toBe(true);
      expect(await one(`select count(*)::int as n from platform_expenses where schedule_id = $1 and voided_at is null`, [sid])).toEqual({ n: 2 });
      // two changes in a row never reach back to a month that was already due
      const sid2 = (await one<{ id: string }>(`select admin_expense_schedule_save(null, 'Figma team', 'tools', 100, null, 1, '${ago(4)}', 3, '${uuid(2)}') as id`))!.id;
      await db.query(`select admin_expense_schedule_save($1, 'Figma team', 'tools', 200, null, 28, '${ago(4)}', 3)`, [sid2]);
      await db.query(`select admin_expense_schedule_save($1, 'Figma team', 'tools', 300, null, 28, '${ago(4)}', 3)`, [sid2]);
      const months2 = async () => Object.fromEntries((await view()).schedules.find((x) => x.id === sid2)!.months.map((m) => [m.period, m]));
      let m2 = await months2();
      for (const k of [4, 3, 2, 1]) expect(m2[ago(k)]).toMatchObject({ status: 'overdue', amount: 100 });
      expect(m2[ago(-1)]).toMatchObject({ amount: 300 });
      // on the 1st this month is due today, not past due yet, so the change reaches it
      expect(Number(m2[thisMonth].amount)).toBe(today === thisMonth ? 300 : 100);
      expect((await view()).unpaid.overdue_amount).toBeGreaterThanOrEqual(400);
      // stopped two months ago: what fell due while it was stopped comes back skipped, what was owed before stays overdue
      await db.query(`select admin_expense_schedule_active($1, false)`, [sid2]);
      await db.query(`update platform_expense_schedules set stopped_on = '${ago(2)}'::date + 4 where id = $1`, [sid2]);
      await db.query(`select admin_expense_schedule_active($1, false)`, [sid2]);   // pressed twice: the day stays
      await db.query(`select admin_expense_schedule_active($1, true)`, [sid2]);
      m2 = await months2();
      expect(m2[ago(2)].status).toBe('overdue');
      expect(m2[ago(1)]).toMatchObject({ status: 'skipped', skip_reason: 'المصروف كان متوقف' });
      await db.query(`select admin_expense_schedule_skip($1, '${ago(1)}', false)`, [sid2]);
      expect((await months2())[ago(1)].status).toBe('overdue');
      expect((await one<{ ok: boolean }>(`select has_table_privilege('authenticated', 'platform_expense_terms', 'select') as ok`))!.ok).toBe(false);
      // a paid row is as fixed as any expense
      expect(await failsIn(`update platform_expenses set period = '${thisMonth}' where id = $1`, [e1])).toMatch(/مبيتعدلش/);
      expect(await failsIn(`delete from platform_expenses where id = $1`, [e1])).toMatch(/.+/);
      // every new line in the ledger still balances
      expect(Number((await one<{ t: string }>(`select coalesce(sum(amount), 0) as t from platform_journal_lines where id > ${lines0Max}`))!.t)).toBe(0);
      expect((await one<{ n: number }>(`select count(*)::int as n from platform_journal_lines`))!.n).toBeGreaterThan(lines0);
      // browser roles: books staff only, and never the internal helper
      expect((await one<{ ok: boolean }>(`select bool_and(has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')) as ok
        from pg_proc p where proname in ('admin_expense_schedule_save', 'admin_expense_schedule_active', 'admin_expense_schedule_pay', 'admin_expense_schedule_skip', 'admin_expense_schedules')`))!.ok).toBe(true);
      expect((await one<{ ok: boolean }>(`select has_function_privilege('authenticated', 'platform_expense_due(date, int)', 'execute') as ok`))!.ok).toBe(false);
      expect((await one<{ ok: boolean }>(`select has_table_privilege('authenticated', 'platform_expense_schedules', 'select') as ok`))!.ok).toBe(false);
    } finally {
      await db.query('rollback');
    }
  });
});

describe('no passwords: customers book on an anonymous session, shops need Google', () => {
  const A1 = '00000000-0000-0000-0000-0000000000a1', A2 = '00000000-0000-0000-0000-0000000000a2';
  const BOSS = '00000000-0000-0000-0000-0000000000b9';
  let s3 = '';
  // Supabase puts { is_anonymous: true } in the JWT of an anonymous sign-in
  const asAnon = async (uid: string) => { await as(uid); await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: uid, is_anonymous: true })]); };
  const asReal = async (uid: string) => { await as(uid); await db.query(`select set_config('request.jwt.claims', '', false)`); };
  // a guest books only after a WhatsApp code confirmed the number (/api/phone/link sets the mark)
  const codeOk = (uid: string) => db.query('update profiles set phone_verified = true where id = $1', [uid]);
  beforeAll(async () => {
    for (const id of [A1, A2, BOSS]) await db.query('insert into auth.users (id) values ($1) on conflict do nothing', [id]);
    await asReal(BOSS);
    s3 = (await one<{ id: string }>(
      `select register_owner('حسن', '01056565656', 'صالون حسن', 'الدقي', 30.03, 31.21, '10 ص – 12', array['حسن'], '{"hair":70}'::jsonb) as id`))!.id;
    await db.query(`select shop_choose_tier($1, 'pro')`, [s3]);
    await as(ADMIN); await db.query(`select admin_set_verified($1, true)`, [s3]);
    await db.query(`update shops set is_open = true where id = $1`, [s3]);
  });
  afterAll(async () => { await asReal(ADMIN); });

  it('an anonymous customer books with name + phone and sees only their own booking', async () => {
    await asAnon(A1);
    expect((await one<{ a: boolean }>(`select is_anonymous() as a`))!.a).toBe(true);
    await one(`select ensure_profile('زبون مستعجل', '01044444444')`);
    await codeOk(A1);
    const r = (await one<{ r: { status: string } }>(`select book($1, '[["hair"]]'::jsonb) as r`, [s3]))!.r;
    expect(['queued', 'requested']).toContain(r.status);
    expect(((await one<{ b: unknown[] }>(`select my_bookings() as b`))!.b).length).toBe(1);
    await asAnon(A2);
    await one(`select ensure_profile('حد تاني', '01077777700')`);
    expect(((await one<{ b: unknown[] }>(`select my_bookings() as b`))!.b).length).toBe(0);   // never someone else's
  });

  it('the same number on another device waits until its booking ends; no takeover', async () => {
    await asAnon(A2);
    await one(`select ensure_profile('زبون مستعجل', '+201044444444')`);   // same number in international form
    await codeOk(A2);
    expect(await fails(`select book($1, '[["hair"]]'::jsonb)`, [s3])).toMatch(/جهاز تاني/);
    expect(((await one<{ b: unknown[] }>(`select my_bookings() as b`))!.b).length).toBe(0);
    await asAnon(A1);
    expect(await fails(`select book($1, '[["hair"]]'::jsonb)`, [s3])).toMatch(/حجز شغال/);   // one at a time still holds
  });

  it('limits repeated guest bookings after cancellations without counting a network retry twice', async () => {
    const guest = '00000000-0000-0000-0000-000000009504';
    await db.query('insert into auth.users (id, is_anonymous) values ($1, true)', [guest]);
    await asAnon(guest);
    await one(`select ensure_profile('زبون', '01295040000')`);
    await codeOk(guest);
    const ids = ['guest-retry-one', 'guest-retry-two', 'guest-retry-three'];
    for (const id of ids) {
      const book = () => one<{ r: { ticket_ids: string[] } }>(`select book($1, '[["hair"]]', p_request_id => $2) as r`, [s3, id]);
      const first = await book();
      expect(await book()).toEqual(first);
      await one(`select cancel($1)`, [first!.r.ticket_ids[0]]);
    }
    expect(await fails(`select book($1, '[["hair"]]')`, [s3])).toMatch(/حجوزات كتير/);
    await asReal(BOSS);
  });

  it('limits a rush of guest appointment requests including auto-accepted bookings', async () => {
    const owner = '00000000-0000-0000-0000-000000009505';
    const guest = '00000000-0000-0000-0000-000000009506';
    await db.query(`insert into auth.users (id, is_anonymous) values ($1, false), ($2, true)`, [owner, guest]);
    await asReal(owner);
    const shopId = (await one<{ id: string }>(`select register_owner('رامي', '01095050000', 'صالون المواعيد', 'الدقي', 30.03, 31.21) as id`))!.id;
    await one(`select shop_service_configure($1, 'hair', 'قصة', 80, true, '', null, 30)`, [shopId]);   // R9.10: bookings need a priced service
    await asReal(ADMIN);
    await one(`select admin_set_verified($1, true)`, [shopId]);
    await asAnon(guest);
    await one(`select ensure_profile('زبون', '01295060000')`);
    await codeOk(guest);
    await db.query(`with accounts as (
      insert into auth.users (id, is_anonymous) select gen_random_uuid(), true from generate_series(1, 12) returning id
    ), people as (
      insert into profiles (id, full_name, phone) select id, 'زبون', '010' || lpad(row_number() over ()::text, 8, '0') from accounts returning id, phone
    )
    insert into tickets (shop_id, customer_id, group_id, group_index, name, phone, source, services, duration_min, price, status, requested_at, scheduled_at)
    select $1, id, gen_random_uuid(), 1, 'زبون', phone, 'app', '{}', 30, 0, 'booked', now(), now() + interval '2 days'
    from people`, [shopId]);
    expect(await fails(`select book($1, '[["hair"]]', p_at => now() + interval '3 days')`, [shopId])).toMatch(/مواعيد كتير/);
    expect(await one(`select book($1, '[["hair"]]')->>'status' as status`, [shopId])).toEqual({ status: 'requested' });
    await asReal(ADMIN);
  });

  it('an anonymous session can never open a shop, join as a worker or become a barber', async () => {
    await asAnon(A2);
    expect(await fails(`select register_owner('نصاب', '01088880000', 'محل وهمي', 'x', 30, 31, '', array['x'], '{}'::jsonb)`)).toMatch(/لازم يعمل حساب|Gmail/);
    const code = (await one<{ c: string }>(`select invite_code as c from shops where id = $1`, [s3]))!.c;
    expect(await fails(`select join_as_worker('نصاب', '01088880000', $1)`, [code])).toMatch(/Gmail|حساب/);
    await asReal(BOSS);
    expect((await one<{ a: boolean }>(`select is_anonymous() as a`))!.a).toBe(false);
  });

  it('a barber with a password (phone or e-mail) must link a Gmail before opening a shop', async () => {
    const PH = '00000000-0000-0000-0000-0000000000b8';
    await db.query('insert into auth.users (id) values ($1)', [PH]);
    await db.query(`delete from auth.identities where user_id = $1`, [PH]);   // phone + password, no Gmail yet
    await asReal(PH);
    expect((await one<{ g: boolean }>(`select my_has_gmail() as g`))!.g).toBe(false);
    expect(await fails(`select register_owner('مصطفى', '01055551234', 'صالون مصطفى', 'x', 30, 31, '', array['مصطفى'], '{}'::jsonb)`)).toMatch(/Gmail/);
    // linked in «حسابي» (confirmed by a code) → allowed; a linked Google works the same
    await one(`select ensure_profile('مصطفى', '01055551234')`);
    await db.query(`insert into recovery_emails (user_id, email) values ($1, 'mostafa.shop@gmail.com')`, [PH]);
    expect((await one<{ g: boolean }>(`select my_has_gmail() as g`))!.g).toBe(true);
    expect(await one(`select register_owner('مصطفى', '01055551234', 'صالون مصطفى', 'x', 30, 31, '', array['مصطفى'], '{}'::jsonb) is not null as ok`)).toEqual({ ok: true });
  });
});

describe('home visits are off (home_visits_off)', () => {
  const RPCS = [
    'home_request_create', 'home_my_requests', 'home_shop_requests', 'home_shops_for', 'home_offer',
    'home_withdraw', 'home_choose', 'home_cancel', 'home_done', 'home_messages_list', 'home_send',
    'shop_set_home', 'shop_home_price_get', 'shop_home_price_set',
  ];

  it('closes every home-visit RPC to browser roles', async () => {
    const sigs = (await db.query<{ sig: string }>(`select p.oid::regprocedure::text as sig from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = any($1)`, [RPCS])).rows.map((r) => r.sig);
    expect(sigs.length).toBeGreaterThanOrEqual(RPCS.length);
    for (const sig of sigs) {
      expect(await one(`select has_function_privilege('anon', $1, 'execute') as anon,
        has_function_privilege('authenticated', $1, 'execute') as authenticated`, [sig]))
        .toEqual({ anon: false, authenticated: false });
    }
  });

  it('turns home visits off for every shop and keeps the rows', async () => {
    const before = (await one<{ n: number }>(`select count(*)::int as n from home_requests`))!.n;
    await db.query(`update shops set home_service = true where id = $1`, [shop]);
    const migration = FILES.find((name) => name.endsWith('_home_visits_off.sql'))!;
    await db.exec(fs.readFileSync(path.join(DIR, migration), 'utf8'));
    expect(await one(`select count(*)::int as n from shops where home_service`)).toEqual({ n: 0 });
    expect(await one(`select count(*)::int as n from home_requests`)).toEqual({ n: before });
  });
});

describe('no public review replies (no_review_replies)', () => {
  it('closes shop_review_reply to browser roles and keeps old replies', async () => {
    const sigs = (await db.query<{ sig: string }>(`select p.oid::regprocedure::text as sig from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = 'shop_review_reply'`)).rows.map((r) => r.sig);
    expect(sigs.length).toBeGreaterThanOrEqual(1);
    for (const sig of sigs) {
      expect(await one(`select has_function_privilege('anon', $1, 'execute') as anon,
        has_function_privilege('authenticated', $1, 'execute') as authenticated`, [sig]))
        .toEqual({ anon: false, authenticated: false });
    }
    expect(await one(`select count(*) > 0 as kept from information_schema.columns where table_name = 'reviews' and column_name = 'reply'`)).toEqual({ kept: true });
  });
});

describe('plan usage alerts at 80, 90 and 100 % (usage_alerts_80_90_100)', () => {
  it('tells the owner once at each step', async () => {
    const before = await used();
    const lim = (await one<{ l: number | null }>(`select ticket_limit($1) as l`, [shop]))!.l;
    const saved = lim == null ? (await one<{ p: string }>(`select plan as p from subscriptions where shop_id = $1`, [shop]))!.p : null;
    if (lim == null) await db.query(`update subscriptions set plan = 'start' where shop_id = $1`, [shop]);   // a plan with a limit
    const L = (await one<{ l: number }>(`select ticket_limit($1) as l`, [shop]))!.l;
    const titles = async () => (await db.query<{ title: string }>(
      `select title from notifications where shop_id = $1 and title like '%باقتك%' and created_at > now() - interval '1 minute' order by id`, [shop])).rows.map((r) => r.title);
    const start = (await titles()).length;
    try {
      await setUsed(Math.ceil(L * 0.8) - 1);
      expect(await one(`select take_tickets($1, 1) as r`, [shop])).toEqual({ r: null });
      await setUsed(Math.ceil(L * 0.9) - 1);
      expect(await one(`select take_tickets($1, 1) as r`, [shop])).toEqual({ r: null });
      await setUsed(L - 1);
      expect(await one(`select take_tickets($1, 1) as r`, [shop])).toEqual({ r: null });
      expect((await titles()).slice(start)).toEqual(['استخدمت 80% من باقتك', 'استخدمت 90% من باقتك', 'باقتك اتملت الشهر ده']);
      expect((await one<{ r: string | null }>(`select take_tickets($1, 1) as r`, [shop]))!.r).toMatch(/حد باقتك/);   // at the limit
    } finally {
      await setUsed(before);
      if (saved) await db.query(`update subscriptions set plan = $2 where shop_id = $1`, [shop, saved]);
    }
  });
});

describe('phase 02: the four plans and their limits (plans_v2_system_tier)', () => {
  const setPlan = (p: string) => db.query(`update subscriptions set plan = $2 where shop_id = $1`, [shop, p]);
  const planOf = async () => (await one<{ p: string }>(`select plan as p from subscriptions where shop_id = $1`, [shop]))!.p;

  it('has System, Basic, Pro and Business with their limits and switches', async () => {
    const rows = (await db.query<Record<string, unknown>>(
      `select key, name_en, max_staff, max_chairs, public_listing, referral_rewards, public_offer
       from plans where active order by sort`)).rows;
    expect(rows).toEqual([
      { key: 'system', name_en: 'Ehlaqly System', max_staff: 5, max_chairs: 5, public_listing: false, referral_rewards: false, public_offer: false },
      { key: 'start', name_en: 'Ehlaqly Basic', max_staff: 1, max_chairs: null, public_listing: true, referral_rewards: true, public_offer: true },
      { key: 'pro', name_en: 'Ehlaqly Pro', max_staff: 15, max_chairs: 15, public_listing: true, referral_rewards: true, public_offer: true },
      { key: 'chain', name_en: 'Ehlaqly Business', max_staff: 50, max_chairs: 50, public_listing: true, referral_rewards: true, public_offer: true },
    ]);
    expect(await one(`select (plan_quote('system', 'month')->>'egp')::int as egp, (plan_quote('system', 'year')->>'egp')::int as year`))
      .toEqual({ egp: 150, year: 1500 });
    const pub = (await one<{ p: { key: string; icon: string }[] }>(`select plans_public() as p`))!.p;
    expect(pub.map((x) => x.key)).toEqual(['system', 'start', 'pro', 'chain']);
  });

  it('a System shop is hidden from customers and takes no platform bookings', async () => {
    const before = await planOf();
    const slug = (await one<{ s: string }>(`select slug as s from shops where id = $1`, [shop]))!.s;
    try {
      await setPlan('system');
      expect(await one(`select count(*)::int as n from nearby_shops(29.96, 31.25, 5) where id = $1`, [shop])).toEqual({ n: 0 });
      expect(await one(`select shop_bookable($1) as b`, [shop])).toEqual({ b: false });
      await as(C3);
      expect(await one(`select shop_public($1) is null as hidden`, [slug])).toEqual({ hidden: true });
      expect(await fails(`select book($1, '[["hair"]]'::jsonb)`, [shop])).toMatch(/مش بياخد حجوزات/);
      await as(OWNER);
      expect(await one(`select (shop_public($1)->>'preview')::boolean as preview`, [slug])).toEqual({ preview: true });
      expect(await one(`select referral_available($1) as n`, [shop])).toEqual({ n: 0 });
    } finally { await setPlan(before); }
    expect(await one(`select shop_bookable($1) as b`, [shop])).toEqual({ b: true });
  });

  it('refuses a chair or a linked worker beyond the plan limit (hint plan_limit)', async () => {
    const before = await planOf();
    const added: string[] = [];
    try {
      await setPlan('system');
      let n = (await one<{ n: number }>(`select count(*)::int as n from chairs where shop_id = $1`, [shop]))!.n;
      while (n < 5) {
        added.push((await one<{ id: string }>(`insert into chairs (shop_id, position, barber_name) values ($1, $2, 'حد') returning id`, [shop, 100 + n]))!.id);
        n++;
      }
      const err = await db.query(`insert into chairs (shop_id, position, barber_name) values ($1, 200, 'زيادة')`, [shop]).then(() => null, (e: { message: string; hint?: string }) => e);
      expect(err?.message).toMatch(/5 كرسي بس/);
      expect(err?.hint).toBe('plan_limit');
      await setPlan('pro');   // 15 chairs: room again
      added.push((await one<{ id: string }>(`insert into chairs (shop_id, position, barber_name) values ($1, 201, 'تاني') returning id`, [shop]))!.id);
    } finally {
      if (added.length) await db.query(`delete from chairs where id = any($1::uuid[])`, [added]);
      await setPlan(before);
    }
  });

  it('System takes no free days once its own 7 are over', async () => {
    const before = await planOf();
    const st = (await one<{ s: string }>(`select status as s from subscriptions where shop_id = $1`, [shop]))!.s;
    try {
      await db.query(`update subscriptions set status = 'trial', trial_started_at = now() - interval '8 days' where shop_id = $1`, [shop]);
      await as(OWNER);
      expect(await fails(`select shop_choose_tier($1, 'system')`, [shop])).toMatch(/الأيام المجانية لباقة .* خلصت/);
    } finally {
      await db.query(`update subscriptions set status = $2, plan = $3 where shop_id = $1`, [shop, st, before]);
    }
  });

  it('only the admin changes plan limits', async () => {
    await as(OWNER);
    expect(await fails(`select admin_set_plan_limits('pro', 20, 20)`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    expect(await one(`select (admin_set_plan_limits('pro', 20, 20)->>'max_chairs')::int as c`)).toEqual({ c: 20 });
    await db.query(`select admin_set_plan_limits('pro', 15, 15)`);
  });
});

describe('«سجل الطلبات» (shop_request_log)', () => {
  it('shows the shop its past platform requests, newest first; strangers get nothing', async () => {
    await as(OWNER);
    const log = (await one<{ l: { request_id: string; status: string; people: number }[] }>(`select shop_request_log($1, 365) as l`, [shop]))!.l;
    const groups = (await one<{ n: number }>(
      `select count(distinct group_id)::int as n from tickets where shop_id = $1 and source = 'app' and group_id is not null and requested_at >= now() - interval '365 days'`, [shop]))!.n;
    expect(log.length).toBe(Math.min(groups, 300));
    expect(log.every((x) => typeof x.status === 'string' && x.people >= 1)).toBe(true);
    await as(C3);
    expect(await fails(`select shop_request_log($1)`, [shop])).toMatch(/مسموح/);
  });

  it('filters the request archive for staff and pages tied timestamps without losing groups', async () => {
    await db.query('begin');
    try {
      const worker = (await one<{ id: string }>(
        `select id from chairs where shop_id = $1 order by position limit 1`, [shop]))!.id;
      await db.query(`
        with groups as (
          select gen_random_uuid() as id from generate_series(1, 53)
        )
        insert into tickets (shop_id, group_id, group_index, group_size, name, phone, source, services,
          duration_min, price, preferred_chair_id, status, requested_at)
        select $1, g.id, member.idx, 2, 'Archive fixture', '01012223334', 'app', array[member.svc], 30, 50,
          case when member.idx = 2 then $2::uuid end, 'expired', now() - interval '40 days'
        from groups g cross join (values (1, 'hair'), (2, 'beard')) as member(idx, svc)`, [shop, worker]);
      await as(OWNER);
      type Page = { rows: { request_id: string; requested_at: string; people: number; price: number }[];
        hasMore: boolean; services: string[]; barbers: { id: string }[] };
      const page = async (days: number, at: string | null = null, id: string | null = null) =>
        (await one<{ result: Page }>(`select shop_request_history($1, $2, '12223334', array['expired'],
          'beard', $3, $4, $5) as result`, [shop, days, worker, at, id]))!.result;

      expect((await page(30)).rows).toHaveLength(0);
      const recent = await page(90);
      expect(recent.rows).toHaveLength(50);
      expect(recent.hasMore).toBe(true);
      expect(recent.rows.every((row) => row.people === 2 && row.price === 100)).toBe(true);
      expect(recent.services).toContain('beard');
      expect(recent.barbers.map((barber) => barber.id)).toContain(worker);

      const last = recent.rows.at(-1)!;
      const older = await page(90, last.requested_at, last.request_id);
      expect(older.rows).toHaveLength(3);
      expect(older.hasMore).toBe(false);
      expect(new Set([...recent.rows, ...older.rows].map((row) => row.request_id)).size).toBe(53);
      await as(C3);
      expect(await fails(`select shop_request_history($1)`, [shop])).toMatch(/مسموح/);
    } finally {
      await db.query('rollback');
    }
  });
});

describe('a shop stops a customer from booking with it (shop_customer_blocks)', () => {
  it('blocks the customer of a request, rejects it, refuses their next booking here, and can undo', async () => {
    await clearQueue(); await setUsed(0);
    const r = await request(C3, '[["hair"]]');
    await as(C2);
    expect(await fails(`select shop_block_request($1)`, [r.request_id])).toMatch(/مسموح/);   // not this shop's staff
    await as(OWNER);
    await db.query(`select shop_block_request($1)`, [r.request_id]);
    expect(await one(`select status from tickets where group_id = $1 limit 1`, [r.request_id])).toEqual({ status: 'rejected' });
    const list = (await one<{ l: { customer_id: string }[] }>(`select shop_blocked_customers($1) as l`, [shop]))!.l;
    expect(list.map((x) => x.customer_id)).toEqual([C3]);
    await as(C3);
    expect(await fails(`select book($1, '[["hair"]]'::jsonb)`, [shop])).toMatch(/مش بياخد حجوزات منك/);
    await as(OWNER);
    await db.query(`select shop_unblock_customer($1, $2)`, [shop, C3]);
    const again = await request(C3, '[["hair"]]');
    expect(again.status).toBe('requested');
    await clearQueue();
  });
});

describe('the shop proposes another time; the customer decides (propose_new_time)', () => {
  const firstSlot = async () => {
    await as(OWNER);
    const s = (await one<{ s: { at: string }[] }>(`select shop_slots($1, ((now() at time zone 'Africa/Cairo')::date + 3), 30) as s`, [shop]))!.s;
    expect(s.length).toBeGreaterThan(0);
    return s[0].at;
  };
  const status = async (g: string) => (await one<{ s: string; at: string | null; p: string | null }>(
    `select status as s, scheduled_at as at, proposed_at as p from tickets where group_id = $1 limit 1`, [g]))!;

  it('a yes books the proposed time at once', async () => {
    await clearQueue(); await setUsed(0);
    const r = await request(C1, '[["hair"]]');
    const at = await firstSlot();
    expect(await fails(`select shop_propose_time($1, now() + interval '1 hour 7 minutes')`, [r.request_id])).toMatch(/مش متاح/);
    await db.query(`select shop_propose_time($1, $2)`, [r.request_id, at]);
    expect((await status(r.request_id)).s).toBe('requested');
    await as(C2);
    expect(await fails(`select customer_answer_proposal($1, true)`, [r.request_id])).toMatch(/مفيش ميعاد مقترح/);
    await as(C1);
    expect((await one<{ r: { status: string } }>(`select customer_answer_proposal($1, true) as r`, [r.request_id]))!.r.status).toBe('accepted');
    const st = await status(r.request_id);
    expect(st.s).toBe('booked');
    expect(+new Date(st.at!)).toBe(+new Date(at));
    expect(st.p).toBeNull();
    await clearQueue();
    await db.query(`update tickets set status = 'cancelled' where group_id = $1`, [r.request_id]);
  });

  it('a no cancels the request; no answer in 30 minutes closes it', async () => {
    await clearQueue(); await setUsed(0);
    const r = await request(C1, '[["hair"]]');
    await db.query(`select shop_propose_time($1, $2)`, [r.request_id, await firstSlot()]);
    await as(C1);
    expect((await one<{ r: { status: string } }>(`select customer_answer_proposal($1, false) as r`, [r.request_id]))!.r.status).toBe('cancelled');
    const r2 = await request(C1, '[["hair"]]');
    await db.query(`select shop_propose_time($1, $2)`, [r2.request_id, await firstSlot()]);
    await db.query(`update tickets set requested_at = now() - interval '20 minutes' where group_id = $1`, [r2.request_id]);
    await db.query(`select requests_tick()`);
    expect((await status(r2.request_id)).s).toBe('requested');   // still within its 30 minutes
    await db.query(`update tickets set requested_at = now() - interval '31 minutes' where group_id = $1`, [r2.request_id]);
    await db.query(`select requests_tick()`);
    expect((await status(r2.request_id)).s).toBe('expired');
  });
});

describe('late grace is 10 minutes by default (late_grace_10_minutes)', () => {
  it('a new shop waits 10 minutes for a called customer', async () => {
    expect(await one(`select column_default as d from information_schema.columns where table_name = 'shops' and column_name = 'grace_minutes'`))
      .toEqual({ d: '10' });
  });
});

describe('the shop calendar (shop_calendar)', () => {
  it('lists the bookings with a time in the chosen dates; staff only; at most two months', async () => {
    await clearQueue(); await setUsed(0);
    const r = await request(C1, '[["hair"]]');
    await as(OWNER);
    const at = (await one<{ s: { at: string }[] }>(`select shop_slots($1, ((now() at time zone 'Africa/Cairo')::date + 5), 30) as s`, [shop]))!.s[0].at;
    await db.query(`update tickets set scheduled_at = $2 where group_id = $1`, [r.request_id, at]);
    const day = `((now() at time zone 'Africa/Cairo')::date + 5)`;
    const cal = (await one<{ c: { request_id: string; status: string }[] }>(`select shop_calendar($1, ${day}, ${day}) as c`, [shop]))!.c;
    expect(cal.map((x) => x.request_id)).toContain(r.request_id);
    const other = (await one<{ c: unknown[] }>(`select shop_calendar($1, ${day} + 1, ${day} + 2) as c`, [shop]))!.c;
    expect(other.some((x) => (x as { request_id: string }).request_id === r.request_id)).toBe(false);
    expect(await fails(`select shop_calendar($1, current_date, current_date + 90)`, [shop])).toMatch(/شهرين/);
    await as(C3);
    expect(await fails(`select shop_calendar($1, current_date, current_date)`, [shop])).toMatch(/مسموح/);
    await clearQueue();
    await db.query(`update tickets set status = 'cancelled' where group_id = $1`, [r.request_id]);
  });
});

describe('queue: skip to the end, cancel with a reason (queue_skip_cancel)', () => {
  it('moves a waiting customer to the end and cancels a turn only with a reason', async () => {
    await clearQueue(); await setUsed(0);
    await db.query(`update chairs set status = 'off' where shop_id = $1`, [shop]);   // nobody gets a chair: both wait
    try {
      const a = await request(C1, '[["hair"]]'); await respond(a.request_id, true);
      const b = await request(C2, '[["hair"]]'); await respond(b.request_id, true);
      const tk = async (g: string) => (await one<{ id: string; pos: number; status: string }>(
        `select id, queue_pos as pos, status from tickets where group_id = $1 limit 1`, [g]))!;
      const first = await tk(a.request_id);
      expect(first.status).toBe('queued');
      await as(C3);
      expect(await fails(`select shop_queue_skip($1)`, [first.id])).toMatch(/مسموح/);
      await as(OWNER);
      await db.query(`select shop_queue_skip($1)`, [first.id]);
      expect((await tk(a.request_id)).pos).toBeGreaterThan((await tk(b.request_id)).pos);
      expect(await fails(`select shop_queue_cancel($1, '  ')`, [first.id])).toMatch(/سبب/);
      await db.query(`select shop_queue_cancel($1, 'المحل هيقفل بدري')`, [first.id]);
      expect((await tk(a.request_id)).status).toBe('cancelled');
      expect((await one<{ n: number }>(`select count(*)::int as n from notifications where user_id = $1 and title = 'المحل لغى دورك'`, [C1]))!.n).toBeGreaterThan(0);
    } finally {
      await db.query(`update chairs set status = 'free' where shop_id = $1 and status = 'off'`, [shop]);
      await clearQueue();
    }
  });
});

describe('booking cancellation before service', () => {
  it('requires a shop reason for an appointment and keeps members already being served', async () => {
    await db.query('begin');
    try {
      const group = (await one<{ id: string }>(`select gen_random_uuid() as id`))!.id;
      const { rows: tickets } = await db.query<{ id: string }>(`
        insert into tickets (shop_id, customer_id, group_id, group_index, group_size,
          name, source, services, duration_min, price, status, scheduled_at)
        select $1, $2, $3, member, 3, 'Booking cancellation fixture', 'app', array['hair'], 30, 80,
          case member when 1 then 'booked' when 2 then 'called' else 'serving' end, now() + interval '2 days'
        from generate_series(1,3) member returning id`, [shop, C1, group]);
      await as(OWNER);
      await db.query('savepoint reason_required');
      expect(await fails(`select shop_close_ticket($1,'cancel')`, [tickets[0].id])).toMatch(/سبب الإلغاء/);
      await db.query('rollback to savepoint reason_required');
      await db.query(`select shop_queue_cancel($1, ' المحل هيقفل بدري ')`, [tickets[0].id]);
      expect(await one(`select status, reject_reason from tickets where id=$1`, [tickets[0].id]))
        .toEqual({ status: 'cancelled', reject_reason: 'المحل هيقفل بدري' });

      await as(C1);
      await db.query(`select cancel($1)`, [tickets[1].id]);
      const { rows } = await db.query<{ status: string }>(`select status from tickets where group_id=$1 order by group_index`, [group]);
      expect(rows.map((row) => row.status)).toEqual(['cancelled','cancelled','serving']);
      await db.query('savepoint already_serving');
      expect(await fails(`select cancel($1)`, [tickets[2].id])).toMatch(/بعد بدء الخدمة/);
      await db.query('rollback to savepoint already_serving');
    } finally {
      await db.query('rollback');
    }
  });
});

describe('queue: move a waiting customer to a chair (queue_move_chair)', () => {
  it('sets the preferred chair of this shop only, or any chair', async () => {
    await clearQueue(); await setUsed(0);
    await db.query(`update chairs set status = 'off' where shop_id = $1`, [shop]);
    try {
      const a = await request(C1, '[["hair"]]'); await respond(a.request_id, true);
      const id = (await one<{ id: string }>(`select id from tickets where group_id = $1 limit 1`, [a.request_id]))!.id;
      const chair = (await one<{ id: string }>(`select id from chairs where shop_id = $1 order by position desc limit 1`, [shop]))!.id;
      await as(OWNER);
      await db.query(`select shop_queue_move($1, $2)`, [id, chair]);
      expect(await one(`select preferred_chair_id as c from tickets where id = $1`, [id])).toEqual({ c: chair });
      const foreign = (await one<{ id: string }>(`select id from chairs where shop_id <> $1 limit 1`, [shop]))?.id;
      if (foreign) expect(await fails(`select shop_queue_move($1, $2)`, [id, foreign])).toMatch(/مش في محلك/);
      await db.query(`select shop_queue_move($1, null)`, [id]);
      expect(await one(`select preferred_chair_id as c from tickets where id = $1`, [id])).toEqual({ c: null });
      await as(C3);
      expect(await fails(`select shop_queue_move($1, null)`, [id])).toMatch(/مسموح/);
    } finally {
      await db.query(`update chairs set status = 'free' where shop_id = $1 and status = 'off'`, [shop]);
      await clearQueue();
    }
  });
});

describe('the longest wait a shop accepts (shop_max_wait)', () => {
  it('refuses a «now» booking while the expected wait is longer; owner sets it', async () => {
    await clearQueue(); await setUsed(0);
    await db.query(`update chairs set status = 'off' where shop_id = $1`, [shop]);   // nobody served: the wait grows
    try {
      await as(WORKER);
      expect(await fails(`select shop_max_wait_set($1, 30)`, [shop])).toMatch(/صاحب المحل|مسموح/);
      await as(OWNER);
      expect(await fails(`select shop_max_wait_set($1, 5)`, [shop])).toMatch(/15/);
      await db.query(`select shop_max_wait_set($1, 15)`, [shop]);
      expect(await one(`select shop_max_wait_get($1) as m`, [shop])).toEqual({ m: 15 });
      // fill the queue until the expected wait passes 15 minutes
      for (const c of [C1, C2]) { const r = await request(c, '[["hair"]]'); await respond(r.request_id, true); }
      const wait = (await one<{ w: number }>(`select coalesce(max(start_min), 0)::float as w from shop_estimate($1, now())`, [shop]))!.w;
      if (wait > 15) {
        await as(C3);
        expect(await fails(`select book($1, '[["hair"]]'::jsonb)`, [shop])).toMatch(/زحمة/);
      }
      await as(OWNER);
      await db.query(`select shop_max_wait_set($1, null)`, [shop]);
      const ok = await request(C3, '[["hair"]]');
      expect(ok.status).toBe('requested');
    } finally {
      await as(OWNER); await db.query(`select shop_max_wait_set($1, null)`, [shop]);
      await db.query(`update chairs set status = 'free' where shop_id = $1 and status = 'off'`, [shop]);
      await clearQueue();
    }
  });
});

describe('settings: sound tone and the «المزيد» order follow the person (R8.1, R8.8)', () => {
  it('keeps a known tone and a clean order; drops anything else', async () => {
    await as(C2);
    try {
      const ok = (await one<{ p: Record<string, unknown> }>(`select settings_save('{"sound":true,"tone":"chime","more":["shop","report"]}'::jsonb) as p`))!.p;
      expect(ok).toEqual({ sound: true, tone: 'chime', more: ['shop', 'report'] });
      const bad = (await one<{ p: Record<string, unknown> }>(`select settings_save('{"tone":"siren","more":["shop","<b>"]}'::jsonb) as p`))!.p;
      expect(bad).toEqual({});
      const notList = (await one<{ p: Record<string, unknown> }>(`select settings_save('{"more":"shop","tone":"beep"}'::jsonb) as p`))!.p;
      expect(notList).toEqual({ tone: 'beep' });
    } finally {
      await db.query(`delete from user_settings where user_id = $1`, [C2]);
    }
  });
});

describe('policy consent is recorded on the account (terms_consent)', () => {
  const T1 = '00000000-0000-0000-0000-0000000005a1';
  it('accept_terms stores the version and time for the signed-in person only', async () => {
    await db.query('insert into auth.users values ($1)', [T1]);
    await as(null);
    expect(await fails(`select accept_terms('2026-11')`)).toMatch(/تسجل دخول/);
    await as(T1);
    expect(await fails(`select accept_terms('2026-11')`)).toMatch(/كمّل بياناتك/);   // no profile yet
    await one(`select ensure_profile('تامر', '01090005051')`);
    expect(await fails(`select accept_terms('latest')`)).toMatch(/نسخة/);
    await db.query(`select accept_terms('2026-11')`);
    const r = await one<{ v: string; ok: boolean }>(`select terms_version as v, terms_accepted_at is not null as ok from profiles where id = $1`, [T1]);
    expect(r).toEqual({ v: '2026-11', ok: true });
    const other = await one<{ v: string | null }>(`select terms_version as v from profiles where id = $1`, [C1]);
    expect(other!.v).toBeNull();
  });
});

describe('shop logo (R8.5)', () => {
  it('only the owner sets it, only from the photo bucket, and anyone may read it', async () => {
    const url = 'https://x.supabase.co/storage/v1/object/public/shop-photos/a/logo.png';
    try {
      await as(WORKER);
      expect(await fails(`select shop_set_logo($1, $2)`, [shop, url])).toBeTruthy();
      await as(OWNER);
      expect(await fails(`select shop_set_logo($1, 'https://evil.example/x.png')`, [shop])).toMatch(/الصورة/);
      await db.query(`select shop_set_logo($1, $2)`, [shop, url]);
      expect(await one(`select logo_url from shops where id = $1`, [shop])).toEqual({ logo_url: url });
      await db.query(`select shop_set_logo($1, null)`, [shop]);
      expect(await one(`select logo_url from shops where id = $1`, [shop])).toEqual({ logo_url: null });
    } finally {
      await db.query(`update shops set logo_url = null where id = $1`, [shop]);
    }
  });
});

describe('security audit fixes (docs/SECURITY_AUDIT.md)', () => {
  const OUTSIDER = '00000000-0000-0000-0000-00000000ac01';
  const PAYER = '00000000-0000-0000-0000-00000000ac02';

  beforeAll(async () => {
    for (const id of [OUTSIDER, PAYER]) await db.query('insert into auth.users values ($1)', [id]);
    await as(OUTSIDER); await one(`select ensure_profile('غريب', '01099990001')`);
    await as(PAYER); await one(`select ensure_profile('زبون', '01099990002')`);
  });

  it('F-01: a push device must be a browser push service (no server calls to any other host)', async () => {
    await as(OUTSIDER);
    for (const bad of ['https://169.254.169.254/latest/meta-data/', 'https://postgres.railway.internal/x', 'https://fcm.googleapis.com.evil.example/x']) {
      expect(await fails(`select push_subscribe($1, 'k', 'a')`, [bad])).toMatch(/الإشعارات/);
    }
    await db.query(`select push_subscribe('https://fcm.googleapis.com/fcm/send/ac01', 'k', 'a')`);
    expect(await one(`select count(*)::int as n from push_subs where user_id = $1`, [OUTSIDER])).toEqual({ n: 1 });
    // a row written around the function is refused by the table itself
    expect(await fails(`insert into push_subs (endpoint, user_id, p256dh, auth) values ('https://evil.example/', $1, 'k', 'a')`, [OUTSIDER])).toMatch(/push_subs_endpoint_service/);
    await db.query(`delete from push_subs where user_id = $1`, [OUTSIDER]);
  });

  it('F-02: shop payment numbers are hidden from strangers, shown to the team and to a customer with a booking', async () => {
    await as(OWNER);
    await db.query(`insert into shop_pay_settings (shop_id, vodafone) values ($1, '01012345678')
                    on conflict (shop_id) do update set vodafone = '01012345678'`, [shop]);
    await db.exec(`
      do $$ begin if not exists (select 1 from pg_roles where rolname = 'app_user') then create role app_user; end if; end $$;
      grant usage on schema public, auth to app_user;
      grant select on all tables in schema public to app_user;
      grant execute on function auth.uid() to app_user;
    `);
    const seen = async (uid: string) => {
      await as(uid);
      await db.exec('set role app_user');
      try { return (await db.query(`select vodafone from shop_pay_settings where shop_id = $1`, [shop])).rows.length; }
      finally { await db.exec('reset role'); }
    };
    try {
      expect(await seen(OUTSIDER)).toBe(0);
      expect(await seen(OWNER)).toBe(1);
      expect(await seen(WORKER)).toBe(1);
      await clearQueue(); await setUsed(0);
      const r = await request(PAYER, '[["hair"]]');
      expect(await seen(PAYER)).toBe(0);            // a request the shop has not taken yet: still hidden
      await respond(r.request_id, true);
      expect(await seen(PAYER)).toBe(1);            // an accepted booking at this shop: the customer may pay
    } finally {
      await db.exec('reset role');
      await clearQueue();
      await db.query(`update shop_pay_settings set vodafone = null where shop_id = $1`, [shop]);
    }
  });
});

describe('shop roles and the audit log (phase 08: R26.1, R26.4, R26.5)', () => {
  const MGR = '00000000-0000-0000-0000-0000000a0801';
  const CASH = '00000000-0000-0000-0000-0000000a0802';
  const ACCT = '00000000-0000-0000-0000-0000000a0803';
  const BARB = '00000000-0000-0000-0000-0000000a0804';
  const chairs: string[] = [];

  beforeAll(async () => {
    for (const id of [MGR, CASH, ACCT, BARB]) await db.query('insert into auth.users values ($1)', [id]);
    let i = 0;
    for (const [id, role] of [[MGR, 'manager'], [CASH, 'cashier'], [ACCT, 'accountant'], [BARB, 'barber']]) {
      await as(id); await one(`select ensure_profile($1, $2)`, [`دور ${role}`, `0109708000${i}`]);
      await as(OWNER);
      const c = (await one<{ id: string }>(`select shop_team_add($1, $2) as id`, [shop, `حلاق ${role}`]))!.id;
      await db.query(`update chairs set profile_id = $1 where id = $2`, [id, c]);
      await db.query(`select shop_team_set($1, $2, 40)`, [c, role]);
      chairs.push(c); i++;
    }
  });
  afterAll(async () => {
    await as(OWNER);
    for (const c of chairs) await db.query(`update chairs set profile_id = null where id = $1`, [c]);
    // the added chairs stay (no delete path for a chair with history); they are 'off' and unlinked
  });

  it('each role gets its permissions; owner-only rights stay with the owner', async () => {
    const access = async (uid: string) => { await as(uid); return (await one<{ a: { role: string; perms: string[] } }>(`select shop_my_access($1) as a`, [shop]))!.a; };
    expect((await access(OWNER)).role).toBe('owner');
    expect((await access(MGR)).perms).toEqual(expect.arrayContaining(['crm', 'reports', 'audit']));
    expect((await access(MGR)).perms).not.toContain('crm_merge');
    expect((await access(CASH)).perms).toEqual(expect.arrayContaining(['pos', 'shift', 'crm']));
    expect((await access(ACCT)).perms).toEqual(expect.arrayContaining(['reports', 'money', 'audit']));
    expect((await access(BARB)).perms.sort()).toEqual(['pos', 'queue', 'search']);
    await as(C3);
    expect(await fails(`select shop_my_access($1)`, [shop])).toMatch(/مسموح/);
    await as(OWNER);
    expect(await fails(`select shop_team_set($1, 'boss', 40)`, [chairs[0]])).toMatch(/الدور/);
    await as(MGR);
    expect(await fails(`select shop_team_set($1, 'manager', 40)`, [chairs[3]])).toMatch(/صاحب المحل/);
  });

  it('the server checks the role: a barber cannot open the customer book, shifts or the log', async () => {
    await as(BARB);
    const e = await fails(`select shop_customer_save($1, null, 'زبون الدور', null, '')`, [shop]);
    expect(e).toMatch(/دورك/);
    expect(await fails(`select acc_overview($1)`, [shop])).toMatch(/دورك/);
    expect(await fails(`select shop_audit_log($1)`, [shop])).toMatch(/دورك/);
    expect(await fails(`select shop_customer_search($1, '')`, [shop])).toBeNull();   // the till still picks a customer
    await as(CASH);
    expect(await fails(`select shop_customer_search($1, '')`, [shop])).toBeNull();
    expect(await fails(`select shop_audit_log($1)`, [shop])).toMatch(/دورك/);
    await as(ACCT);
    expect(await fails(`select shop_audit_log($1)`, [shop])).toBeNull();
    expect(await fails(`select shop_customer_save($1, null, 'زبون المحاسب', null, '')`, [shop])).toMatch(/دورك/);   // no «crm»
  });

  // L05-10: the desk hides the queue and the till from an accountant; a direct call must be refused too
  it('an accountant cannot run the queue, answer a request or make a receipt; a barber still can', async () => {
    const said = async (sql: string, args: unknown[]) => {   // the error text, with nothing kept
      await db.query('savepoint px'); const e = await fails(sql, args); await db.query('rollback to savepoint px'); return `${sql}: ${e}`;
    };
    await db.query('begin');
    try {
      const chair = (await one<{ id: string }>(`select id from chairs where shop_id = $1 order by position limit 1`, [shop]))!.id;
      const t = (await one<{ id: string; group_id: string }>(
        `insert into tickets (shop_id, customer_id, group_id, status, services, name, source, duration_min, price) values ($1, $2, gen_random_uuid(), 'requested', array['hair'], 'زبون', 'app', 30, 100)
         returning id, group_id`, [shop, C3]))!;
      const q = (await one<{ id: string }>(
        `insert into tickets (shop_id, customer_id, group_id, status, services, name, source, duration_min, price) values ($1, $2, gen_random_uuid(), 'queued', array['hair'], 'زبون', 'app', 30, 100)
         returning id`, [shop, C3]))!;
      const calls: [string, unknown[]][] = [
        [`select shop_add_walk_in($1, array['hair'])`, [shop]],
        [`select shop_desk_book($1, 'زبون', null, array['hair'])`, [shop]],
        [`select shop_unblock_customer($1, null)`, [shop]],
        [`select shop_start_next($1)`, [chair]],
        [`select shop_respond($1, true)`, [t.group_id]],
        [`select shop_propose_time($1, now() + interval '1 day')`, [t.group_id]],
        [`select shop_block_request($1)`, [t.group_id]],
        [`select shop_remove($1)`, [t.id]],
        [`select shop_queue_skip($1)`, [q.id]],
        [`select shop_queue_move($1, null)`, [q.id]],
        [`select shop_queue_reorder($1, null)`, [q.id]],
        [`select shop_call_simple($1)`, [q.id]],
        [`select shop_queue_cancel($1, 'سبب')`, [t.id]],
        [`select shop_close_ticket($1, 'done')`, [t.id]],
        [`select shop_confirm_payment($1, 'cash', 100)`, [t.id]],
        [`select shop_receipt_create($1, '[]'::jsonb, 'street')`, [shop]],
      ];
      await as(ACCT);
      for (const [sql, args] of calls) expect(await said(sql, args)).toMatch(/دورك/);
      await as(BARB);
      for (const [sql, args] of calls) expect(await said(sql, args)).not.toMatch(/دورك|مش مسموح|does not exist/);
    } finally { await db.query('rollback'); }
  });

  it('a barber sees only their own numbers; the owner and the accountant see the shop', async () => {
    const day = (await one<{ d: string }>(`select (now() at time zone 'Africa/Cairo')::date::text as d`))!.d;
    await as(OWNER);
    await db.query(`select shop_receipt_create($1, '[{"name":"قص الدور","price":77}]'::jsonb, 'street', '', null, 0, 'cash', 'حلاق barber')`, [shop]);
    const rep = async (uid: string) => { await as(uid); return (await one<{ r: { income: number; expenses: number | null } }>(`select shop_report($1, $2::date, $2::date) as r`, [shop, day]))!.r; };
    const all = await rep(OWNER);
    const mine = await rep(BARB);
    expect(mine.income).toBe(77);
    expect(all.income).toBeGreaterThanOrEqual(77);
    expect(mine.expenses).toBeNull();
    expect((await rep(ACCT)).expenses).not.toBeNull();   // «money»
    expect((await rep(ACCT)).income).toBe(all.income);
    await as(BARB);
    expect((await one<{ r: { total: number } }>(`select shop_sales_report($1, $2::date, $2::date) as r`, [shop, day]))!.r.total).toBe(77);
  });

  it('a custom role: the owner names it and picks its permissions; the server checks them (R26.1 custom)', async () => {
    const OTHER = '00000000-0000-0000-0000-0000000a2601';
    const access = async (uid: string) => { await as(uid); return (await one<{ a: { role: string; role_name: string | null; perms: string[] } }>(`select shop_my_access($1) as a`, [shop]))!.a; };
    await as(OWNER);
    // owner-only rights and unknown names are refused
    expect(await fails(`select shop_custom_role_save($1, null, 'مساعد', array['team'])`, [shop])).toMatch(/صلاحية/);
    expect(await fails(`select shop_custom_role_save($1, null, 'مساعد', array['boss'])`, [shop])).toMatch(/صلاحية/);
    expect(await fails(`select shop_custom_role_save($1, null, 'مساعد', array[]::text[])`, [shop])).toMatch(/صلاحية/);
    expect(await fails(`select shop_custom_role_save($1, null, 'م', array['crm'])`, [shop])).toMatch(/اسم/);
    const role = (await one<{ id: string }>(`select shop_custom_role_save($1, null, 'مساعد زباين', array['crm', 'search', 'crm']) as id`, [shop]))!.id;
    expect(await fails(`select shop_custom_role_save($1, null, 'مساعد زباين', array['crm'])`, [shop])).toMatch(/نفس الاسم/);
    // a team member can't make or change roles
    await as(MGR);
    expect(await fails(`select shop_custom_role_save($1, null, 'دور تاني', array['crm'])`, [shop])).toMatch(/صاحب المحل|مسموح/);
    await as(OWNER);
    expect(await fails(`select shop_team_set($1, 'custom', 40)`, [chairs[3]])).toMatch(/الدور/);   // no role id
    await db.query(`select shop_team_set($1, 'custom', 40, $2)`, [chairs[3], role]);
    const team = (await one<{ t: { members: { chair_id: string; role: string; custom_role_id: string | null }[]; custom_roles: { id: string; perms: string[]; members: number }[] } }>(`select shop_team($1) as t`, [shop]))!.t;
    expect(team.members.find((m) => m.chair_id === chairs[3])).toMatchObject({ role: 'custom', custom_role_id: role });
    expect(team.custom_roles.find((r) => r.id === role)).toMatchObject({ perms: ['crm', 'search'], members: 1 });

    let a = await access(BARB);
    expect(a.role).toBe(`custom:${role}`);
    expect(a.role_name).toBe('مساعد زباين');
    expect(a.perms.sort()).toEqual(['crm', 'search']);
    // the server follows the custom list: the customer book opens, the queue and the log don't
    expect(await fails(`select shop_customer_search($1, '')`, [shop])).toBeNull();
    expect(await fails(`select shop_audit_log($1)`, [shop])).toMatch(/دورك/);
    expect(await fails(`select shop_customer_save($1, null, 'زبون الدور المخصص', null, '')`, [shop])).toBeNull();

    // changing the role's list changes the member's rights at once; the change is in the shop log
    await as(OWNER);
    await db.query(`select shop_custom_role_save($1, $2, 'مساعد زباين', array['audit'])`, [shop, role]);
    a = await access(BARB);
    expect(a.perms).toEqual(['audit']);
    expect(await fails(`select shop_audit_log($1)`, [shop])).toBeNull();
    await as(OWNER);
    const log = (await one<{ l: { action: string }[] }>(`select shop_audit_log($1) as l`, [shop]))!.l;
    expect(log.map((x) => x.action)).toEqual(expect.arrayContaining(['shop_custom_roles.insert', 'shop_custom_roles.update']));

    // a role of another shop can't be given; a role in use can't be deleted
    await db.query('insert into auth.users (id) values ($1)', [OTHER]);
    await as(OTHER);
    const shopO = (await one<{ id: string }>(`select register_owner('عادل', '01097260001', 'صالون عادل', 'الدقي', 30.04, 31.22, '', array['عادل'], '{"hair":80}'::jsonb) as id`))!.id;
    const foreign = (await one<{ id: string }>(`select shop_custom_role_save($1, null, 'دور بره', array['crm']) as id`, [shopO]))!.id;
    await as(OWNER);
    expect(await fails(`select shop_team_set($1, 'custom', 40, $2)`, [chairs[3], foreign])).toMatch(/الدور/);
    expect(await fails(`select shop_custom_role_delete($1)`, [foreign])).toMatch(/صاحب المحل|مسموح/);
    expect(await fails(`select shop_custom_role_delete($1)`, [role])).toMatch(/غيّر دوره/);
    // back to barber: the custom role id is cleared, then the role can go
    await db.query(`select shop_team_set($1, 'barber', 40)`, [chairs[3]]);
    expect(await one(`select role, custom_role_id from chairs where id = $1`, [chairs[3]])).toEqual({ role: 'barber', custom_role_id: null });
    await db.query(`select shop_custom_role_delete($1)`, [role]);
    expect((await access(BARB)).perms.sort()).toEqual(['pos', 'queue', 'search']);
  });

  it('logs team, customer and shop changes with who and before / after; nobody edits or deletes the log', async () => {
    await as(OWNER);
    await db.query(`select shop_team_set($1, 'cashier', 35)`, [chairs[0]]);
    await db.query(`select shop_team_set($1, 'manager', 40)`, [chairs[0]]);
    const row = (await one<{ a: { actor_role: string; action: string; before: { role: string }; after: { role: string; linked: boolean } }[] }>(
      `select shop_audit_log($1, null, 5) as a`, [shop]))!.a.find((x) => x.action === 'chairs.update' && x.after.role === 'cashier')!;
    expect(row.actor_role).toBe('owner');
    expect(row.before.role).toBe('manager');
    expect(row.after.linked).toBe(true);
    expect(JSON.stringify(row)).not.toMatch(/profile_id|invite_code/);
    // the same values again: nothing new is logged
    const n = async () => (await one<{ n: number }>(`select count(*)::int as n from audit_log where shop_id = $1`, [shop]))!.n;
    const before = await n();
    await db.query(`select shop_team_set($1, 'manager', 40)`, [chairs[0]]);
    expect(await n()).toBe(before);
    await as(MGR);
    expect((await one<{ a: unknown[] }>(`select shop_audit_log($1) as a`, [shop]))!.a.length).toBeGreaterThan(0);
    expect(await fails(`update audit_log set reason = 'x' where shop_id = $1`, [shop])).toMatch(/مبيتعدلش/);
    expect(await fails(`delete from audit_log where shop_id = $1`, [shop])).toMatch(/مبيتمسحش/);
    expect(await one(`select count(*)::int as n from information_schema.role_table_grants where table_name = 'audit_log' and grantee in ('anon','authenticated','PUBLIC')`)).toEqual({ n: 0 });
    expect(await one(`select count(*)::int as n from information_schema.role_routine_grants where routine_name in ('audit_write','shop_role','require_shop_perm') and grantee in ('anon','authenticated','PUBLIC')`)).toEqual({ n: 0 });
  });
});

describe('phase 08 part 2: CRM tags and merge, shift re-open, day report, search, favourites', () => {
  const BARB2 = '00000000-0000-0000-0000-0000000a0812';
  let barbChair = '';
  beforeAll(async () => {
    for (const id of [BARB2]) await db.query('insert into auth.users values ($1)', [id]);
    await as(BARB2); await one(`select ensure_profile('حلاق الجزء التاني', '01097081200')`);
    await as(OWNER);
    barbChair = (await one<{ id: string }>(`select shop_team_add($1, 'حلاق الجزء التاني') as id`, [shop]))!.id;
    await db.query(`update chairs set profile_id = $1 where id = $2`, [BARB2, barbChair]);
  });
  afterAll(async () => { await db.query(`update chairs set profile_id = null where id = $1`, [barbChair]); });

  it('tags: vip and the shop\'s own words are stored; new / regular come from the visits; search filters by tag', async () => {
    await as(OWNER);
    const c = (await one<{ c: { id: string } }>(`select shop_customer_save($1, null, 'زبون التاجات', '01097081101', '') as c`, [shop]))!.c.id;
    const r = (await one<{ r: { tags: string[] } }>(`select shop_customer_tags_set($1, array[' VIP ', 'بيحب الهدوء', 'vip', 'new']) as r`, [c]))!.r;
    expect(r.tags).toEqual(['vip', 'بيحب الهدوء']);
    expect(await fails(`select shop_customer_tags_set($1, array['x'])`, [c])).toMatch(/2/);
    const g = (await one<{ g: { auto_tag: string; tags: string[]; reviews: unknown[]; bookings: { done: number } } }>(`select shop_customer_get($1) as g`, [c]))!.g;
    expect(g.auto_tag).toBe('new');
    expect(g.bookings.done).toBe(0);
    const vip = (await one<{ l: { id: string }[] }>(`select shop_customer_search($1, '', 'vip') as l`, [shop]))!.l;
    expect(vip.map((x) => x.id)).toContain(c);
    const reg = (await one<{ l: { id: string }[] }>(`select shop_customer_search($1, '', 'regular') as l`, [shop]))!.l;
    expect(reg.map((x) => x.id)).not.toContain(c);
    await as(BARB2);
    expect(await fails(`select shop_customer_tags_set($1, array['vip'])`, [c])).toMatch(/دورك/);
  });

  it('merge: preview first, only the owner, needs the confirmation; invoices move and the log keeps both cards', async () => {
    await as(OWNER);
    const a = (await one<{ c: { id: string } }>(`select shop_customer_save($1, null, 'محمود دمج', null, 'بيحب الدقن') as c`, [shop]))!.c.id;
    const b = (await one<{ c: { id: string } }>(`select shop_customer_save($1, null, 'محمود  دمج', '01097081102', 'حساس من الصبغة') as c`, [shop]))!.c.id;
    await db.query(`select shop_customer_tags_set($1, array['vip'])`, [b]);
    await db.query(`select shop_receipt_create($1, '[{"name":"قص","price":50}]'::jsonb, 'regular', 'محمود', '01097081102')`, [shop]);
    await db.query(`update receipts set customer_id = $1 where shop_id = $2 and customer_phone = '01097081102'`, [b, shop]);
    const dup = (await one<{ d: { cards: { id: string }[] }[] }>(`select shop_customer_duplicates($1) as d`, [shop]))!.d;
    expect(dup.some((g) => g.cards.some((x) => x.id === a) && g.cards.some((x) => x.id === b))).toBe(true);
    const pv = (await one<{ p: { result: { name: string; phone: string; notes: string; tags: string[] }; invoices_moving: number } }>(
      `select shop_customer_merge_preview($1, $2) as p`, [a, b]))!.p;
    expect(pv.result).toEqual({ name: 'محمود دمج', phone: '01097081102', notes: 'بيحب الدقن\nحساس من الصبغة', tags: ['vip'] });
    expect(pv.invoices_moving).toBe(1);
    expect(await fails(`select shop_customer_merge($1, $2)`, [a, b])).toMatch(/أكده/);
    expect(await fails(`select shop_customer_merge($1, $1, true)`, [a])).toMatch(/مختلفين/);
    await db.query(`update chairs set role = 'manager' where profile_id = $1`, [BARB2]);
    await as(BARB2);
    expect(await fails(`select shop_customer_merge_preview($1, $2)`, [a, b])).toMatch(/دورك/);   // managers don't merge
    await db.query(`update chairs set role = 'barber' where profile_id = $1`, [BARB2]);
    await as(OWNER);
    const m = (await one<{ m: { id: string; phone: string; visits: number } }>(`select shop_customer_merge($1, $2, true) as m`, [a, b]))!.m;
    expect(m).toMatchObject({ id: a, phone: '01097081102', visits: 1 });
    expect(await one(`select count(*)::int as n from shop_customers where id = $1`, [b])).toEqual({ n: 0 });
    const log = await one<{ before: { drop: { id: string } }; reason: string }>(`select before, reason from audit_log where action = 'customer.merge' and entity_id = $1`, [a]);
    expect(log!.before.drop.id).toBe(b);
  });

  it('shift re-open: owner only, with a reason, latest shift only; the old difference is voided and closing again counts again', async () => {
    await as(OWNER);
    await db.query(`update chairs set role = 'cashier' where profile_id = $1`, [BARB2]);
    if ((await one<{ o: { shift: unknown } }>(`select acc_overview($1) as o`, [shop]))!.o.shift) await db.query(`select acc_shift_close($1, 0, 'قفل قبل الاختبار')`, [shop]).catch(() => {});
    await as(BARB2);
    const open = (await one<{ s: { id: string; opening_cash: number } }>(`select acc_shift_open($1, 100) as s`, [shop]))!.s;
    const z = (await one<{ z: { expected_cash: number } }>(`select acc_shift_close($1, 0, 'الدرج ناقص للتجربة') as z`, [shop]))!.z;
    const adj = await one<{ n: number }>(`select count(*)::int as n from acc_ledger where ref_id = $1 and kind = 'adjust' and voided_at is null`, [open.id]);
    expect(adj!.n).toBe(Number(z.expected_cash) === 0 ? 0 : 1);
    expect(await fails(`select acc_shift_reopen($1, 'غلط في العد')`, [open.id])).toMatch(/دورك/);
    await as(OWNER);
    expect(await fails(`select acc_shift_reopen($1, ' ')`, [open.id])).toMatch(/سبب/);
    const re = (await one<{ r: { closed_at: string | null; reopen_count: number; reopen_reason: string } }>(`select acc_shift_reopen($1, 'غلط في العد') as r`, [open.id]))!.r;
    expect(re).toMatchObject({ closed_at: null, reopen_count: 1, reopen_reason: 'غلط في العد' });
    expect(await one(`select count(*)::int as n from acc_ledger where ref_id = $1 and kind = 'adjust' and voided_at is null`, [open.id])).toEqual({ n: 0 });
    expect(await fails(`select acc_shift_reopen($1, 'تاني')`, [open.id])).toMatch(/لسه مفتوحة/);
    const z2 = (await one<{ z: { closed_at: string } }>(`select acc_shift_close($1, 100, 'عدّينا تاني') as z`, [shop]))!.z;
    expect(z2.closed_at).toBeTruthy();
    expect((await one<{ n: number }>(`select count(*)::int as n from audit_log where entity = 'acc_shifts' and entity_id = $1`, [open.id]))!.n).toBeGreaterThanOrEqual(3);
    await db.query(`update chairs set role = 'barber' where profile_id = $1`, [BARB2]);
  });

  it('day report: sales, shifts, bookings and open items; expenses only with «money»; a barber may not read it', async () => {
    await as(OWNER);
    const r = (await one<{ r: { sales: number; shifts: unknown[]; expenses: number | null; open_items: { live: number } } }>(`select acc_day_report($1) as r`, [shop]))!.r;
    expect(r.shifts.length).toBeGreaterThan(0);
    expect(r.expenses).not.toBeNull();
    expect(typeof r.open_items.live).toBe('number');
    await db.query(`update chairs set role = 'cashier' where profile_id = $1`, [BARB2]);
    await as(BARB2);
    expect((await one<{ r: { expenses: number | null } }>(`select acc_day_report($1) as r`, [shop]))!.r.expenses).toBeNull();
    await as(OWNER); await db.query(`update chairs set role = 'barber' where profile_id = $1`, [BARB2]);
    await as(BARB2);
    expect(await fails(`select acc_day_report($1)`, [shop])).toMatch(/دورك/);
    await as(OWNER);
    expect(await fails(`select acc_day_report($1, (now() + interval '3 days')::date)`, [shop])).toMatch(/السنة/);
  });

  it('search: parts by role; wildcards are plain letters; favourites are my own', async () => {
    await as(OWNER);
    const s = (await one<{ s: { customers: { name: string }[]; services: unknown[]; invoices: unknown[] } }>(`select shop_search($1, 'محمود') as s`, [shop]))!.s;
    expect(s.customers.some((c) => c.name === 'محمود دمج')).toBe(true);
    expect((await one<{ s: { services: { key: string }[] } }>(`select shop_search($1, 'دقن') as s`, [shop]))!.s.services.length).toBeGreaterThan(0);
    expect((await one<{ s: { customers: unknown[] } }>(`select shop_search($1, '%%') as s`, [shop]))!.s.customers).toEqual([]);
    await as(BARB2);
    expect((await one<{ s: { invoices: unknown[] } }>(`select shop_search($1, 'محمود') as s`, [shop]))!.s.invoices).toBeDefined();
    await as(C3);
    expect(await fails(`select shop_search($1, 'محمود')`, [shop])).toMatch(/مسموح/);
    await as(BARB2);
    expect(await one(`select desk_favorites_set($1, array['pos', 'customers', 'pos']) as f`, [shop])).toEqual({ f: ['pos', 'customers'] });
    expect(await fails(`select desk_favorites_set($1, array['DROP TABLE'])`, [shop])).toMatch(/اختصار/);
    await as(OWNER);
    expect(await one(`select desk_favorites_get($1) as f`, [shop])).toEqual({ f: [] });
    await as(BARB2);
    expect(await one(`select desk_favorites_get($1) as f`, [shop])).toEqual({ f: ['pos', 'customers'] });
  });
});

describe('admin holds or refuses a shop with a reason; the owner re-submits (shop_review_reason)', () => {
  const O = '00000000-0000-0000-0000-0000000005b1';
  let s = '';
  const note = async (uid: string, title: string) =>
    (await one<{ n: number }>(`select count(*)::int as n from notifications where user_id = $1 and title = $2`, [uid, title]))!.n;
  it('hold → owner sees the reason → re-submit → admin activates', async () => {
    await db.query('insert into auth.users values ($1)', [O]);
    await as(O);
    await one(`select ensure_profile('صاحب', '01090005052')`);
    s = (await one<{ id: string }>(`select register_owner('رامي', '01190005053', 'صالون رامي', 'شبرا', 30.07, 31.24) as id`))!.id;
    expect(await one(`select is_verified as v from shops where id = $1`, [s])).toEqual({ v: true });   // auto-approved

    expect(await fails(`select admin_review_shop($1, 'hold', 'الاسم غلط')`, [s])).toMatch(/مسموح/);   // owner can't
    await as(ADMIN);
    expect(await fails(`select admin_review_shop($1, 'hold', 'لأ')`, [s])).toMatch(/السبب/);
    expect(await fails(`select admin_review_shop($1, 'delete', 'سبب كافي هنا')`, [s])).toMatch(/اختار/);
    await db.query(`select admin_review_shop($1, 'hold', 'الصور مش للمحل ده')`, [s]);
    expect(await one(`select is_verified as v, approval_status as st from shops where id = $1`, [s])).toEqual({ v: false, st: 'held' });
    expect(await note(O, 'المحل اتوقف مؤقتًا')).toBe(1);

    await as(O);
    const info = (await one<{ i: Record<string, unknown> }>(`select shop_approval_info($1) as i`, [s]))!.i;
    expect(info).toMatchObject({ issue: 'held', status: 'held', reason: 'الصور مش للمحل ده' });
    await db.query(`update shops set name = 'صالون رامي الجديد' where id = $1`, [s]);   // a fix doesn't unhide it
    expect(await one(`select is_verified as v from shops where id = $1`, [s])).toEqual({ v: false });
    await db.query(`select shop_resubmit($1, 'غيرت الصور')`, [s]);
    expect(await fails(`select shop_resubmit($1, null)`, [s])).toMatch(/مش مستني/);   // once per review
    expect(await note(ADMIN, 'محل رجع للمراجعة')).toBe(1);

    await as(C1);
    expect(await fails(`select shop_resubmit($1, null)`, [s])).not.toBeNull();   // not the owner
    await as(ADMIN);
    const list = (await one<{ l: { id: string; approval_status: string; approval_note: string }[] }>(`select admin_pending_shops() as l`))!.l;
    expect(list[0]).toMatchObject({ id: s, approval_status: 'resubmitted', approval_note: 'غيرت الصور' });
    await db.query(`select admin_set_verified($1, true)`, [s]);
    expect(await one(`select is_verified as v, approval_status as st, approval_reason as r from shops where id = $1`, [s]))
      .toEqual({ v: true, st: null, r: null });
  });

  it('refuse works the same way, with its own message', async () => {
    await as(ADMIN);
    await db.query(`select admin_review_shop($1, 'refuse', 'المكان مش محل حلاقة')`, [s]);
    expect(await one(`select approval_status as st from shops where id = $1`, [s])).toEqual({ st: 'refused' });
    expect(await note(O, 'المحل اترفض')).toBe(1);
    await as(O);
    await db.query(`select shop_resubmit($1, '')`, [s]);
    expect(await one(`select approval_status as st, approval_note as n from shops where id = $1`, [s])).toEqual({ st: 'resubmitted', n: null });
  });
});

describe('holidays and special days on top of the weekly hours (shop_special_days)', () => {
  const O = '00000000-0000-0000-0000-0000000005c1';
  let s = '';
  // a Cairo-local moment N days from today, as timestamptz
  const at = (days: number, hm: string) => `((((now() at time zone 'Africa/Cairo')::date + ${days}) + time '${hm}') at time zone 'Africa/Cairo')`;
  const open = async (days: number, hm: string) => (await one<{ o: boolean }>(`select shop_open_at($1, ${at(days, hm)}) as o`, [s]))!.o;
  it('a holiday closes the day, other hours replace it, and yesterday\'s late hours stop at a holiday', async () => {
    await db.query('insert into auth.users values ($1)', [O]);
    await as(O);
    await one(`select ensure_profile('صاحب', '01090005054')`);
    s = (await one<{ id: string }>(`select register_owner('وليد', '01190005055', 'صالون وليد', 'الهرم', 29.99, 31.15, '', array['وليد'], '{"hair":80}'::jsonb) as id`))!.id;
    // every day 20:00 → 02:00 (past midnight)
    await db.query(`select shop_hours_set($1, (select jsonb_agg(jsonb_build_object('dow', d, 'opens', '20:00', 'closes', '02:00', 'closed', false)) from generate_series(0, 6) d))`, [s]);
    expect(await open(3, '21:00')).toBe(true);
    expect(await open(4, '01:00')).toBe(true);

    await as(C1);
    expect(await fails(`select shop_special_days_set($1, current_date + 3, current_date + 3, true)`, [s])).not.toBeNull();   // not the owner
    await as(O);
    expect(await fails(`select shop_special_days_set($1, current_date - 1, current_date, true)`, [s])).toMatch(/النهارده/);
    expect(await fails(`select shop_special_days_set($1, current_date + 1, current_date + 70, true)`, [s])).toMatch(/٦٠/);
    expect(await fails(`select shop_special_days_set($1, current_date + 3, current_date + 3, false, '18:00', '14:00')`, [s])).toMatch(/القفل/);

    await db.query(`select shop_special_days_set($1, ((now() at time zone 'Africa/Cairo')::date + 3), ((now() at time zone 'Africa/Cairo')::date + 3), true, null, null, 'العيد')`, [s]);
    expect(await open(3, '21:00')).toBe(false);
    expect(await open(4, '01:00')).toBe(false);   // no spill from a holiday
    await db.query(`select shop_special_days_set($1, ((now() at time zone 'Africa/Cairo')::date + 3), ((now() at time zone 'Africa/Cairo')::date + 3), false, '14:00', '18:00', 'نص يوم')`, [s]);
    expect(await open(3, '13:00')).toBe(false);
    expect(await open(3, '15:00')).toBe(true);
    expect(await open(3, '21:00')).toBe(false);
    const list = (await one<{ l: { label: string; closed: boolean; opens: string }[] }>(`select shop_special_days_get($1) as l`, [s]))!.l;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ label: 'نص يوم', closed: false, opens: '14:00' });

    // an appointment on a holiday is refused by the hours guard
    await db.query(`select shop_special_days_set($1, ((now() at time zone 'Africa/Cairo')::date + 3), ((now() at time zone 'Africa/Cairo')::date + 3), true)`, [s]);
    await as(C2);
    expect(await fails(`select book($1, '[["hair"]]'::jsonb, null, 'walk', 10, null, ${at(3, '21:00')})`, [s])).toMatch(/مقفول/);

    await as(O);
    await db.query(`select shop_special_days_clear($1, ((now() at time zone 'Africa/Cairo')::date + 3), null)`, [s]);
    expect(await open(3, '21:00')).toBe(true);
  });

  it('a «now» request on a holiday today is refused', async () => {
    await as(O);
    await db.query(`select shop_special_days_set($1, (now() at time zone 'Africa/Cairo')::date, (now() at time zone 'Africa/Cairo')::date, true)`, [s]);
    await as(C3);
    expect(await fails(`select book($1, '[["hair"]]'::jsonb)`, [s])).toMatch(/أجازة/);
    await as(O);
    await db.query(`select shop_special_days_clear($1, (now() at time zone 'Africa/Cairo')::date, null)`, [s]);
  });
});

describe('the barber home: numbers, cards, visibility, subscription end (barber_home_numbers)', () => {
  const H_OWNER = '00000000-0000-0000-0000-000000000731';
  const H_WORKER = '00000000-0000-0000-0000-000000000732';
  const today = `(now() at time zone 'Africa/Cairo')::date`;
  let hs = '';
  type Nums = { sales: number; services: number; products: number; drinks: number; cash: number; customers: number; invoices: number; expenses: number | null; profit: number | null };
  const nums = async () => (await one<{ r: { cur: Nums; prev: Nums; prev_from: string; prev_to: string; owner: boolean } }>(
    `select shop_home_numbers($1, ${today}, ${today}) as r`, [hs]))!.r;
  const status = async () => (await one<{ r: { visible: boolean; hidden_reasons: string[]; sub: { state: string; days_left: number | null } | null; hide: string[]; order: string[]; module_hide: string[]; module_order: string[] } }>(
    `select shop_home_status($1) as r`, [hs]))!.r;

  beforeAll(async () => {
    for (const id of [H_OWNER, H_WORKER]) await db.query('insert into auth.users values ($1)', [id]);
    await as(H_OWNER);
    hs = (await one<{ id: string }>(
      `select register_owner('هادي', '01077777731', 'صالون الرئيسية', 'الدقي', 30.03, 31.21, '10 ص – 12', array['هادي','وليد'], '{"hair":80,"beard":40}'::jsonb) as id`,
    ))!.id;
    await db.query(`select shop_choose_tier($1, 'pro')`, [hs]);
    await as(ADMIN); await db.query(`select admin_set_verified($1, true)`, [hs]);
    await as(H_WORKER); await one(`select ensure_profile('وليد', '01077777732')`);
    await db.query(`update chairs set profile_id = $1 where shop_id = $2 and position = (select max(position) from chairs where shop_id = $2)`, [H_WORKER, hs]);
  });

  it('compares with the period before: the same days of the last month, the whole last month, or the days right before', async () => {
    const prev = async (f: string, t: string) => one<{ f: string; t: string }>(
      `select prev_from::text as f, prev_to::text as t from home_prev_period($1::date, $2::date)`, [f, t]);
    expect(await prev('2026-12-01', '2026-12-15')).toEqual({ f: '2026-11-01', t: '2026-11-15' });
    expect(await prev('2026-11-01', '2026-11-30')).toEqual({ f: '2026-10-01', t: '2026-10-31' });
    expect(await prev('2026-03-01', '2026-03-31')).toEqual({ f: '2026-02-01', t: '2026-02-28' });
    expect(await prev('2027-01-01', '2027-03-10')).toEqual({ f: '2026-01-01', t: '2026-03-10' });
    expect(await prev('2026-12-10', '2026-12-16')).toEqual({ f: '2026-12-03', t: '2026-12-09' });
    expect(await prev('2026-12-01', '2026-12-01')).toEqual({ f: '2026-11-30', t: '2026-11-30' });
  });

  it('counts sales by kind, cash, customers; expenses and profit for the owner only; and yesterday next to today', async () => {
    await as(H_OWNER);
    await db.query(`select pos_sell($1, 'home-sale-0001', '[{"kind":"service","key":"hair"}]'::jsonb, 0, 'cash')`, [hs]);
    await db.query(`select pos_sell($1, 'home-sale-0002', '[{"kind":"service","key":"beard"}]'::jsonb, 0, 'wallet')`, [hs]);
    await db.query(`select pos_sell($1, 'home-sale-0003', '[{"kind":"service","key":"hair"}]'::jsonb, 0, 'cash')`, [hs]);
    await db.query(`update receipts set created_at = created_at - interval '1 day' where shop_id = $1 and idem_key = 'home-sale-0003'`, [hs]);
    await one(`select acc_overview($1)`, [hs]);   // makes the default accounts and categories
    const cat = (await one<{ k: string }>(`select key as k from acc_categories where shop_id = $1 and active order by key limit 1`, [hs]))!.k;
    await db.query(`select acc_expense_add($1, $2, 30)`, [hs, cat]);
    const r = await nums();
    expect(r.owner).toBe(true);
    expect(r.cur).toMatchObject({ sales: 120, services: 120, products: 0, drinks: 0, cash: 80, customers: 2, invoices: 2, expenses: 30, profit: 90 });
    expect(r.prev).toMatchObject({ sales: 80, cash: 80, customers: 1, expenses: 0, profit: 80 });
    await as(H_WORKER);
    const w = await nums();
    expect(w.owner).toBe(false);
    expect(w.cur).toMatchObject({ sales: 120, expenses: null, profit: null });
    await as(C3);
    expect(await fails(`select shop_home_numbers($1, current_date, current_date)`, [hs])).toMatch(/مسموح/);
    await as(H_OWNER);
    expect(await fails(`select shop_home_numbers($1, current_date, current_date - 1)`, [hs])).toMatch(/المدة/);
    expect(await fails(`select shop_home_numbers($1, current_date - 400, current_date)`, [hs])).toMatch(/المدة/);
  });

  it('each person hides their own cards; only known cards', async () => {
    await as(H_WORKER);
    expect(await one(`select shop_home_cards_set($1, array['profit','cash','cash']) as h`, [hs])).toEqual({ h: ['profit', 'cash'] });
    expect((await status()).hide).toEqual(['profit', 'cash']);
    expect(await fails(`select shop_home_cards_set($1, array['moon'])`, [hs])).toMatch(/الكارت/);
    await as(H_OWNER);
    expect((await status()).hide).toEqual([]);
    await as(C3);
    expect(await fails(`select shop_home_cards_set($1, array['cash'])`, [hs])).toMatch(/مسموح/);
  });

  it('keeps each person\'s home module preferences separate from card preferences and access', async () => {
    await as(H_OWNER);
    await db.query(`select shop_home_cards_set($1, array['profit']::text[])`, [hs]);
    await db.query(`select shop_home_cards_order_set($1, array['profit','sales']::text[])`, [hs]);
    expect(await one(`select shop_home_modules_set($1, array['attention']::text[], array['favorites','summary','sections']::text[]) as p`, [hs]))
      .toEqual({ p: { hide: ['attention'], order: ['favorites','summary','sections'] } });
    expect(await status()).toMatchObject({
      hide: ['profit'], order: ['profit','sales'], module_hide: ['attention'], module_order: ['favorites','summary','sections'],
    });
    expect(await fails(`select shop_home_modules_set($1, array['sections']::text[], '{}'::text[])`, [hs])).toMatch(/القسم/);
    expect(await fails(`select shop_home_modules_set($1, array['moon']::text[], '{}'::text[])`, [hs])).toMatch(/القسم/);

    await as(H_WORKER);
    const workerCardsBefore = await status();
    await db.query(`select shop_home_modules_set($1, array['numbers']::text[], array['quick','summary']::text[])`, [hs]);
    expect(await status()).toMatchObject({
      hide: workerCardsBefore.hide, order: workerCardsBefore.order,
      module_hide: ['numbers'], module_order: ['quick','summary'],
    });
    await as(H_OWNER);
    expect(await status()).toMatchObject({ hide: ['profit'], order: ['profit','sales'], module_hide: ['attention'] });
    await as(C3);
    expect(await fails(`select shop_home_modules_set($1, '{}'::text[], '{}'::text[])`, [hs])).toBeTruthy();
  });

  it('says why the shop is hidden, apart from the subscription, and the days left for the owner only', async () => {
    await as(H_OWNER);
    let s = await status();
    expect(s).toMatchObject({ visible: true, hidden_reasons: [] });
    expect(s.sub!.state).toBe('trial');
    await db.query(`update subscriptions set trial_ends_at = now() + interval '2 days 20 hours' where shop_id = $1`, [hs]);
    expect((await status()).sub!.days_left).toBe(3);
    await db.query(`update subscriptions set trial_ends_at = now() - interval '1 hour' where shop_id = $1`, [hs]);
    s = await status();
    expect(s).toMatchObject({ visible: false, hidden_reasons: ['subscription'] });
    expect(s.sub).toMatchObject({ state: 'ended', days_left: null });
    await as(ADMIN); await db.query(`select admin_set_verified($1, false)`, [hs]);
    await as(H_OWNER);
    expect((await status()).hidden_reasons).toEqual(['held', 'subscription']);
    await as(H_WORKER);
    expect((await status()).sub).toBeNull();
    await as(ADMIN); await db.query(`select admin_set_verified($1, true)`, [hs]);
    expect((await status()).hidden_reasons).toEqual(['subscription']);   // activating again starts no new free period
    await db.query(`update subscriptions set trial_ends_at = now() + interval '7 days' where shop_id = $1`, [hs]);
    expect(await status()).toMatchObject({ visible: true, hidden_reasons: [] });
    await as(C3);
    expect(await fails(`select shop_home_status($1)`, [hs])).toMatch(/مسموح/);
  });

  it('only signed-in users can call the home functions; the helpers stay internal', async () => {
    const can = async (role: string, fn: string) => (await one<{ ok: boolean }>(`select has_function_privilege($1, $2, 'execute') as ok`, [role, fn]))!.ok;
    expect(await can('authenticated', 'shop_home_numbers(uuid, date, date)')).toBe(true);
    expect(await can('authenticated', 'shop_home_modules_set(uuid, text[], text[])')).toBe(true);
    expect(await can('anon', 'shop_home_modules_set(uuid, text[], text[])')).toBe(false);
    expect(await can('authenticated', 'home_module_keys()')).toBe(false);
    expect(await can('authenticated', 'home_module_hide_keys()')).toBe(false);
    expect(await can('anon', 'shop_home_status(uuid)')).toBe(false);
    expect(await can('authenticated', 'home_period_numbers(uuid, date, date, boolean)')).toBe(false);
    expect(await can('authenticated', 'home_prev_period(date, date)')).toBe(false);
  });
});

describe('devices and sessions; export my data (R8.10, R8.11)', () => {
  const S1 = '5e550000-0000-0000-0000-000000000001', S2 = '5e550000-0000-0000-0000-000000000002', S3 = '5e550000-0000-0000-0000-000000000003';
  const claims = (sid: string) => db.query(`select set_config('request.jwt.claims', $1, false)`, [sid ? JSON.stringify({ session_id: sid }) : '']);

  it('lists only my devices, marks this one, and signs out another one', async () => {
    // the parts of Supabase's auth.sessions these functions read
    await db.exec(`create table if not exists auth.sessions (id uuid primary key, user_id uuid, created_at timestamptz default now(),
      updated_at timestamptz default now(), refreshed_at timestamp, user_agent text, ip inet)`);
    await db.query(`insert into auth.sessions (id, user_id, user_agent, ip, updated_at) values
      ($1, $4, 'Mozilla/5.0 (Linux; Android 14)', '41.1.1.1', now()), ($2, $4, 'Mozilla/5.0 (iPhone)', '41.2.2.2', now() - interval '2 days'),
      ($3, $5, 'Other person', '41.3.3.3', now())`, [S1, S2, S3, C3, C1]);
    try {
      await as(C3); await claims(S1);
      const list = (await one<{ s: { id: string; current: boolean; ip: string }[] }>(`select my_sessions() as s`))!.s;
      expect(list.map((x) => [x.id, x.current])).toEqual([[S1, true], [S2, false]]);
      expect(list[0].ip).toBe('41.1.1.1');
      expect(await fails(`select sign_out_session($1)`, [S1])).toMatch(/خروج/);
      expect(await fails(`select sign_out_session($1)`, [S3])).toMatch(/مش موجود/);   // someone else's device
      await db.query(`select sign_out_session($1)`, [S2]);
      expect(await one(`select count(*)::int as n from auth.sessions where user_id = $1`, [C3])).toEqual({ n: 1 });
      expect(await one(`select count(*)::int as n from auth.sessions where id = $1`, [S3])).toEqual({ n: 1 });
      // decision 73: the signed-out device's token is refused at once, not when it expires
      await claims(S2);
      expect(await fails(`select my_sessions()`)).toMatch(/اتعمله خروج/);
      expect(await one(`select session_alive() as a`)).toEqual({ a: false });
      await as(OWNER); await claims(S2);
      expect(await fails(`select require_owner($1)`, [shop])).toMatch(/اتعمله خروج/);
      expect(await fails(`select require_staff($1)`, [shop])).toMatch(/اتعمله خروج/);
      // my_shops and my_bookings answer empty for it, and in full on a live device
      const mineNow = () => one<{ s: number; b: number }>(`select jsonb_array_length(my_shops()) as s, jsonb_array_length(my_bookings()) as b`);
      expect(await mineNow()).toEqual({ s: 0, b: 0 });
      // L03-06: nothing personal is answered or written for it, by any function it can still call
      const owned = () => one<{ o: number; w: number; p: boolean; t: string | null }>(`select (select count(*)::int from my_owned_shop_ids()) as o,
        (select count(*)::int from my_staff_shop_ids()) as w, my_settings() <> '{}'::jsonb as p, my_terms_status() ->> 'accepted' as t`);
      expect(await owned()).toEqual({ o: 0, w: 0, p: false, t: null });
      for (const write of [`select settings_save('{"theme":"dark"}')`, `select join_qr('${shop}', 'زبون تجربة')`,
        `select listing_request('${shop}', 'claim', 'زبون تجربة', '01012345678')`]) expect(await fails(write)).toMatch(/اتعمله خروج/);
      await claims(S1);
      expect((await mineNow())!.s).toBeGreaterThan(0);
      expect((await owned())!.o).toBeGreaterThan(0);
      await claims(S2);
      // the role checks (till, shifts, staff file, admin) refuse it too, not only require_owner / require_staff
      expect(await fails(`select require_shop_perm($1, 'pos')`, [shop])).toMatch(/اتعمله خروج/);
      expect(await one(`select shop_role($1) as r, shop_can($1, 'pos') as c`, [shop])).toEqual({ r: null, c: false });
      await as(ADMIN);
      expect(await one(`select is_admin() as a, platform_can('accounts.delete') as p`)).toEqual({ a: false, p: false });
      expect(await one(`select platform_me() as m`)).toEqual({ m: null });
      expect(await fails(`select recovery_email_remove()`)).toMatch(/اتعمله خروج/);
      await claims(S1);
      expect(await one(`select is_admin() as a, platform_can('accounts.delete') as p`)).toEqual({ a: true, p: true });
      await as(OWNER);
      expect(await one(`select shop_role($1) as r, shop_can($1, 'pos') as c`, [shop])).toEqual({ r: 'owner', c: true });
      await claims('not-a-uuid-at-all');
      expect(await one(`select session_alive() as a`)).toEqual({ a: false });
      await claims(S1);   // a live device keeps working
      await db.query(`select require_owner($1)`, [shop]);
      await claims('');   // no session_id (server routes, service role): not checked
      await db.query(`select require_owner($1)`, [shop]);
      await as(null);
      expect(await fails(`select my_sessions()`)).toBeTruthy();
    } finally {
      await claims('');
      await db.query(`delete from auth.sessions where id in ($1, $2, $3)`, [S1, S2, S3]);
    }
  });

  it('exports only my own data', async () => {
    await as(OWNER);
    const mine = (await one<{ d: Record<string, unknown> }>(`select export_my_data() as d`))!.d as {
      profile: { id: string }; shops: { name: string; plan_invoices: unknown[] }[]; bookings: unknown[] };
    expect(mine.profile.id).toBe(OWNER);
    const name = (await one<{ name: string }>(`select name from shops where id = $1`, [shop]))!.name;
    expect(mine.shops.map((s) => s.name)).toContain(name);
    expect(Array.isArray(mine.shops[0].plan_invoices)).toBe(true);
    await as(C2);
    const other = (await one<{ d: { profile: { id: string }; shops: unknown[] } }>(`select export_my_data() as d`))!.d;
    expect(other.profile.id).toBe(C2);
    expect(other.shops).toEqual([]);
    await as(null);
    expect(await fails(`select export_my_data()`)).toBeTruthy();
  });
});

describe('phase 14: customer search, featured shops and opening time', () => {
  const owner = '00000000-0000-0000-0000-000000014001';
  let other = '';

  it('a closed shop says when it opens next, from its week hours', async () => {
    await db.query('insert into auth.users values ($1)', [owner]);
    await as(owner);
    await one(`select ensure_profile('صاحب محل البحث', '01014001001')`);
    other = (await one<{ id: string }>(`select register_owner('حسام', '01114001002', 'صالون البحث', 'الزمالك', 30.06, 31.22) as id`))!.id;
    const next = async (ts: string) => (await one<{ t: string | null }>(
      `select to_char(shop_next_open($1, $2::timestamptz) at time zone 'Africa/Cairo', 'YYYY-MM-DD HH24:MI') as t`, [other, `${ts}+02`]))!.t;
    // no hours set: 9:00 every day
    expect(await next('2027-01-04 07:00')).toBe('2027-01-04 09:00');
    expect(await next('2027-01-04 10:00')).toBe('2027-01-05 09:00');
    // Monday 2027-01-04 (dow 1); Tuesday closed; the rest 14:00–02:00
    const week = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dow: d, opens: '14:00', closes: '02:00', closed: d === 2 }));
    await db.query(`select shop_hours_set($1, $2::jsonb)`, [other, JSON.stringify(week)]);
    expect(await next('2027-01-04 10:00')).toBe('2027-01-04 14:00');
    expect(await next('2027-01-04 15:00')).toBe('2027-01-06 14:00');   // skips the closed Tuesday
    const allClosed = week.map((d) => ({ ...d, closed: true }));
    await db.query(`select shop_hours_set($1, $2::jsonb)`, [other, JSON.stringify(allClosed)]);
    expect(await next('2027-01-04 10:00')).toBeNull();
    // an internal helper: not callable by app roles
    expect(await one(`select count(*)::int as n from information_schema.role_routine_grants where routine_name = 'shop_next_open' and grantee in ('anon','authenticated','PUBLIC')`)).toEqual({ n: 0 });
  });

  it('only the admin features a shop; the listing and the shop page show it, and it ends on its date', async () => {
    await as(OWNER);
    expect(await fails(`select admin_set_featured($1, 30)`, [shop])).toMatch(/مش مسموح/);
    await as(ADMIN);
    expect(await fails(`select admin_set_featured($1, 400)`, [shop])).toMatch(/366/);
    await db.query(`select admin_set_featured($1, 30)`, [shop]);
    const slug = (await one<{ slug: string }>(`select slug from shops where id = $1`, [shop]))!.slug;
    const listed = (await (db.query<{ id: string }>(`select x->>'id' as id from jsonb_array_elements(admin_shops('')) x where x->>'featured_until' is not null`))).rows.map((r) => r.id);
    expect(listed).toContain(shop);
    await as(null);
    const near = await one<{ featured: boolean; services: string[]; service_names: string[] }>(
      `select featured, services, service_names from nearby_shops(29.96, 31.25, 5) where id = $1`, [shop]);
    expect(near?.featured).toBe(true);
    expect(near?.services).toEqual(expect.arrayContaining(['hair', 'beard']));
    expect(near?.service_names.length).toBe(near?.services.length);
    expect((await one<{ p: { featured: boolean } }>(`select shop_public($1) as p`, [slug]))!.p.featured).toBe(true);
    // the date passes: not featured any more
    await db.query(`update shops set featured_until = now() - interval '1 minute' where id = $1`, [shop]);
    expect((await one<{ featured: boolean }>(`select featured from nearby_shops(29.96, 31.25, 5) where id = $1`, [shop]))!.featured).toBe(false);
    await as(ADMIN);
    await db.query(`select admin_set_featured($1, 0)`, [shop]);
    expect((await one<{ f: string | null }>(`select featured_until as f from shops where id = $1`, [shop]))!.f).toBeNull();
  });

  it('the opening time is given only while the shop is closed', async () => {
    await as(null);
    const slug = (await one<{ slug: string; open: boolean }>(`select slug from shops where id = $1`, [shop]))!.slug;
    const wasOpen = (await one<{ o: boolean }>(`select is_open as o from shops where id = $1`, [shop]))!.o;
    await db.query(`update shops set is_open = true where id = $1`, [shop]);
    expect((await one<{ o: string | null }>(`select opens_at as o from nearby_shops(29.96, 31.25, 5) where id = $1`, [shop]))!.o).toBeNull();
    await db.query(`update shops set is_open = false where id = $1`, [shop]);
    expect((await one<{ o: string | null }>(`select opens_at as o from nearby_shops(29.96, 31.25, 5) where id = $1`, [shop]))!.o).not.toBeNull();
    expect((await one<{ p: { opens_at: string | null } }>(`select shop_public($1) as p`, [slug]))!.p.opens_at).not.toBeNull();
    await db.query(`update shops set is_open = $2 where id = $1`, [shop, wasOpen]);
  });
});

describe('phase 14: reviews — suggestions, edit with a date, sort, hide with a reason', () => {
  const cust = '00000000-0000-0000-0000-000000014101';
  const cust2 = '00000000-0000-0000-0000-000000014102';
  const tickets: string[] = [];
  const finished = async (who: string, n: number) => (await one<{ id: string }>(
    `insert into tickets (shop_id, customer_id, no, name, source, services, duration_min, price, status, queue_pos, finished_at)
     values ($1, $2, $3, 'زبون', 'app', array['hair'], 30, 80, 'done', $4, now()) returning id`, [shop, who, n, n]))!.id;

  it('has three suggestions per star from the plan, readable by guests; only the admin edits them', async () => {
    await as(null);
    const rows = (await db.query<{ stars: number; n: number }>(`select stars, count(*)::int as n from review_suggestions group by stars order by stars`)).rows;
    expect(rows).toEqual([1, 2, 3, 4, 5].map((s) => ({ stars: s, n: 3 })));
    expect(await one(`select text_ar from review_suggestions where stars = 5 and pos = 3`)).toEqual({ text_ar: 'هكرر الزيارة' });
    await as(C1);
    expect(await fails(`select admin_set_review_suggestions(5, array['أ','ب','ج'], array['a','b','c'])`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    expect(await fails(`select admin_set_review_suggestions(5, array['أأ','بب'], array['aa','bb'])`)).toMatch(/3 اقتراحات/);
    expect(await fails(`select admin_set_review_suggestions(5, array['أأ','أأ','جج'], array['aa','bb','cc'])`)).toMatch(/مختلفة/);
    await db.query(`select admin_set_review_suggestions(5, array['حلاقة ممتازة','احترافية عالية','هرجع تاني أكيد'], array['An excellent haircut','Very professional','I will surely come back'])`);
    expect(await one(`select text_ar, text_en from review_suggestions where stars = 5 and pos = 3`)).toEqual({ text_ar: 'هرجع تاني أكيد', text_en: 'I will surely come back' });
  });

  it('keeps only the chosen star\'s suggestions; the customer edits within 30 days and the date shows', async () => {
    await db.query('insert into auth.users values ($1), ($2)', [cust, cust2]);
    for (const [id, name, phone] of [[cust, 'سامح', '01014101001'], [cust2, 'هاني', '01014102002']]) { await as(id); await one(`select ensure_profile($1, $2)`, [name, phone]); }
    tickets.push(await finished(cust, 14101), await finished(cust2, 14102));
    await as(cust);
    // a 1-star suggestion sent with 5 stars, and a made-up tag, are dropped
    await db.query(`select rate_visit($1, 5, '', array['هرجع تاني أكيد','عدم احترام الموعد','كلام من عندي','حلاقة ممتازة'])`, [tickets[0]]);
    const r1 = (await one<{ r: { stars: number; tags: string[]; edited_at: string | null; can_edit: boolean } }>(`select my_review($1) as r`, [tickets[0]]))!.r;
    expect(r1).toMatchObject({ stars: 5, tags: ['حلاقة ممتازة', 'هرجع تاني أكيد'], edited_at: null, can_edit: true });
    const count = (await one<{ n: number }>(`select rating_count as n from shops where id = $1`, [shop]))!.n;
    // edit: new stars, the old star's suggestions go away
    await db.query(`select rate_visit($1, 2, 'استنيت كتير', array['انتظار طويل','حلاقة ممتازة'])`, [tickets[0]]);
    const r2 = (await one<{ r: { stars: number; tags: string[]; comment: string; edited_at: string | null } }>(`select my_review($1) as r`, [tickets[0]]))!.r;
    expect(r2).toMatchObject({ stars: 2, tags: ['انتظار طويل'], comment: 'استنيت كتير' });
    expect(r2.edited_at).not.toBeNull();
    expect((await one<{ n: number }>(`select rating_count as n from shops where id = $1`, [shop]))!.n).toBe(count);   // an edit is not a new review
    // nobody else reads or edits it
    await as(cust2);
    expect((await one<{ r: unknown }>(`select my_review($1) as r`, [tickets[0]]))!.r).toBeNull();
    expect(await fails(`select rate_visit($1, 5)`, [tickets[0]])).toMatch(/مش بتاعك/);
    // after 30 days it can't be edited
    await db.query(`update reviews set created_at = now() - interval '31 days' where ticket_id = $1`, [tickets[0]]);
    await as(cust);
    expect(await fails(`select rate_visit($1, 5)`, [tickets[0]])).toMatch(/30 يوم/);
    expect((await one<{ r: { can_edit: boolean } }>(`select my_review($1) as r`, [tickets[0]]))!.r.can_edit).toBe(false);
  });

  it('sorts the public list newest / highest / lowest, with English tags and no reply', async () => {
    await as(cust2);
    await db.query(`select rate_visit($1, 5, 'ممتاز', array['احترافية عالية'])`, [tickets[1]]);
    await as(null);
    type R = { stars: number; at: string; tags: string[]; tags_en: string[]; reply?: string; edited_at: string | null };
    const list = async (sort: string) => (await one<{ r: R[] }>(`select shop_reviews($1, 50, $2) as r`, [shop, sort]))!.r;
    const newest = await list('new');
    expect(newest.map((r) => r.at)).toEqual([...newest.map((r) => r.at)].sort().reverse());
    const high = (await list('high')).map((r) => r.stars);
    expect(high).toEqual([...high].sort((a, b) => b - a));
    const low = (await list('low')).map((r) => r.stars);
    expect(low).toEqual([...low].sort((a, b) => a - b));
    const five = newest.find((r) => r.tags.includes('احترافية عالية'))!;
    expect(five.tags_en).toEqual(['Very professional']);
    expect(newest.every((r) => r.reply === undefined)).toBe(true);
    expect(newest.some((r) => r.edited_at)).toBe(true);
  });

  it('the admin hides a review only with a reason; the reason is kept and the rating recounted', async () => {
    await as(ADMIN);
    expect(await fails(`select admin_review_hide($1, true, '  ')`, [tickets[1]])).toMatch(/سبب/);
    const before = (await one<{ n: number }>(`select rating_count as n from shops where id = $1`, [shop]))!.n;
    await db.query(`select admin_review_hide($1, true, 'تقييم وهمي')`, [tickets[1]]);
    expect((await one<{ n: number }>(`select rating_count as n from shops where id = $1`, [shop]))!.n).toBe(before - 1);
    const adm = (await one<{ r: { ticket_id: string; hidden_reason: string }[] }>(`select admin_reviews(200) as r`))!.r.find((x) => x.ticket_id === tickets[1]);
    expect(adm?.hidden_reason).toBe('تقييم وهمي');
    await db.query(`select admin_review_hide($1, false)`, [tickets[1]]);
    expect((await one<{ n: number }>(`select rating_count as n from shops where id = $1`, [shop]))!.n).toBe(before);
    // leave the shop's reviews as they were before this block
    await db.query(`delete from reviews where ticket_id = any($1::uuid[])`, [tickets]);
    await db.query(`update tickets set status = 'cancelled' where id = any($1::uuid[])`, [tickets]);
    await db.query(`select shop_rating_recount($1)`, [shop]);
  });
});

describe('coupon campaigns (R21.9)', () => {
  it('caps issuance, stores a batch once, pauses unused codes and counts subscriptions', async () => {
    await db.query('begin');
    try {
      await as(ADMIN);
      const id = (await one<{ id: string }>("select admin_campaign_create('حملة تجريبية',250,100,current_date+3) as id"))!.id;
      const batch = '00000000-0000-0000-0000-000000019290';
      const issue = 'select admin_campaign_issue($1,$2,$3) as codes';
      const first = (await one<{ codes: string[] }>(issue, [id, 2, batch]))!.codes;
      expect(first).toHaveLength(2);
      expect(new Set(first).size).toBe(2);
      expect(await one(issue, [id, 2, batch])).toEqual({ codes: first });
      await db.query('savepoint campaign_over_budget');
      expect(await fails(issue, [id, 1, '00000000-0000-0000-0000-000000019291'])).toMatch(/ميزانية/);
      await db.query('rollback to savepoint campaign_over_budget');
      expect((await one<{ result: unknown }>('select admin_campaign_codes($1) as result', [id]))!.result).toEqual({ items: first, hasMore: false });

      await db.query('select admin_campaign_set_active($1,false)', [id]);
      await as(OWNER);
      await db.query('savepoint campaign_paused');
      expect(await fails("select coupon_check($1,$2,'pro','month')", [shop, first[0]])).toMatch(/مش صحيح/);
      await db.query('rollback to savepoint campaign_paused');
      await as(ADMIN);
      await db.query('select admin_campaign_set_active($1,true)', [id]);
      await as(OWNER);
      expect(await one("select (coupon_check($1,$2,'pro','month')->>'amount')::int as amount", [shop, first[0]])).toEqual({ amount: 100 });
      await db.query('savepoint campaign_owner_blocked');
      expect(await fails('select admin_campaigns()')).toMatch(/مش مسموح/);
      await db.query('rollback to savepoint campaign_owner_blocked');

      await as(ADMIN);
      await db.query(`insert into invoices(shop_id,plan,cycle,usd,egp_per_usd,rate_date,egp,provider,status,settled_at,coupon,coupon_amount)
        values ($1,'pro','month',2,50,now(),100,'instapay','paid',now(),$2,100)`, [shop, first[0]]);
      const stats = await one(`select (c->>'paid')::int as paid, (c->>'allocated_egp')::int as allocated,
        (c->>'redeemed_face_egp')::int as redeemed from jsonb_array_elements(admin_campaigns()) c where c->>'id'=$1`, [id]);
      expect(stats).toEqual({ paid: 1, allocated: 200, redeemed: 100 });
    } finally {
      await db.query('rollback');
    }
  });
});

describe('phase 13: referral rewards and promo codes (20261212000148_referral_rewards_and_promo_codes.sql)', () => {
  const PA = '00000000-0000-0000-0000-000000d13001';
  const PB = '00000000-0000-0000-0000-000000d13002';
  let shopA = '';
  let shopB = '';
  const until = `now() + interval '30 days'`;
  const sub = async (id: string) => (await one<{ status: string; plan: string; trial_ends_at: string | null; period_end: string | null }>(
    `select status, plan, trial_ends_at, period_end from subscriptions where shop_id = $1`, [id]))!;
  const days = (iso: string | null) => (new Date(iso!).getTime() - Date.now()) / 86400000;

  beforeAll(async () => {
    for (const id of [PA, PB]) await db.query('insert into auth.users (id) values ($1)', [id]);
    await as(PA);
    shopA = (await one<{ id: string }>(`select register_owner('عادل', '01097130001', 'صالون عادل', 'الدقي', 30.03, 31.21, '', array['عادل'], '{"hair":80}'::jsonb) as id`))!.id;
    await as(PB);
    shopB = (await one<{ id: string }>(`select register_owner('بهاء', '01097130002', 'صالون بهاء', 'الدقي', 30.04, 31.22, '', array['بهاء'], '{"hair":80}'::jsonb) as id`))!.id;
    await as(ADMIN);
    for (const id of [shopA, shopB]) await db.query(`select admin_set_verified($1, true)`, [id]);
  });

  it('blocks referral cycles and audits authorized reviews of fully refunded payments', async () => {
    await db.query('begin');
    try {
      const code = (id: string) => id.replace(/-/g, '').slice(0, 8).toUpperCase();
      const apply = 'select shop_apply_referral($1,$2)';
      const ownerC = '00000000-0000-0000-0000-000000d13003';
      await db.query('insert into auth.users (id) values ($1)', [ownerC]);
      await as(ownerC);
      const shopC = (await one<{ id: string }>(`select register_owner('حسن', '01097130003', 'صالون حسن',
        'المعادي', 29.96, 31.26, '', array['حسن'], '{"hair":80}'::jsonb) as id`))!.id;
      await as(PA);
      await db.query(apply, [shopA, code(shopB)]);
      await as(PB);
      await db.query(apply, [shopB, code(shopC)]);
      await as(ownerC);
      await db.query('savepoint invitation_cycle');
      expect(await fails(apply, [shopC, code(shopA)])).toMatch(/حلقة دعوات/);
      await db.query('rollback to savepoint invitation_cycle');

      await as(ADMIN);
      const reward = (await one<{ id: string }>(`insert into shop_rewards(shop_id,kind,ref,months,status) values ($1,'invite',$2,1,'applied') returning id`, [shopB, shopA]))!.id;
      const invoice = (await one<{ id: string }>(`insert into invoices(shop_id,plan,cycle,usd,egp_per_usd,rate_date,egp,provider,status,settled_at)
        values ($1,'pro','month',2,50,now(),100,'instapay','paid',now()) returning id`, [shopA]))!.id;
      await db.query(`insert into plan_refunds(invoice_id,egp,method,reason) values ($1,100,'instapay','استرداد تجريبي')`, [invoice]);
      const read = async () => (await one<{ state: { rewards: { id: string; flags: string[]; status: string; review: unknown }[] } }>(
        'select admin_referral_settings() as state'))!.state.rewards.find((r) => r.id === reward);
      expect(await read()).toMatchObject({ flags: ['first_payment_refunded'], status: 'applied', review: null });
      await as(C1);
      await db.query('savepoint denied_referral_review');
      expect(await fails("select admin_review_referral_reward($1,'cleared','تمت المراجعة')", [reward])).toMatch(/مش مسموح/);
      await db.query('rollback to savepoint denied_referral_review');
      await as(ADMIN);
      await db.query("select admin_review_referral_reward($1,'follow_up','استرداد بالكامل')", [reward]);
      expect(await read()).toMatchObject({ status: 'applied', review: { decision: 'follow_up', note: 'استرداد بالكامل' } });
      expect(await one(`select count(*)::int as n from platform_audit_log
        where target_table='referral_reward_reviews' and target_id=$1 and actor=$2`, [reward, ADMIN])).toEqual({ n: 1 });
      expect(await one("select has_function_privilege('anon','admin_review_referral_reward(uuid,text,text)','execute') as allowed")).toEqual({ allowed: false });
    } finally {
      await db.query('rollback');
    }
  });

  it('10 new customers who finish a first service give the shop one free month; 9 give nothing', async () => {
    const trialEnd = (await sub(shopA)).trial_ends_at;
    for (let i = 1; i <= 10; i++) {
      const id = `00000000-0000-0000-0000-000000d131${String(i).padStart(2, '0')}`;
      await db.query('insert into auth.users (id) values ($1)', [id]);
      await as(id); await one(`select ensure_profile('زبون', $1)`, [`010971310${String(i).padStart(2, '0')}`]);
      expect((await one<{ ok: boolean }>(`select referral_claim($1) as ok`, [shopA]))!.ok).toBe(true);
      await db.query(`update profiles set phone_verified = true where id = $1`, [id]);
      await db.query(`insert into tickets (shop_id, customer_id, no, name, source, services, duration_min, price, status, queue_pos, requested_at)
                      values ($1, $2, 0, 'زبون', 'app', array['hair'], 30, 80, 'done', 0, now())`, [shopA, id]);
      if (i === 9) {
        await as(PA);
        expect((await one<{ r: { toward: number; months: number } }>(`select shop_referrals($1) as r`, [shopA]))!.r).toMatchObject({ toward: 9, months: 0 });
        expect(new Date((await sub(shopA)).trial_ends_at!).getTime()).toBe(new Date(trialEnd!).getTime());
      }
    }
    await as(PA);
    const r = (await one<{ r: { counted: number; toward: number; months: number; rewards: { kind: string; status: string }[] } }>(`select shop_referrals($1) as r`, [shopA]))!.r;
    expect(r).toMatchObject({ counted: 10, toward: 0, months: 1 });
    expect(r.rewards[0]).toMatchObject({ kind: 'customers', status: 'applied' });
    expect(new Date((await sub(shopA)).trial_ends_at!).getTime() - new Date(trialEnd!).getTime()).toBeGreaterThan(27 * 86400000);
    // the same block never pays twice
    await db.query(`select referral_milestones($1)`, [shopA]);
    expect(await one(`select count(*)::int as n from shop_rewards where shop_id = $1 and kind = 'customers'`, [shopA])).toEqual({ n: 1 });
  });

  it('promo codes: an amount off, for chosen plans and cycles', async () => {
    await as(ADMIN);
    expect(await fails(`select admin_coupon_save('AMT100', 'amount', 0, ${until})`)).toMatch(/المبلغ|مبلغ/);
    expect(await fails(`select admin_coupon_save('AMT100', 'amount', 100, ${until}, array['nope'])`)).toMatch(/باقة/);
    await db.query(`select admin_coupon_save('AMT100', 'amount', 100, ${until}, array['pro'], array['month'])`);
    await as(PA);
    expect(await fails(`select coupon_check($1, 'AMT100', 'chain', 'month')`, [shopA])).toMatch(/للباقة دي/);
    expect(await fails(`select coupon_check($1, 'AMT100', 'pro', 'year')`, [shopA])).toMatch(/الشهري بس/);
    expect(await fails(`select plan_order($1, 'chain', 'month', 'instapay', 'AMT100')`, [shopA])).toMatch(/للباقة دي/);
    expect((await one<{ c: { kind: string; amount: number } }>(`select coupon_check($1, 'AMT100', 'pro', 'month') as c`, [shopA]))!.c).toMatchObject({ kind: 'amount', amount: 100 });
    const full = (await one<{ q: { egp: number } }>(`select plan_quote_for($1, 'pro', 'month') as q`, [shopA]))!.q.egp;
    const o = (await one<{ o: { egp: number; coupon_amount: number } }>(`select plan_order($1, 'pro', 'month', 'instapay', 'AMT100') as o`, [shopA]))!.o;
    expect(o).toMatchObject({ egp: full - 100, coupon_amount: 100 });
  });

  it('promo codes: one use in total; an order that holds the code blocks every other shop until it is cancelled', async () => {
    await as(PB);
    expect(await fails(`select coupon_check($1, 'AMT100', 'pro', 'month')`, [shopB])).toMatch(/اتستخدم قبل كده/);
    await as(PA); await db.query(`select plan_order_cancel($1)`, [shopA]);
    await as(PB);
    expect((await one<{ c: { code: string } }>(`select coupon_check($1, 'AMT100', 'pro', 'month') as c`, [shopB]))!.c.code).toBe('AMT100');
  });

  it('shop invites: no self-invites and no swapping codes', async () => {
    await as(PA);
    expect(await fails(`select admin_set_invitee_reward(1)`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    expect(await fails(`select admin_set_invitee_reward(5)`)).toMatch(/٣ شهور/);
    await db.query(`select admin_set_invitee_reward(2)`);
    await as(PA);
    const codeA = (await one<{ c: string }>(`select shop_referral_code($1) as c`, [shopA]))!.c;
    expect(await fails(`select shop_apply_referral($1, $2)`, [shopA, codeA])).toMatch(/مش مظبوط/);   // its own code
    await as(PB);
    const codeB = (await one<{ c: string }>(`select shop_referral_code($1) as c`, [shopB]))!.c;
    await db.query(`select shop_apply_referral($1, $2)`, [shopB, codeA]);
    await as(PA);
    expect(await fails(`select shop_apply_referral($1, $2)`, [shopA, codeB])).toMatch(/دعيته/);
  });

  it('promo codes: a free period activates the plan by itself; off or expired codes are refused', async () => {
    await as(ADMIN);
    expect(await fails(`select admin_coupon_save('FREE3', 'period', 13, ${until})`)).toMatch(/المدة/);
    await db.query(`select admin_coupon_save('FREE3', 'period', 3, ${until})`);
    await db.query(`select admin_coupon_save('OFF10', 'pct', 10, ${until})`);
    await db.query(`select admin_coupon_set_active('OFF10', false)`);
    await db.query(`select admin_coupon_save('LATE10', 'pct', 10, ${until})`);
    await db.query(`update coupons set expires_at = now() - interval '1 minute' where code = 'LATE10'`);
    await as(PA);
    expect(await fails(`select coupon_check($1, 'OFF10')`, [shopA])).toMatch(/مش صحيح/);
    expect(await fails(`select coupon_check($1, 'LATE10')`, [shopA])).toMatch(/مش صحيح/);
    expect(await fails(`select plan_order($1, 'pro', 'year', '', 'FREE3')`, [shopA])).toMatch(/الشهري بس/);
    const trialLeft = Math.max(0, days((await sub(shopA)).trial_ends_at));   // the free month and its rewards are kept
    const o = (await one<{ o: { status: string; egp: number; free_months: number; free: boolean } }>(`select plan_order($1, 'pro', 'month', '', 'FREE3') as o`, [shopA]))!.o;
    expect(o).toMatchObject({ status: 'paid', egp: 0, free_months: 3, free: true });
    const s = await sub(shopA);
    expect(s).toMatchObject({ status: 'active', plan: 'pro' });
    expect(days(s.period_end) - trialLeft).toBeGreaterThan(85);
    expect(days(s.period_end) - trialLeft).toBeLessThan(95);
    await as(ADMIN);
    await db.query(`select admin_coupon_set_active('OFF10', true)`);
    await as(PA);
    expect((await one<{ c: { pct: number } }>(`select coupon_check($1, 'OFF10') as c`, [shopA]))!.c.pct).toBe(10);
  });

  it('shop invites: the admin sets the invited shop reward; the inviter gets a month on the first real payment only', async () => {
    await as(PA);
    const codeA = (await one<{ i: { code: string; invitee_months: number } }>(`select shop_invite_info($1) as i`, [shopA]))!.i;
    expect(codeA.invitee_months).toBe(2);
    await as(PB);
    expect((await one<{ i: { referred_by: string; my_months: number } }>(`select shop_invite_info($1) as i`, [shopB]))!.i).toMatchObject({ referred_by: 'صالون عادل', my_months: 2 });
    await as(ADMIN); await db.query(`select admin_set_invitee_reward(0)`);   // a later change keeps the promise already made
    const endA = (await sub(shopA)).period_end;
    const trialB = (await sub(shopB)).trial_ends_at;
    // a free activation by a code is not a payment
    await as(ADMIN); await db.query(`select admin_coupon_save('B100', 'pct', 100, ${until})`);
    await as(PB);
    await db.query(`select plan_order($1, 'pro', 'month', '', 'B100')`, [shopB]);
    expect(await one(`select count(*)::int as n from shop_rewards where ref = $1 and kind = 'invite'`, [shopB])).toEqual({ n: 0 });
    expect(trialB).not.toBeNull();
    // the first real payment
    const o = (await one<{ o: { id: string } }>(`select plan_order($1, 'pro', 'month', 'instapay', 'AMT100') as o`, [shopB]))!.o;
    const endB = (await sub(shopB)).period_end;
    await db.query(`select settle_invoice($1, true)`, [o.id]);
    expect(new Date((await sub(shopA)).period_end!).getTime() - new Date(endA!).getTime()).toBeGreaterThan(27 * 86400000);
    // B: its paid month starts after the free one, then the 2 months it was promised
    expect(new Date((await sub(shopB)).period_end!).getTime() - new Date(endB!).getTime()).toBeGreaterThan(85 * 86400000);
    expect(await one(`select months, status from shop_rewards where shop_id = $1 and kind = 'invited'`, [shopB])).toEqual({ months: 2, status: 'applied' });
    // paying again gives nothing more
    await db.query(`select shop_invite_reward(i) from invoices i where i.id = $1`, [o.id]);
    expect(await one(`select count(*)::int as n from shop_rewards where kind in ('invite', 'invited') and (shop_id = $1 or shop_id = $2)`, [shopA, shopB])).toEqual({ n: 2 });
  });

  it('a reward waits while the shop has no running plan and is added on its next paid plan; System gets none', async () => {
    await db.query(`update subscriptions set status = 'canceled' where shop_id = $1`, [shopB]);
    await db.query(`select shop_reward_grant($1, 'customers', '1', 1, 'test')`, [shopB]);
    expect(await one(`select status from shop_rewards where shop_id = $1 and kind = 'customers'`, [shopB])).toEqual({ status: 'pending' });
    await as(ADMIN);
    const list = (await one<{ s: { invitee_months: number; rewards: { id: string; status: string }[] } }>(`select admin_referral_settings() as s`))!.s;
    expect(list.invitee_months).toBe(0);
    expect(list.rewards.some((x) => x.status === 'pending')).toBe(true);
    const inv = (await one<{ id: string }>(`insert into invoices (shop_id, plan, cycle, usd, egp_per_usd, rate_date, egp, status) values ($1, 'pro', 'month', 10, 50, now(), 500, 'pending') returning id`, [shopB]))!.id;
    await db.query(`select settle_invoice($1, true)`, [inv]);
    expect(await one(`select status from shop_rewards where shop_id = $1 and kind = 'customers'`, [shopB])).toEqual({ status: 'applied' });
    expect(days((await sub(shopB)).period_end)).toBeGreaterThan(55);
    // a waiting one can be refused by the admin; System plans get nothing
    await db.query(`update subscriptions set plan = 'system' where shop_id = $1`, [shopA]);
    try {
      await db.query(`select shop_reward_grant($1, 'customers', '99', 1, 'test')`, [shopA]);
      expect(await one(`select status from shop_rewards where shop_id = $1 and ref = '99'`, [shopA])).toEqual({ status: 'refused' });
      await as(PA);
      expect((await one<{ r: { rewards_on: boolean } }>(`select shop_referrals($1) as r`, [shopA]))!.r.rewards_on).toBe(false);
    } finally { await db.query(`update subscriptions set plan = 'pro' where shop_id = $1`, [shopA]); }
    await db.query(`update subscriptions set status = 'canceled' where shop_id = $1`, [shopB]);
    await db.query(`select shop_reward_grant($1, 'customers', '2', 1, 'test')`, [shopB]);
    const pending = (await one<{ id: string }>(`select id from shop_rewards where shop_id = $1 and ref = '2'`, [shopB]))!.id;
    await as(PA);
    expect(await fails(`select admin_reward_refuse($1)`, [pending])).toMatch(/مش مسموح/);
    await as(ADMIN);
    await db.query(`select admin_reward_refuse($1, 'مشكوك فيه')`, [pending]);
    expect(await one(`select status from shop_rewards where id = $1`, [pending])).toEqual({ status: 'refused' });
    expect(await fails(`select admin_reward_refuse($1)`, [pending])).toMatch(/مش مستنية/);
  });

  it('internal helpers are not callable from the browser', async () => {
    for (const f of ['shop_reward_grant(uuid,text,text,integer,text)', 'shop_rewards_apply(uuid)', 'referral_milestones(uuid)',
      'coupon_for(text,uuid,text,text,boolean)', 'shop_invite_reward(invoices)', 'settle_invoice(uuid,boolean,text)']) {
      expect(await one(`select has_function_privilege('authenticated', $1, 'execute') as ok`, [f])).toEqual({ ok: false });
    }
    expect(await one(`select has_function_privilege('anon', 'admin_coupon_save(text,text,integer,timestamptz,text[],text[],text,boolean,timestamptz,uuid[],boolean)', 'execute') as ok`)).toEqual({ ok: false });
  });
});

describe('review fixes 2026-12-02 (trial_kept_on_early_payment)', () => {
  const PT = '00000000-0000-0000-0000-0000000b0901';
  const MG = '00000000-0000-0000-0000-0000000b0902';
  let shopT = '';

  beforeAll(async () => {
    for (const id of [PT, MG]) await db.query('insert into auth.users (id) values ($1)', [id]);
    await as(PT);
    shopT = (await one<{ id: string }>(`select register_owner('تامر', '01097140001', 'صالون تامر', 'الدقي', 30.05, 31.23, '', array['تامر'], '{"hair":80}'::jsonb) as id`))!.id;
    await as(ADMIN);
    await db.query(`select admin_set_verified($1, true)`, [shopT]);
    await db.query(`select admin_set_pay_targets('010 1234 5678', 'ehlaqly@instapay', 'https://ipn.eg/S/ehlaqly/instapay/abc', 'احلقلي')`);
  });

  it('paying during the free month keeps the rest of it: the paid month starts when the trial ends', async () => {
    await db.query(`update subscriptions set status = 'trial', trial_ends_at = now() + interval '20 days', period_end = null where shop_id = $1`, [shopT]);
    await as(PT);
    const o = (await one<{ o: { id: string } }>(`select plan_order($1, 'pro', 'month', 'instapay', '') as o`, [shopT]))!.o;
    await db.query(`select settle_invoice($1, true)`, [o.id]);
    const s = (await one<{ status: string; days: number }>(
      `select status, extract(epoch from period_end - now()) / 86400 as days from subscriptions where shop_id = $1`, [shopT]))!;
    expect(s.status).toBe('active');
    expect(Number(s.days)).toBeGreaterThan(48);   // 20 free days + a month
    expect(await one(`select sub_state($1) as st`, [shopT])).toEqual({ st: 'active' });
  });

  it('the activity log hides staff pay from a role without «money» (the manager)', async () => {
    await as(MG); await one(`select ensure_profile('مدير', '01097140002')`);
    await as(PT);
    const c = (await one<{ id: string }>(`select shop_team_add($1, 'مدير المحل') as id`, [shopT]))!.id;
    await db.query(`update chairs set profile_id = $1 where id = $2`, [MG, c]);
    await db.query(`select shop_team_set($1, 'manager', 33)`, [c]);
    await db.query(`insert into acc_staff (chair_id, shop_id, salary_monthly) values ($1, $2, 4000) on conflict (chair_id) do update set salary_monthly = 4000`, [c, shopT]);
    const log = async () => JSON.stringify((await one<{ a: unknown[] }>(`select shop_audit_log($1, null, 200) as a`, [shopT]))!.a);
    expect(await log()).toMatch(/salary_monthly/);
    expect(await log()).toMatch(/commission_pct/);
    await as(MG);
    const m = await log();
    expect(m).not.toMatch(/salary_monthly|commission_pct/);
    expect(m).toMatch(/chairs\.update/);
  });

  it('one transfer receipt pays one order (R19.5); a refused order frees it', async () => {
    const P2 = '00000000-0000-0000-0000-0000000b0903';
    await db.query('insert into auth.users (id) values ($1)', [P2]);
    await as(P2);
    const shop2 = (await one<{ id: string }>(`select register_owner('رامي', '01097140003', 'صالون رامي', 'الدقي', 30.06, 31.24, '', array['رامي'], '{"hair":80}'::jsonb) as id`))!.id;
    const png = 'iVBORw0KGgoAAAAB';   // a PNG header and a few bytes
    await as(PT);
    const o1 = (await one<{ o: { id: string } }>(`select plan_order($1, 'pro', 'month', 'instapay', '') as o`, [shopT]))!.o;
    await db.query(`select submit_subscription_transfer($1, '01011112222', 'TX-1', 'image/png', $2)`, [o1.id, png]);
    await as(P2);
    const o2 = (await one<{ o: { id: string } }>(`select plan_order($1, 'pro', 'month', 'instapay', '') as o`, [shop2]))!.o;
    expect(await fails(`select submit_subscription_transfer($1, '01033334444', 'TX-9', 'image/png', $2)`, [o2.id, png])).toMatch(/اتبعتت قبل كده/);
    expect(await fails(`select submit_subscription_transfer($1, '01033334444', 'tx-1', 'image/png', 'iVBORw0KGgoAAAAC')`, [o2.id])).toMatch(/رقم العملية/);
    // the team refuses the first order: its receipt may be sent again
    await as(ADMIN); await db.query(`select admin_confirm_payment($1, false, 'مش واصل')`, [o1.id]);
    await as(P2);
    expect(await fails(`select submit_subscription_transfer($1, '01033334444', 'TX-1', 'image/png', $2)`, [o2.id, png])).toBeNull();
  });

  it('payment review (2.0 §7–§10): receiving details kept, send again, internal note, end temporary days', async () => {
    const P2 = '00000000-0000-0000-0000-0000000b0903';
    const shop2 = (await one<{ id: string }>(`select id from shops where owner_id = $1`, [P2]))!.id;
    const inv = (await one<{ id: string }>(`select id from invoices where shop_id = $1 and status = 'pending'`, [shop2]))!.id;
    const targets = (await one<{ t: { instapay: string; name: string } }>(`select pay_targets() as t`))!.t;
    await as(ADMIN);
    const row = async () => ((await one<{ p: { id: string; pay_to: { number: string; name: string }; note: string | null }[] }>(
      `select admin_pending_payments() as p`))!.p).find((x) => x.id === inv);
    expect((await row())!.pay_to).toMatchObject({ number: targets.instapay, name: targets.name });
    // a later change of the numbers does not change what the order says
    await db.query(`update app_settings set value = value || '{"instapay":"new@instapay"}' where key = 'pay_targets'`);
    expect((await row())!.pay_to.number).toBe(targets.instapay);
    await db.query(`update app_settings set value = value || jsonb_build_object('instapay', $1::text) where key = 'pay_targets'`, [targets.instapay]);
    // internal note: the team sees it, the shop never does
    await db.query(`select admin_payment_note($1, 'اتصلت بيه')`, [inv]);
    expect((await row())!.note).toBe('اتصلت بيه');
    expect(await one(`select has_column_privilege('authenticated', 'invoices', 'admin_note', 'select') a,
      has_column_privilege('authenticated', 'invoices', 'egp', 'select') b`)).toEqual({ a: false, b: true });
    await as(P2);
    expect(JSON.stringify((await one<{ s: unknown }>(`select plan_status($1) as s`, [shop2]))!.s)).not.toMatch(/admin_note|اتصلت بيه/);
    expect(await fails(`select admin_payment_note($1, 'x')`, [inv])).toMatch(/مش مسموح/);
    expect(await fails(`select admin_payment_resubmit($1, 'x')`, [inv])).toMatch(/مش مسموح/);
    // «ابعت صورة أوضح»: back to the owner, still open, the picture gone
    await as(ADMIN);
    expect(await fails(`select admin_payment_resubmit($1, '  ')`, [inv])).toMatch(/اكتب/);
    await db.query(`select admin_payment_resubmit($1, 'الصورة مش واضحة')`, [inv]);
    expect(await one(`select status, submitted_at is null as open, resubmit_reason r, pay_to is null as no_snap,
      (select count(*)::int from subscription_transfer_receipts where invoice_id = $1) as pics from invoices where id = $1`, [inv]))
      .toEqual({ status: 'pending', open: true, r: 'الصورة مش واضحة', no_snap: true, pics: 0 });
    expect((await one<{ s: { resubmit: number } }>(`select admin_payment_summary() as s`))!.s.resubmit).toBeGreaterThanOrEqual(1);
    expect(await fails(`select admin_payment_resubmit($1, 'تاني')`, [inv])).toMatch(/لسه ما بعتش/);
    await as(P2);
    expect((await one<{ s: { pending: { resubmit_reason: string } } }>(`select plan_status($1) as s`, [shop2]))!.s.pending.resubmit_reason).toBe('الصورة مش واضحة');
    await db.query(`select submit_subscription_transfer($1, '01033334444', 'TX-2', 'image/png', 'iVBORw0KGgoAAAAD')`, [inv]);
    expect(await one(`select resubmit_reason, submitted_at is not null as sent, pay_to->>'number' as n from invoices where id = $1`, [inv]))
      .toEqual({ resubmit_reason: null, sent: true, n: targets.instapay });
    // the counters
    await as(ADMIN);
    const sum = (await one<{ s: Record<string, number> }>(`select admin_payment_summary() as s`))!.s;
    expect(Object.keys(sum).sort()).toEqual(['new_today', 'paid_month', 'paid_month_egp', 'refused_month', 'resubmit', 'temp_active', 'temp_ending', 'waiting']);
    expect(sum.waiting).toBeGreaterThanOrEqual(1);
    // ending the temporary days early needs a reason, and only works while they run
    await db.query(`update subscriptions set temp_until = now() + interval '3 days' where shop_id = $1`, [shop2]);
    expect(await fails(`select admin_end_temp($1, '')`, [shop2])).toMatch(/السبب/);
    await db.query(`select admin_end_temp($1, 'تحويل مش واصل')`, [shop2]);
    expect(await one(`select temp_until <= now() as ended from subscriptions where shop_id = $1`, [shop2])).toEqual({ ended: true });
    expect(await fails(`select admin_end_temp($1, 'تاني')`, [shop2])).toMatch(/مش مفتوح مؤقتًا/);
    await as(null);
  });

  it('several receiving accounts; the barber picks one and the order keeps it', async () => {
    const P3 = '00000000-0000-0000-0000-0000000b0a27';
    const saved = (await one<{ v: unknown }>(`select value as v from app_settings where key = 'pay_targets'`))!.v;
    await db.query('insert into auth.users (id) values ($1)', [P3]);
    await as(P3);
    const shop3 = (await one<{ id: string }>(`select register_owner('سامي', '01097140027', 'صالون سامي', 'الدقي', 30.06, 31.24, '', array['سامي'], '{"hair":80}'::jsonb) as id`))!.id;
    try {
      const two = JSON.stringify([
        { number: '010 4432 2905', vodafone: true, instapay: true, link: 'https://ipn.eg/S/a/instapay/1', name: 'احلقلي' },
        { number: '01015820260', vodafone: true, instapay: true },
      ]);
      expect(await fails(`select admin_set_pay_accounts($1::jsonb)`, [two])).toMatch(/مش مسموح/);
      await as(ADMIN);
      expect(await fails(`select admin_set_pay_accounts('[]'::jsonb)`)).toMatch(/6 حسابات/);
      expect(await fails(`select admin_set_pay_accounts('[{"number":"name@instapay","vodafone":true}]'::jsonb)`)).toMatch(/11 رقم/);
      expect(await fails(`select admin_set_pay_accounts('[{"number":"01015820260"}]'::jsonb)`)).toMatch(/فودافون كاش أو إنستاباي/);
      expect(await fails(`select admin_set_pay_accounts('[{"number":"01015820260","vodafone":true},{"number":"01015820260","instapay":true}]'::jsonb)`)).toMatch(/متكرر/);
      expect(await fails(`select admin_set_pay_accounts('[{"number":"01015820260","instapay":true,"link":"https://evil.example/x"}]'::jsonb)`)).toMatch(/ipn\.eg/);
      await db.query(`select admin_set_pay_accounts($1::jsonb)`, [two]);
      await as(null);
      const t = (await one<{ t: { vodafone: string; instapay: string; instapay_link: string; accounts: { number: string }[] } }>(`select pay_targets() as t`))!.t;
      expect(t).toMatchObject({ vodafone: '01044322905', instapay: '01044322905', instapay_link: 'https://ipn.eg/S/a/instapay/1' });
      expect(t.accounts.map((a) => a.number)).toEqual(['01044322905', '01015820260']);
      // the barber sends to the second number: the order keeps that one
      await as(P3);
      const o = (await one<{ o: { id: string } }>(`select plan_order($1, 'pro', 'month', 'vodafone_cash', '') as o`, [shop3]))!.o;
      const send = `select submit_subscription_transfer_to($1, '01055556666', null, 'image/png', 'iVBORw0KGgoAAAAE', $2)`;
      expect(await fails(send, [o.id, '01200000000'])).toMatch(/اختار رقم/);
      await db.query(send, [o.id, '01015820260']);
      expect(await one(`select pay_to->>'number' as n from invoices where id = $1`, [o.id])).toEqual({ n: '01015820260' });
      expect(await one(`select current_setting('ehlaqly.pay_to', true) as v`)).toEqual({ v: '' });
      // no choice: the first account of the method
      await as(ADMIN); await db.query(`select admin_payment_resubmit($1, 'صورة أوضح')`, [o.id]);
      await as(P3);
      await db.query(`select submit_subscription_transfer($1, '01055556666', null, 'image/png', 'iVBORw0KGgoAAAAF')`, [o.id]);
      expect(await one(`select pay_to->>'number' as n from invoices where id = $1`, [o.id])).toEqual({ n: '01044322905' });
      // the old single-number setter drops the list; the accounts come from the old keys again
      await as(ADMIN);
      await db.query(`select admin_set_pay_targets('01012345678', 'ehlaqly@instapay', 'https://ipn.eg/S/ehlaqly/instapay/abc', 'احلقلي')`);
      expect(((await one<{ t: { accounts: { number: string; vodafone: boolean }[] } }>(`select pay_targets() as t`))!.t.accounts)
        .map((a) => [a.number, a.vodafone])).toEqual([['01012345678', true], ['ehlaqly@instapay', false]]);
      expect(await one(`select has_function_privilege('anon', 'admin_set_pay_accounts(jsonb)', 'execute') a,
        has_function_privilege('authenticated', 'pay_accounts()', 'execute') b`)).toEqual({ a: false, b: false });
    } finally {
      await db.query(`update app_settings set value = $1::jsonb where key = 'pay_targets'`, [JSON.stringify(saved)]);
      await as(null);
    }
  });

  it('manual payment settings: temporary days, instructions, messages and picture retention', async () => {
    const P4 = '00000000-0000-0000-0000-0000000b0a28';
    await db.query('insert into auth.users (id) values ($1)', [P4]);
    await as(P4);
    const shop4 = (await one<{ id: string }>(`select register_owner('شادي', '01097140028', 'صالون شادي', 'الدقي', 30.06, 31.24, '', array['شادي'], '{"hair":80}'::jsonb) as id`))!.id;
    const note = async (title: string) => (await one<{ b: string | null }>(
      `select (select body from notifications where user_id = $1 and title = $2 order by created_at desc limit 1) as b`, [P4, title]))!.b;
    try {
      // defaults: 7 days, a year of pictures, built-in texts
      await as(ADMIN);
      expect(await one(`select admin_manual_pay() as c`)).toEqual({ c: { temp_days: 7, receipt_keep_days: 365 } });
      const good = { temp_days: 3, receipt_keep_days: 120, instructions: 'حوّل المبلغ بالظبط من غير كسور.', msg_confirmed: 'وصلت، شكرًا ليك.', msg_refused: 'التحويل ما وصلش لحد دلوقتي.' };
      await as(P4);
      expect(await fails(`select admin_set_manual_pay($1::jsonb)`, [JSON.stringify(good)])).toMatch(/مش مسموح/);
      expect(await fails(`select admin_manual_pay()`)).toMatch(/مش مسموح/);
      await as(ADMIN);
      expect(await fails(`select admin_set_manual_pay($1::jsonb)`, [JSON.stringify({ ...good, temp_days: 0 })])).toMatch(/14 يوم/);
      expect(await fails(`select admin_set_manual_pay($1::jsonb)`, [JSON.stringify({ ...good, temp_days: 15 })])).toMatch(/14 يوم/);
      expect(await fails(`select admin_set_manual_pay($1::jsonb)`, [JSON.stringify({ ...good, temp_days: '3; drop' })])).toMatch(/14 يوم/);
      expect(await fails(`select admin_set_manual_pay($1::jsonb)`, [JSON.stringify({ ...good, receipt_keep_days: 30 })])).toMatch(/90 يوم/);
      expect(await fails(`select admin_set_manual_pay($1::jsonb)`, [JSON.stringify({ ...good, msg_refused: 'x'.repeat(301) })])).toMatch(/300/);
      await db.query(`select admin_set_manual_pay($1::jsonb)`, [JSON.stringify(good)]);
      expect(await one(`select count(*)::int > 0 as logged from platform_audit_log where target_table = 'app_settings' and target_id = 'manual_pay'`)).toEqual({ logged: true });
      // the owner sees the instructions and the days; never the messages or the retention
      await as(P4);
      const t = (await one<{ s: { targets: Record<string, unknown> } }>(`select plan_status($1) as s`, [shop4]))!.s.targets;
      expect(t).toMatchObject({ instructions: good.instructions, temp_days: 3 });
      expect(JSON.stringify(t)).not.toMatch(/msg_|receipt_keep/);
      // a locked shop sending proof gets the configured days, once
      await db.query(`update subscriptions set status = 'active', trial_ends_at = null, period_end = now() - interval '30 days', temp_used_at = null, temp_until = null where shop_id = $1`, [shop4]);
      const o = (await one<{ o: { id: string } }>(`select plan_order($1, 'pro', 'month', 'vodafone_cash', '') as o`, [shop4]))!.o;
      await db.query(`select submit_subscription_transfer($1, '01055557777', null, 'image/png', 'iVBORw0KGgoAAAAG')`, [o.id]);
      const days = (await one<{ d: number }>(`select extract(epoch from temp_until - now()) / 86400 as d from subscriptions where shop_id = $1`, [shop4]))!.d;
      expect(Number(days)).toBeGreaterThan(2.9);
      expect(Number(days)).toBeLessThan(3.01);
      expect(await note('المحل اتفتح مؤقتًا 3 أيام')).toMatch(/3 أيام/);
      // refused with no reason: the team's text; confirmed: the team's text
      await as(ADMIN);
      await db.query(`select admin_confirm_payment($1, false, '')`, [o.id]);
      expect(await note('الدفعة ما اتأكدتش')).toBe(good.msg_refused);
      await as(P4);
      const o2 = (await one<{ o: { id: string } }>(`select plan_order($1, 'pro', 'month', 'vodafone_cash', '') as o`, [shop4]))!.o;
      await db.query(`select submit_subscription_transfer($1, '01055557777', null, 'image/png', 'iVBORw0KGgoAAAAH')`, [o2.id]);
      await as(ADMIN);
      await db.query(`select admin_confirm_payment($1, true)`, [o2.id]);
      expect(await note('اتدفع الاشتراك')).toBe(good.msg_confirmed);
      // retention: an old settled order loses its picture, keeps its fingerprint; a pending one is never touched
      await db.query(`update invoices set settled_at = now() - interval '121 days' where id = $1`, [o.id]);
      await as(P4);
      const o3 = (await one<{ o: { id: string } }>(`select plan_order($1, 'pro', 'month', 'vodafone_cash', '') as o`, [shop4]))!.o;
      await db.query(`select submit_subscription_transfer($1, '01055557777', null, 'image/png', 'iVBORw0KGgoAAAAI')`, [o3.id]);
      await db.query(`update invoices set created_at = now() - interval '400 days', submitted_at = now() - interval '400 days' where id = $1`, [o3.id]);
      await as(null);
      expect((await one<{ h: { transfer_pictures: number } }>(`select housekeeping() as h`))!.h.transfer_pictures).toBeGreaterThanOrEqual(1);
      expect(await one(`select image is null as gone, sha256 is not null as kept, erased_at is not null as dated from subscription_transfer_receipts where invoice_id = $1`, [o.id]))
        .toEqual({ gone: true, kept: true, dated: true });
      expect(await one(`select image is not null as kept from subscription_transfer_receipts where invoice_id = $1`, [o2.id])).toEqual({ kept: true });
      expect(await one(`select image is not null as kept from subscription_transfer_receipts where invoice_id = $1`, [o3.id])).toEqual({ kept: true });
      await as(ADMIN);
      expect((await one<{ r: Record<string, unknown> }>(`select admin_subscription_receipt($1) as r`, [o.id]))!.r).toMatchObject({ mime: 'image/png' });
      expect((await one<{ r: Record<string, unknown> }>(`select admin_subscription_receipt($1) as r`, [o.id]))!.r.image).toBeUndefined();
      expect(await one(`select has_function_privilege('authenticated', 'manual_pay_cfg()', 'execute') a,
        has_function_privilege('authenticated', 'transfer_receipts_purge()', 'execute') b,
        has_function_privilege('anon', 'admin_set_manual_pay(jsonb)', 'execute') c`)).toEqual({ a: false, b: false, c: false });
    } finally {
      await db.query(`delete from app_settings where key = 'manual_pay'`);
      await as(null);
    }
  });

  it('plan end reminders at 7, 3 and 1 days, each once; a late one sends only the nearest (R19.6)', async () => {
    const n = async () => (await one<{ n: number }>(`select count(*)::int as n from notifications where shop_id = $1 and title like '%قرب يخلص%'`, [shopT]))!.n;
    await db.query(`delete from invoices where shop_id = $1 and status = 'pending'`, [shopT]);
    await db.query(`update subscriptions set status = 'active', period_end = now() + interval '2 days' where shop_id = $1`, [shopT]);
    const before = await n();
    await db.query(`select plan_end_reminders_tick()`);
    expect(await n()).toBe(before + 1);   // 2 days left: only the 3-day one, not the 7-day one too
    await db.query(`select plan_end_reminders_tick()`);
    expect(await n()).toBe(before + 1);   // once
    await db.query(`update subscription_reminders set sent_at = sent_at where shop_id = $1`, [shopT]);
    await db.query(`update subscriptions set period_end = period_end - interval '1 day 12 hours' where shop_id = $1`, [shopT]);
    await db.query(`select plan_end_reminders_tick()`);
    expect(await n()).toBe(before + 2);   // a new end date: a new series (the 1-day one)
    expect(await one(`select body like '%يوم واحد%' as last from notifications where shop_id = $1 order by created_at desc, id desc limit 1`, [shopT])).toEqual({ last: true });
  });

  it('grace reminders: one when the paid period ends, one on the last grace day, each once (SUBSCRIPTION_V2_PLAN 08)', async () => {
    const kept = (await one<{ p: string }>(`select period_end::text as p from subscriptions where shop_id = $1`, [shopT]))!.p;
    const n = async () => (await one<{ n: number }>(`select count(*)::int as n from notifications where shop_id = $1 and title in ('الاشتراك خلص', 'المحل هيختفي بكرة')`, [shopT]))!.n;
    const last = async () => (await one<{ t: string }>(`select title as t from notifications where shop_id = $1 order by created_at desc, id desc limit 1`, [shopT]))!.t;
    try {
      await db.query(`update subscriptions set status = 'active', period_end = now() - interval '1 day' where shop_id = $1`, [shopT]);
      expect(await one(`select sub_state($1) as s`, [shopT])).toEqual({ s: 'grace' });
      const before = await n();
      await db.query(`select plan_end_reminders_tick()`);
      expect(await n()).toBe(before + 1);
      expect(await last()).toBe('الاشتراك خلص');
      await db.query(`select plan_end_reminders_tick()`);
      expect(await n()).toBe(before + 1);   // once
      // last grace day of a later period: only the 1-day notice, not the 7-day one too
      await db.query(`update subscriptions set period_end = now() - interval '6 days 12 hours' where shop_id = $1`, [shopT]);
      await db.query(`select plan_end_reminders_tick()`);
      expect(await n()).toBe(before + 2);
      expect(await last()).toBe('المحل هيختفي بكرة');
      // ended past grace: nothing
      await db.query(`update subscriptions set period_end = now() - interval '8 days' where shop_id = $1`, [shopT]);
      await db.query(`select plan_end_reminders_tick()`);
      expect(await n()).toBe(before + 2);
    } finally {
      await db.query(`update subscriptions set period_end = $2::timestamptz where shop_id = $1`, [shopT, kept]);
    }
  });

  it('each shop sets its booking window; the slots and the booking follow it (R10.4)', async () => {
    expect((await one<{ w: unknown }>(`select shop_book_window($1) as w`, [shopT]))!.w).toEqual({ lead_min: 30, ahead_days: 14 });
    await as(MG);
    expect(await fails(`select shop_set_book_window($1, 60, 3)`, [shopT])).toMatch(/صاحب المحل|مسموح/);
    await as(PT);
    expect(await fails(`select shop_set_book_window($1, 5, 3)`, [shopT])).toMatch(/ربع ساعة/);
    expect(await fails(`select shop_set_book_window($1, 60, 90)`, [shopT])).toMatch(/٦٠ يوم/);
    await db.query(`select shop_set_book_window($1, 60, 3)`, [shopT]);
    const day = (n: number) => `(now() at time zone 'Africa/Cairo')::date + ${n}`;
    const far = (await one<{ s: unknown[] }>(`select shop_slots($1, ${day(5)}) as s`, [shopT]))!.s;
    expect(far).toEqual([]);   // 5 days ahead: past the shop's 3
    await db.query(`select shop_set_book_window($1, 30, 14)`, [shopT]);
  });

  it('split payment: parts must add up to the total; each part lands in its own account (R14.7)', async () => {
    await as(PT);
    const hair = `'[{"kind":"service","key":"hair"}]'::jsonb`;
    expect(await fails(`select pos_sell($1, 'split-bad-01', ${hair}, 0, 'split', null, '', null, null, null, '', '', '[{"method":"cash","amount":50},{"method":"card","amount":20}]'::jsonb)`, [shopT])).toMatch(/مجموع الأجزاء/);
    expect(await fails(`select pos_sell($1, 'split-bad-02', ${hair}, 0, 'split', null, '', null, null, null, '', '', '[{"method":"credit","amount":40},{"method":"card","amount":40}]'::jsonb)`, [shopT])).toMatch(/طريقة دفع/);
    const r = (await one<{ r: { id: string; pay_method: string; total: number } }>(
      `select pos_sell($1, 'split-good-01', ${hair}, 0, 'split', null, '', null, null, null, '', '', '[{"method":"cash","amount":50},{"method":"card","amount":30}]'::jsonb) as r`, [shopT]))!.r;
    expect(r).toMatchObject({ pay_method: 'split', total: 80 });
    const rows = (await one<{ a: { amount: number; kind: string }[] }>(
      `select jsonb_agg(jsonb_build_object('amount', l.amount::int, 'kind', a.kind) order by l.amount) as a from acc_ledger l join acc_accounts a on a.id = l.to_account where l.receipt_id = $1`, [r.id]))!.a;
    expect(rows.map((x) => x.amount)).toEqual([30, 50]);
    expect(rows.find((x) => x.amount === 50)!.kind).toBe('cash');
  });

  it('credit (آجل): off until the owner sets a limit; customer required; collected in full once (R14.8)', async () => {
    await as(PT);
    const hair = `'[{"kind":"service","key":"hair"}]'::jsonb`;
    expect(await fails(`select pos_sell($1, 'credit-off-01', ${hair}, 0, 'credit', null, 'سعيد', '01097149999')`, [shopT])).toMatch(/مقفول/);
    await as(MG);
    expect(await fails(`select acc_set_credit_limit($1, 100)`, [shopT])).toMatch(/صاحب المحل|مسموح/);
    await as(PT);
    await db.query(`select acc_set_credit_limit($1, 100)`, [shopT]);
    expect(await fails(`select pos_sell($1, 'credit-anon-1', ${hair}, 0, 'credit')`, [shopT])).toMatch(/زبون متسجل/);
    const r = (await one<{ r: { id: string; total: number } }>(`select pos_sell($1, 'credit-ok-001', ${hair}, 0, 'credit', null, 'سعيد', '01097149999') as r`, [shopT]))!.r;
    expect(r.total).toBe(80);
    expect(await one(`select count(*)::int as n from acc_ledger where receipt_id = $1`, [r.id])).toEqual({ n: 0 });   // no money yet
    const e = await fails(`select pos_sell($1, 'credit-over-01', ${hair}, 0, 'credit', null, 'سعيد', '01097149999')`, [shopT]);
    expect(e).toMatch(/عليه 80/);
    const debts = (await one<{ d: { total: number; customers: { owed: number }[] } }>(`select shop_debts($1) as d`, [shopT]))!.d;
    expect(debts.total).toBe(80);
    expect(debts.customers[0].owed).toBe(80);
    await db.query(`select pos_collect($1, 'cash')`, [r.id]);
    await db.query(`select pos_collect($1, 'cash')`, [r.id]);   // twice: once
    expect(await one(`select count(*)::int as n, sum(amount)::int as s from acc_ledger where receipt_id = $1 and voided_at is null`, [r.id])).toEqual({ n: 1, s: 80 });
    expect((await one<{ d: { total: number } }>(`select shop_debts($1) as d`, [shopT]))!.d.total).toBe(0);
    await db.query(`select acc_set_credit_limit($1, 0)`, [shopT]);
  });

  it('manual service cost: owner only, private, counted in the profit summary (R13.6)', async () => {
    await as(PT);
    const day = `(now() at time zone 'Africa/Cairo')::date`;
    type Sm = { sales: number; cogs: number; goods_cost: number; services_cost: number; gross: number; net: number };
    const summary = async () => (await one<{ s: Sm }>(`select acc_report($1, ${day}, ${day}) -> 'summary' as s`, [shopT]))!.s;
    await db.query(`select shop_service_cost_set($1, 'hair', 12)`, [shopT]);
    expect((await one<{ c: Record<string, number> }>(`select shop_service_costs_get($1) as c`, [shopT]))!.c).toEqual({ hair: 12 });
    expect(await fails(`select shop_service_cost_set($1, 'hair', -1)`, [shopT])).toMatch(/التكلفة من 0/);
    expect(await fails(`select shop_service_cost_set($1, 'no-such-service', 5)`, [shopT])).toMatch(/مش موجودة/);
    await as(MG);
    expect(await fails(`select shop_service_cost_set($1, 'hair', 1)`, [shopT])).toMatch(/صاحب المحل|مسموح/);
    expect(await fails(`select shop_service_costs_get($1)`, [shopT])).toMatch(/صاحب المحل|مسموح/);
    await as(PT);   // even the owner reads the table only through the function: no browser policy
    await db.exec('set role app_user');
    try { expect((await db.query(`select cost from shop_service_costs where shop_id = $1`, [shopT])).rows.length).toBe(0); }
    finally { await db.exec('reset role'); }
    try {
      const before = await summary();   // the current cost counts for the whole period, earlier sales included
      await db.query(`select pos_sell($1, 'svc-cost-0001', '[{"kind":"service","key":"hair","qty":2}]'::jsonb)`, [shopT]);
      const after = await summary();
      expect(after.services_cost - before.services_cost).toBe(24);
      expect(after.cogs).toBe(after.goods_cost + after.services_cost);
      expect(after.gross).toBe(after.sales - after.cogs);
    } finally {
      await db.query(`select shop_service_cost_set($1, 'hair', null)`, [shopT]);
    }
    expect((await one<{ c: Record<string, number> }>(`select shop_service_costs_get($1) as c`, [shopT]))!.c).toEqual({});
  });

  it('the customer file shows what the customer owes; collected or voided credit drops out (R13.2)', async () => {
    await as(PT);
    const hair = `'[{"kind":"service","key":"hair"}]'::jsonb`;
    await db.query(`select acc_set_credit_limit($1, 1000)`, [shopT]);
    try {
      const a = (await one<{ r: { id: string; customer_id: string } }>(`select pos_sell($1, 'file-debt-001', ${hair}, 0, 'credit', null, 'مديون', '01097147777') as r`, [shopT]))!.r;
      const b = (await one<{ r: { id: string } }>(`select pos_sell($1, 'file-debt-002', ${hair}, 0, 'credit', null, 'مديون', '01097147777') as r`, [shopT]))!.r;
      await db.query(`select pos_sell($1, 'file-debt-003', ${hair}, 0, 'cash', null, 'مديون', '01097147777')`, [shopT]);
      type Debt = { owed: number; invoices: { id: string; total: number }[] };
      const debt = async () => (await one<{ g: { debt: Debt } }>(`select shop_customer_get($1) as g`, [a.customer_id]))!.g.debt;
      expect(await debt()).toMatchObject({ owed: 160, invoices: [{ id: a.id, total: 80 }, { id: b.id, total: 80 }] });
      await db.query(`select pos_collect($1, 'cash')`, [a.id]);
      expect(await debt()).toMatchObject({ owed: 80, invoices: [{ id: b.id }] });
      await db.query(`select pos_collect($1, 'wallet')`, [b.id]);
      expect(await debt()).toEqual({ owed: 0, invoices: [] });
    } finally {
      await db.query(`select acc_set_credit_limit($1, 0)`, [shopT]);
    }
  });

  it('credit paid in parts: only what is left is owed; the last part closes it; no edit after a part (decision 37)', async () => {
    await as(PT);
    const hair = `'[{"kind":"service","key":"hair"}]'::jsonb`;
    const day = `(now() at time zone 'Africa/Cairo')::date`;
    await db.query(`select acc_set_credit_limit($1, 1000)`, [shopT]);
    try {
      const sales0 = (await one<{ s: number }>(`select (home_period_numbers($1, ${day}, ${day}, true) ->> 'sales')::int as s`, [shopT]))!.s;
      const r = (await one<{ r: { id: string; customer_id: string; total: number } }>(`select pos_sell($1, 'part-debt-001', ${hair}, 0, 'credit', null, 'جزئي', '01097146666') as r`, [shopT]))!.r;
      expect(r.total).toBe(80);
      expect(await fails(`select pos_collect($1, 'cash', 0)`, [r.id])).toMatch(/من 1 لـ 80/);
      expect(await fails(`select pos_collect($1, 'cash', 81)`, [r.id])).toMatch(/من 1 لـ 80/);
      const p1 = (await one<{ r: { credit_paid: number; credit_paid_at: string | null } }>(`select pos_collect($1, 'cash', 30) as r`, [r.id]))!.r;
      expect(p1).toMatchObject({ credit_paid: 30, credit_paid_at: null });
      type Inv = { id: string; total: number; paid: number; left: number; payments: { amount: number; method: string }[] };
      const mine = async () => (await one<{ d: { customers: { id: string; owed: number; invoices: Inv[] }[] } }>(`select shop_debts($1) as d`, [shopT]))!.d
        .customers.find((c) => c.id === r.customer_id);
      expect(await mine()).toMatchObject({ owed: 50, invoices: [{ id: r.id, total: 80, paid: 30, left: 50, payments: [{ amount: 30, method: 'cash' }] }] });
      expect((await one<{ g: { debt: { owed: number } } }>(`select shop_customer_get($1) as g`, [r.customer_id]))!.g.debt.owed).toBe(50);
      expect((await one<{ d: number }>(`select (home_period_numbers($1, ${day}, ${day}, true) ->> 'debts')::int as d`, [shopT]))!.d).toBeGreaterThanOrEqual(50);
      // the limit counts what is left: 1000 - 50 owed leaves room for 950, not 920
      expect(await fails(`select pos_edit($1, 'part-debt-ed1', ${hair}, 0, 'cash', 'غلط')`, [r.id])).toMatch(/اندفع منه جزء/);
      expect(await fails(`select pos_collect($1, 'wallet', 51)`, [r.id])).toMatch(/من 1 لـ 50/);
      const p2 = (await one<{ r: { credit_paid: number; credit_paid_at: string | null; credit_paid_method: string } }>(`select pos_collect($1, 'wallet') as r`, [r.id]))!.r;
      expect(p2.credit_paid).toBe(80);
      expect(p2.credit_paid_at).not.toBeNull();
      expect(p2.credit_paid_method).toBe('wallet');
      expect(await mine()).toBeUndefined();
      expect(await one(`select count(*)::int as n, sum(amount)::int as s from acc_ledger where receipt_id = $1 and voided_at is null`, [r.id])).toEqual({ n: 2, s: 80 });
      // the payments are not new sales: the day's sales grew by the invoice once
      expect((await one<{ s: number }>(`select (home_period_numbers($1, ${day}, ${day}, true) ->> 'sales')::int as s`, [shopT]))!.s - sales0).toBe(80);
      // the payments table is private: the browser roles read nothing
      await db.exec('set role app_user');
      try { expect((await db.query(`select amount from receipt_credit_payments where receipt_id = $1`, [r.id])).rows.length).toBe(0); }
      finally { await db.exec('reset role'); }
    } finally {
      await db.query(`select acc_set_credit_limit($1, 0)`, [shopT]);
    }
  });

  it('quick sale by amount: one «بيع سريع» line on pos_sell, money in the picked account (decision 18)', async () => {
    await as(PT);
    const line = (price: string) => `'[{"kind":"custom","name":"بيع سريع","price":${price},"qty":1}]'::jsonb`;
    expect(await fails(`select pos_sell($1, 'quick-sale-bad1', ${line('"12a"')}, 0, 'card')`, [shopT])).toMatch(/السعر/);
    expect(await fails(`select pos_sell($1, 'quick-sale-bad2', ${line('100001')}, 0, 'card')`, [shopT])).toMatch(/السعر/);
    const r = (await one<{ r: { id: string; total: number; pay_method: string; items: { kind: string; name: string }[] } }>(
      `select pos_sell($1, 'quick-sale-0001', ${line('150')}, 0, 'card') as r`, [shopT]))!.r;
    expect(r).toMatchObject({ total: 150, pay_method: 'card', items: [{ kind: 'custom', name: 'بيع سريع' }] });
    expect(await one(`select l.amount::int as a, a.kind from acc_ledger l join acc_accounts a on a.id = l.to_account where l.receipt_id = $1`, [r.id]))
      .toEqual({ a: 150, kind: 'bank' });
    const again = (await one<{ r: { id: string; repeat: boolean } }>(`select pos_sell($1, 'quick-sale-0001', ${line('150')}, 0, 'card') as r`, [shopT]))!.r;
    expect(again).toMatchObject({ id: r.id, repeat: true });   // a double tap makes one invoice
  });

  it('returns: partial, restock only good items, never more than sold, refund leaves the account; void rules (R15.7)', async () => {
    await as(PT);
    const gel = (await one<{ i: { id: string } }>(`select shop_item_save($1, null, 'product', 'جل', 60, p_opening_stock => 5) as i`, [shopT]))!.i.id;
    const stock = async () => (await one<{ s: number }>(`select stock as s from shop_items where id = $1`, [gel]))!.s;
    const lines = `jsonb_build_array(jsonb_build_object('kind','service','key','hair'), jsonb_build_object('kind','product','item_id',$2::text,'qty',3))`;
    const sale = (await one<{ r: { id: string; total: number; no: number } }>(`select pos_sell($1, 'ret-sale-0001', ${lines}, 26, 'cash') as r`, [shopT, gel]))!.r;
    expect(sale.total).toBe(234);   // 80 + 180 - 26 (10 %)
    expect(await stock()).toBe(2);
    expect(await fails(`select pos_return($1, '[{"i":1,"qty":1,"restock":true}]'::jsonb, 'cash', '')`, [sale.id])).toMatch(/سبب/);
    const ret = (await one<{ r: { id: string; kind: string; total: number; return_of: string } }>(
      `select pos_return($1, '[{"i":1,"qty":2,"restock":true}]'::jsonb, 'cash', 'مقاس غلط') as r`, [sale.id]))!.r;
    expect(ret).toMatchObject({ kind: 'return', total: -108, return_of: sale.id, source_kind: 'direct' });   // 2 × 60, less 10 %
    expect(await stock()).toBe(4);
    expect(await one(`select kind, amount::int as a from acc_ledger where receipt_id = $1`, [ret.id])).toEqual({ kind: 'refund', a: 108 });
    // the last one is damaged: refunded, not restocked; a 4th can't come back
    await db.query(`select pos_return($1, '[{"i":1,"qty":1,"restock":false}]'::jsonb, 'cash', 'مكسور')`, [sale.id]);
    expect(await stock()).toBe(4);
    expect(await fails(`select pos_return($1, '[{"i":1,"qty":1,"restock":true}]'::jsonb, 'cash', 'تاني')`, [sale.id])).toMatch(/اترجع منه 3/);
    // the sale has live returns: it can't be voided; voiding a return takes its stock back out
    expect(await fails(`select pos_void($1, 'x')`, [sale.id])).toMatch(/عليها مرتجع/);
    await db.query(`select pos_void($1, 'غلطة')`, [ret.id]);
    expect(await stock()).toBe(2);
    expect(await one(`select count(*)::int as n from acc_ledger where receipt_id = $1 and voided_at is null`, [ret.id])).toEqual({ n: 0 });
  });

  it('editing an invoice voids the original with the reason and links the corrected one (R15.6)', async () => {
    await as(PT);
    const hair = `'[{"kind":"service","key":"hair"}]'::jsonb`;
    const a = (await one<{ r: { id: string; no: number } }>(`select pos_sell($1, 'edit-sale-0001', ${hair}, 0, 'cash') as r`, [shopT]))!.r;
    expect(await fails(`select pos_edit($1, 'edit-new-00001', ${hair}, 10, 'cash', '')`, [a.id])).toMatch(/سبب/);
    const b = (await one<{ r: { id: string; total: number; replaces: string; replaces_no: number } }>(
      `select pos_edit($1, 'edit-new-00001', ${hair}, 10, 'card', 'نسيت الخصم') as r`, [a.id]))!.r;
    expect(b).toMatchObject({ total: 70, replaces: a.id, replaces_no: a.no });
    expect(await one(`select void_reason from receipts where id = $1`, [a.id])).toEqual({ void_reason: 'تعديل: نسيت الخصم' });
    expect(await one(`select count(*)::int as n from acc_ledger where receipt_id = $1 and voided_at is null`, [a.id])).toEqual({ n: 0 });
    // a barber can't change yesterday's invoice
    await db.query(`update receipts set created_at = now() - interval '2 days' where id = $1`, [b.id]);
    const c = (await one<{ id: string }>(`select shop_team_add($1, 'حلاق الوردية') as id`, [shopT]))!.id;
    const BB = '00000000-0000-0000-0000-0000000b0904';
    await db.query('insert into auth.users (id) values ($1)', [BB]);
    await as(BB); await one(`select ensure_profile('حلاق', '01097140004')`);
    await as(PT); await db.query(`update chairs set profile_id = $1 where id = $2`, [BB, c]);
    await as(BB);
    expect(await fails(`select pos_return($1, '[{"i":0,"qty":1,"restock":false}]'::jsonb, 'cash', 'زعلان')`, [b.id])).toMatch(/يوم فات/);
    await as(PT);
    await db.query(`update chairs set profile_id = null where id = $1`, [c]);
  });

  it('sale lines: own price (owner / manager, logged), line discount, free with a reason, worker, staff cap, promo code (R14.3–R14.5)', async () => {
    const BB = '00000000-0000-0000-0000-0000000b0904';
    await as(PT);
    const c = (await one<{ id: string }>(`select id from chairs where shop_id = $1 and barber_name = 'حلاق الوردية'`, [shopT]))!.id;
    await db.query(`update chairs set profile_id = $1 where id = $2`, [BB, c]);
    const L = (x: unknown[]) => JSON.stringify(x);
    // a barber can't change the price; the owner can, and it is logged
    await as(BB);
    expect(await fails(`select pos_sell($1, 'line-bb-00001', $2::jsonb)`, [shopT, L([{ kind: 'service', key: 'hair', price: 50 }])])).toMatch(/صاحب المحل أو المدير/);
    await as(PT);
    const a = (await one<{ r: { id: string; total: number; items: { price: number; list_price: number; worker: string }[] } }>(
      `select pos_sell($1, 'line-own-0001', $2::jsonb) as r`, [shopT, L([{ kind: 'service', key: 'hair', price: 50, worker: 'حلاق الوردية' }])]))!.r;
    expect(a.total).toBe(50);
    expect(a.items[0]).toMatchObject({ price: 50, list_price: 80, worker: 'حلاق الوردية' });
    expect(await one(`select count(*)::int as n from audit_log where action = 'receipt.price' and entity_id = $1`, [a.id])).toEqual({ n: 1 });
    expect(await fails(`select pos_sell($1, 'line-wk-00001', $2::jsonb)`, [shopT, L([{ kind: 'service', key: 'hair', worker: 'مش موجود' }])])).toMatch(/مش في المحل/);
    // a line discount; a line given away needs a reason
    const b = (await one<{ r: { total: number; discount: number } }>(`select pos_sell($1, 'line-disc-001', $2::jsonb, 5) as r`, [shopT, L([{ kind: 'service', key: 'hair', disc: 20 }])]))!.r;
    expect(b).toMatchObject({ total: 55, discount: 25 });
    expect(await fails(`select pos_sell($1, 'line-free-001', $2::jsonb)`, [shopT, L([{ kind: 'service', key: 'hair', disc: 80 }])])).toMatch(/ببلاش/);
    expect(await fails(`select pos_sell($1, 'line-free-001', $2::jsonb)`, [shopT, L([{ kind: 'service', key: 'hair', disc: 80, free_reason: 'زبون قديم' }])])).toBeNull();
    // the staff cap: 10 % for the barber; the owner isn't capped
    await db.query(`select acc_set_discount_limit($1, 10)`, [shopT]);
    await as(BB);
    expect(await fails(`select pos_sell($1, 'line-cap-0001', $2::jsonb, 20)`, [shopT, L([{ kind: 'service', key: 'hair' }])])).toMatch(/أقصى خصم/);
    expect(await fails(`select pos_sell($1, 'line-cap-0002', $2::jsonb, 8)`, [shopT, L([{ kind: 'service', key: 'hair' }])])).toBeNull();
    // a promo code: once, then used up; it isn't capped
    await as(PT);
    await db.query(`select shop_promo_save($1, 'eid20', 'pct', 20, now() + interval '3 days', 1)`, [shopT]);
    await as(BB);
    const p = (await one<{ r: { total: number; promo: string } }>(`select pos_sell($1, 'line-promo-01', $2::jsonb, p_promo => 'EID20') as r`, [shopT, L([{ kind: 'service', key: 'hair' }])]))!.r;
    expect(p).toMatchObject({ total: 64, promo: 'EID20' });
    expect(await fails(`select pos_sell($1, 'line-promo-02', $2::jsonb, p_promo => 'EID20')`, [shopT, L([{ kind: 'service', key: 'hair' }])])).toMatch(/مش شغال/);
    await as(PT);
    await db.query(`select acc_set_discount_limit($1, 100)`, [shopT]);
    await db.query(`update chairs set profile_id = null where id = $1`, [c]);
  });

  it('tips stay out of revenue; a named account takes the money; one number sequence per business (R14.6, R14.9, R15.1)', async () => {
    await as(PT);
    const L = (x: unknown[]) => JSON.stringify(x);
    const bank = (await one<{ id: string }>(`insert into acc_accounts (shop_id, name, kind) values ($1, 'بنك مصر', 'bank') returning id`, [shopT]))!.id;
    const r = (await one<{ r: { id: string; total: number; tip: number; pay_label: string; no: number } }>(
      `select pos_sell($1, 'tip-acc-00001', $2::jsonb, 0, 'other', p_tip => 15, p_account => $3) as r`, [shopT, L([{ kind: 'service', key: 'hair' }]), bank]))!.r;
    expect(r).toMatchObject({ total: 80, tip: 15, pay_label: 'بنك مصر' });
    expect(await one(`select coalesce(sum(amount), 0)::int as s from acc_ledger where to_account = $1 and receipt_id = $2 and voided_at is null`, [bank, r.id])).toEqual({ s: 95 });
    expect(await one(`select kind from acc_ledger where receipt_id = $1 and kind = 'tip'`, [r.id])).toEqual({ kind: 'tip' });
    // a second shop of the same owner continues the same numbers
    const shop2 = (await one<{ id: string }>(`select register_owner('تامر', '01097140001', 'صالون تامر ٢', 'الدقي', 30.07, 31.25, '', array['تامر'], '{"hair":80}'::jsonb) as id`))!.id;
    await as(ADMIN); await db.query(`select admin_set_verified($1, true)`, [shop2]);
    await db.query(`update subscriptions set status = 'active', plan = 'pro', period_end = now() + interval '30 days' where shop_id = $1`, [shop2]);
    await as(PT);
    const r2 = (await one<{ r: { no: number } }>(`select pos_sell($1, 'tip-acc-00002', $2::jsonb) as r`, [shop2, L([{ kind: 'service', key: 'hair' }])]))!.r;
    expect(r2.no).toBe(r.no + 1);
  });

  it('closed periods: nothing in them changes; reopening needs a reason; both are logged (R16.6)', async () => {
    await as(PT);
    const L = (x: unknown[]) => JSON.stringify(x);
    const r = (await one<{ r: { id: string } }>(`select pos_sell($1, 'period-0000001', $2::jsonb) as r`, [shopT, L([{ kind: 'service', key: 'hair' }])]))!.r;
    await db.query(`update receipts set created_at = now() - interval '3 days' where id = $1`, [r.id]);
    expect(await fails(`select acc_close_period($1, (now() at time zone 'Africa/Cairo')::date)`, [shopT])).toMatch(/إمبارح/);
    await db.query(`select acc_close_period($1, (now() at time zone 'Africa/Cairo')::date - 1, 'نوفمبر')`, [shopT]);
    expect(await fails(`select pos_void($1, 'x')`, [r.id])).toMatch(/اتقفلت/);
    expect(await fails(`select acc_expense_add($1, 'rent', 100, null, '', (now() at time zone 'Africa/Cairo')::date - 2)`, [shopT])).toMatch(/اتقفلت/);
    expect(await fails(`select acc_reopen_period($1, '')`, [shopT])).toMatch(/سبب/);
    await db.query(`select acc_reopen_period($1, 'غلطة في فاتورة')`, [shopT]);
    expect(await fails(`select pos_void($1, 'x')`, [r.id])).toBeNull();
    expect(await one(`select count(*)::int as n from audit_log where shop_id = $1 and action in ('period.close', 'period.reopen')`, [shopT])).toEqual({ n: 2 });
  });

  it('print log, receipt settings, recurring expense review, barcode and the profit summary (R15.2–R15.4, R16.2, R16.3, R14.2)', async () => {
    await as(PT);
    const L = (x: unknown[]) => JSON.stringify(x);
    const r = (await one<{ r: { id: string } }>(`select pos_sell($1, 'print-0000001', $2::jsonb) as r`, [shopT, L([{ kind: 'service', key: 'hair' }])]))!.r;
    await db.query(`select pos_print_log($1)`, [r.id]);
    expect(await one(`select pos_print_log($1, 'pdf') as n`, [r.id])).toEqual({ n: 2 });
    expect(await fails(`select acc_receipt_set($1, 'سجل 1', 'شارع التحرير', 'نورتنا', 'b5')`, [shopT])).toMatch(/مقاس/);
    const st = (await one<{ s: Record<string, unknown> }>(`select acc_receipt_set($1, 'سجل 1', 'شارع التحرير', 'نورتنا', '58') as s`, [shopT]))!.s;
    expect(st).toMatchObject({ receipt_address: 'شارع التحرير', receipt_footer: 'نورتنا', paper: '58' });
    // a recurring expense waits for review
    await db.query(`insert into acc_recurring (shop_id, category, amount, day, created_by) values ($1, 'rent', 3000, 1, $2)`, [shopT, PT]);
    await db.query(`select acc_run_recurring($1)`, [shopT]);
    const e = (await one<{ id: string; review_pending: boolean }>(`select id, review_pending from shop_expenses where shop_id = $1 and recurring_id is not null`, [shopT]))!;
    expect(e.review_pending).toBe(true);
    await db.query(`select acc_expense_review($1, 3200)`, [e.id]);
    expect(await one(`select amount, review_pending from shop_expenses where id = $1`, [e.id])).toEqual({ amount: 3200, review_pending: false });
    // barcode
    const gel = (await one<{ i: { id: string } }>(`select shop_item_save($1, null, 'product', 'جل بالباركود', 40, p_cost => 25, p_opening_stock => 4) as i`, [shopT]))!.i.id;
    await db.query(`select shop_item_set_barcode($1, '6221234567890')`, [gel]);
    expect((await one<{ i: { id: string } }>(`select shop_item_by_barcode($1, '6221234567890') as i`, [shopT]))!.i.id).toBe(gel);
    await db.query(`select pos_sell($1, 'print-0000002', $2::jsonb)`, [shopT, L([{ kind: 'product', item_id: gel, qty: 2 }])]);
    const day = `(now() at time zone 'Africa/Cairo')::date`;
    const sm = (await one<{ s: { sales: number; cogs: number; gross: number; net: number; debts: number } }>(`select acc_report($1, ${day}, ${day}) -> 'summary' as s`, [shopT]))!.s;
    expect(sm.cogs).toBeGreaterThanOrEqual(50);
    expect(sm.gross).toBe(sm.sales - sm.cogs);
  });

  it('catalog saves include the barcode and opening stock in one retryable transaction (R18.3)', async () => {
    await as(PT);
    const save = (code: string, pack: number, request: string, id: string | null = null) =>
      db.query<{ item: { id: string; barcode: string; pack_size: number; unit_name: string; stock: number } }>(
        `select shop_catalog_save($1,$2,'product','شامبو عبوات',45,20,'','',null,true,2,true,4,$3,'زجاجة',$4,$5) as item`,
        [shopT, id, code, pack, request]);
    const key = '00000000-0000-0000-0000-0000f0110001';
    const retry = '00000000-0000-0000-0000-0000f0110002';
    const item = (await save('0012ABC', 12, key)).rows[0].item;
    expect(item).toMatchObject({ barcode: '0012ABC', pack_size: 12, unit_name: 'زجاجة', stock: 4 });
    expect((await save('0012ABC', 12, key)).rows[0].item.id).toBe(item.id);
    await expect(save('0012ABC', 12, retry)).rejects.toThrow(/باركود/);
    await expect(save('0123DEF', 0, retry)).rejects.toThrow(/وحدة/);
    expect(await one(`select count(*)::int as n from shop_items where shop_id=$1 and name='شامبو عبوات'`, [shopT])).toEqual({ n: 1 });
    expect(await one(`select count(*)::int as n from stock_moves where item_id=$1`, [item.id])).toEqual({ n: 1 });
    await as(MG);
    await expect(save('0012ABC', 10, key, item.id)).rejects.toThrow(/صاحب المحل/);
  });

  it('packs convert under the item lock, damage and loss keep signed history, stale counts fail (R18.3–4)', async () => {
    await as(PT);
    const { id } = (await one<{ id: string }>(`select id from shop_items where shop_id=$1 and barcode='0012ABC'`, [shopT]))!;
    const entry = (action: string, qty: number, packs: boolean, stock: number, pack: number, seq: number) =>
      db.query<{ i: { stock: number } }>(`select shop_stock_entry($1,$2,$3,$4,$5,$6,$7) as i`,
        [id, action, qty, packs, stock, pack, '00000000-0000-0000-0000-' + String(seq).padStart(12, '0')]);
    expect((await entry('restock', 2, true, 4, 12, 1)).rows[0].i.stock).toBe(28);
    expect((await entry('restock', 2, true, 4, 12, 1)).rows[0].i.stock).toBe(28);
    await expect(entry('adjust', 3, false, 4, 12, 2)).rejects.toThrow(/اتغيّر/);
    await expect(entry('restock', 1, true, 28, 6, 2)).rejects.toThrow(/العبوة/);
    await expect(entry('loss', 3, true, 28, 12, 2)).rejects.toThrow(/المتاحة/);
    expect((await entry('damage', 1, true, 28, 12, 2)).rows[0].i.stock).toBe(16);
    expect((await entry('loss', 1, false, 16, 12, 3)).rows[0].i.stock).toBe(15);
    expect((await entry('adjust', 0, false, 15, 12, 4)).rows[0].i.stock).toBe(0);
    expect((await db.query(`select reason,delta from stock_moves where item_id=$1 and entry_request is not null order by entry_request`, [id])).rows)
      .toEqual([{ reason: 'restock', delta: 24 }, { reason: 'damage', delta: -12 }, { reason: 'loss', delta: -1 }, { reason: 'adjust', delta: -15 }]);
    await as(MG);
    await expect(entry('restock', 1, false, 0, 12, 5)).rejects.toThrow(/صاحب المحل/);
    expect(await one(`select has_function_privilege('anon','shop_stock_entry(uuid,text,int,boolean,int,int,uuid)','execute') as allowed`)).toEqual({ allowed: false });
  });

  it('variants keep distinct prices, stock and names on the actual POS receipt (R18.3)', async () => {
    await as(PT);
    const variant = (label: string, price: number, seq: number) =>
      db.query<{ i: { id: string; name: string; variant: string } }>(
        `select shop_catalog_save_variant($1,null,'product','زيت', $2,null,'','',null,true,2,true,4,null,'زجاجة',6,$3,$4) as i`,
        [shopT, price, '11000000-0000-0000-0000-' + String(seq).padStart(12, '0'), label]);
    const small = (await variant('صغير', 25, 1)).rows[0].i;
    const large = (await variant('كبير', 40, 2)).rows[0].i;
    expect(large.id).not.toBe(small.id);
    await expect(variant('  صغير  ', 30, 3)).rejects.toThrow(/متسجل/);
    expect((await variant('صغير', 25, 1)).rows[0].i.id).toBe(small.id);
    const sale = await one<{ r: { id: string; total: number } }>(
      `select pos_sell($1,'variant-sale-0001',$2::jsonb) as r`, [shopT, JSON.stringify([{ kind: 'product', item_id: small.id, qty: 2 }])]);
    expect(sale!.r.total).toBe(50);
    expect(await one(`select items->0->>'name' as name from receipts where id=$1`, [sale!.r.id])).toEqual({ name: 'زيت · صغير' });
    expect(await one(`select stock from shop_items where id=$1`, [large.id])).toEqual({ stock: 4 });
    expect(await one(`select stock from shop_items where id=$1`, [small.id])).toEqual({ stock: 2 });
  });

  it('phase 10 part 1: worker record and status, advance in instalments, tips per worker (R17.1, R17.6)', async () => {
    await as(PT);
    const c = (await one<{ id: string }>(`select id from chairs where shop_id = $1 and barber_name = 'حلاق الوردية'`, [shopT]))!.id;
    expect(await fails(`select acc_staff_profile_set($1, '0109', 'حلاق', null, 'B1', null, 'active')`, [c])).toMatch(/الموبايل/);
    const p = (await one<{ p: { status: string; code: string; job: string } }>(
      `select acc_staff_profile_set($1, '01097140009', 'حلاق أول', '2026-01-10', 'B1', null, 'leave') as p`, [c]))!.p;
    expect(p).toMatchObject({ status: 'leave', code: 'B1', job: 'حلاق أول' });
    const list = (await one<{ l: { chair_id: string; status: string }[] }>(`select acc_staff_profiles($1) as l`, [shopT]))!.l;
    expect(list.find((x) => x.chair_id === c)!.status).toBe('leave');
    await as(MG);
    expect(await fails(`select acc_staff_profiles($1)`, [shopT])).toMatch(/صاحب المحل|مسموح/);
    // an advance of 1000 over 3 months: paid now, then 333.33 + 333.33 + 333.34
    await as(PT);
    await db.query(`select acc_staff_advance_plan($1, 1000, 3)`, [c]);
    const ded = (await one<{ a: number[] }>(`select array_agg(amount::float order by month) as a from acc_staff_moves where chair_id = $1 and kind = 'deduction' and note like 'قسط%'`, [c]))!.a;
    expect(ded).toEqual([333.33, 333.33, 333.34]);
    expect(await one(`select count(*)::int as n from acc_staff_moves where chair_id = $1 and kind = 'advance'`, [c])).toEqual({ n: 1 });
    // tips by worker
    await db.query(`select pos_sell($1, 'tips-w-000001', '[{"kind":"service","key":"hair","worker":"حلاق الوردية"}]'::jsonb, 0, 'cash', p_tip => 25)`, [shopT]);
    const tips = (await one<{ t: Record<string, number> }>(`select acc_staff_tips($1, to_char(now() at time zone 'Africa/Cairo', 'YYYY-MM')) as t`, [shopT]))!.t;
    expect(Number(tips['حلاق الوردية'])).toBeGreaterThanOrEqual(25);
  });

  it('phase 10 part 2: pay versions from a month, daily pay, product %, tiers, split lines, unpaid credit earns nothing (R17.3, R17.4)', async () => {
    await as(PT);
    const c = (await one<{ id: string }>(`select id from chairs where shop_id = $1 and barber_name = 'حلاق الوردية'`, [shopT]))!.id;
    const c2 = (await one<{ id: string }>(`select shop_team_add($1, 'حلاق تاني') as id`, [shopT]))!.id;
    const mk = (await one<{ m: string }>(`select to_char(now() at time zone 'Africa/Cairo', 'YYYY-MM') as m`))!.m;
    expect(await fails(`select acc_staff_pay_set($1, '2020-01', '{}'::jsonb)`, [c])).toMatch(/شهر فات/);
    expect(await fails(`select acc_staff_pay_set($1, $2, '{"tiers":[{"from":500,"pct":20},{"from":100,"pct":30}]}'::jsonb)`, [c, mk])).toMatch(/الشرايح/);
    const st0 = async () => (await one<{ s: { salary: number; commission: number; sales: number; pay_type: string; days_worked: number } }>(`select acc_staff_statement($1, $2) as s`, [c, mk]))!.s;
    const before = await st0();
    // daily 100 / day + 50 % on services, 10 % on products, after the discount
    await db.query(`select acc_staff_pay_set($1, $2, '{"pay_type":"fixed_pct","salary":0,"service_pct":50,"product_pct":10}'::jsonb)`, [c, mk]);
    await db.query(`select pos_sell($1, 'pay-split-0001', '[{"kind":"service","key":"hair","worker":"حلاق الوردية + حلاق تاني"}]'::jsonb)`, [shopT]);
    const after = await st0();
    expect(after.pay_type).toBe('fixed_pct');
    expect(Number(after.sales) - Number(before.sales)).toBeCloseTo(40, 1);   // half of 80
    // unpaid credit earns nothing
    await db.query(`select acc_set_credit_limit($1, 1000)`, [shopT]);
    const s1 = Number((await st0()).sales);
    await db.query(`select pos_sell($1, 'pay-credit-0001', '[{"kind":"service","key":"hair","worker":"حلاق الوردية"}]'::jsonb, 0, 'credit', null, 'دين', '01097148888')`, [shopT]);
    expect(Number((await st0()).sales)).toBeCloseTo(s1, 1);
    await db.query(`select acc_set_credit_limit($1, 0)`, [shopT]);
    // daily pay: rate × days with an invoice (the worker isn't linked)
    await db.query(`select acc_staff_pay_set($1, $2, '{"pay_type":"daily","daily":100}'::jsonb)`, [c, mk]);
    const d = await st0();
    expect(Number(d.salary)).toBe(100 * d.days_worked);
    expect(Number(d.commission)).toBe(0);
    // tiers: past 0 sales → 70 %
    await db.query(`select acc_staff_pay_set($1, $2, '{"pay_type":"pct","tiers":[{"from":0,"pct":70}]}'::jsonb)`, [c, mk]);
    const t = await st0();
    expect(Number(t.salary)).toBe(0);
    expect(Number(t.commission)).toBeGreaterThan(0);
    expect(await one(`select acc_staff_statement($1, $2) ->> 'tier_pct' as p`, [c, mk])).toEqual({ p: '70' });
    expect(c2).toBeTruthy();
  });

  it('phase 10 part 3: schedules, lateness, overtime, fixes logged, leave approve / refuse, absent days (R17.5)', async () => {
    const BB = '00000000-0000-0000-0000-0000000b0904';
    await as(PT);
    const c = (await one<{ id: string }>(`select id from chairs where shop_id = $1 and barber_name = 'حلاق الوردية'`, [shopT]))!.id;
    await db.query(`update chairs set profile_id = $1 where id = $2`, [BB, c]);
    const all = [0, 1, 2, 3, 4, 5, 6].map((d) => ({ dow: d, starts: '10:00', ends: '18:00' }));
    expect(await fails(`select staff_schedule_set($1, '[{"dow":1,"starts":"18:00","ends":"10:00"}]'::jsonb)`, [c])).toMatch(/المواعيد/);
    await db.query(`select staff_schedule_set($1, $2::jsonb)`, [c, JSON.stringify(all)]);
    // two days ago: in at 10:30 Cairo (late 30 min), out at 20:00 (2 h over)
    const day = (await one<{ d: string }>(`select ((now() at time zone 'Africa/Cairo')::date - 2)::text as d`))!.d;
    await db.query(`select staff_attendance_fix($1, ($2 || ' 10:30')::timestamp at time zone 'Africa/Cairo', ($2 || ' 20:00')::timestamp at time zone 'Africa/Cairo', 'نسي يسجل')`, [c, day]);
    expect(await fails(`select staff_attendance_fix($1, now() - interval '1 hour', null, '')`, [c])).toMatch(/سبب/);
    expect(await one(`select count(*)::int as n from audit_log where shop_id = $1 and action = 'attendance.add'`, [shopT])).toEqual({ n: 1 });
    // a leave yesterday
    const y = (await one<{ d: string }>(`select ((now() at time zone 'Africa/Cairo')::date - 1)::text as d`))!.d;
    await db.query(`select staff_leave_add($1, 'sick', $2::date, $2::date, 'برد')`, [c, y]);
    const mk = day.slice(0, 7);
    const rep = (await one<{ r: { chair_id: string; days: number; late_days: number; late_min: number; overtime_min: number; leave_days: number; absent_days: number }[] }>(
      `select staff_attendance_report($1, $2) as r`, [shopT, mk]))!.r.find((x) => x.chair_id === c)!;
    expect(rep).toMatchObject({ days: 1, late_days: 1, late_min: 30, overtime_min: 90 });
    expect(rep.leave_days).toBeGreaterThanOrEqual(y.slice(0, 7) === mk ? 1 : 0);
    expect(rep.absent_days).toBeGreaterThanOrEqual(0);
    // a requested leave: refused needs a reason
    const lid = (await one<{ id: string }>(`insert into staff_leaves (shop_id, chair_id, kind, from_day, to_day, requested_by) values ($1, $2, 'annual', current_date + 10, current_date + 12, $3) returning id`, [shopT, c, BB]))!.id;
    expect(await fails(`select staff_leave_decide($1, false, '')`, [lid])).toMatch(/سبب/);
    await db.query(`select staff_leave_decide($1, false, 'موسم العيد')`, [lid]);
    expect(await one(`select status from staff_leaves where id = $1`, [lid])).toEqual({ status: 'refused' });
    await db.query(`update chairs set profile_id = null where id = $1`, [c]);
  });

  it('phase 10 part 4: pay slips approve / pay once, final settlement, the worker sees only their own and requests leave / advance (R17.7, R17.8)', async () => {
    const BB = '00000000-0000-0000-0000-0000000b0904';
    await as(PT);
    const c = (await one<{ id: string }>(`select id from chairs where shop_id = $1 and barber_name = 'حلاق الوردية'`, [shopT]))!.id;
    const other = (await one<{ id: string }>(`select id from chairs where shop_id = $1 and barber_name = 'حلاق تاني'`, [shopT]))!.id;
    await db.query(`update chairs set profile_id = $1 where id = $2`, [BB, c]);
    const mk = (await one<{ m: string }>(`select to_char(now() at time zone 'Africa/Cairo', 'YYYY-MM') as m`))!.m;
    await db.query(`select acc_staff_pay_set($1, $2, '{"pay_type":"monthly","salary":3000}'::jsonb)`, [c, mk]);
    const slip = (await one<{ s: { id: string; due: number } }>(`select acc_payslip_approve($1, $2) as s`, [c, mk]))!.s;
    expect(Number(slip.due)).toBeGreaterThan(0);
    await db.query(`select acc_payslip_pay($1)`, [slip.id]);
    await db.query(`select acc_payslip_pay($1)`, [slip.id]);   // once
    expect(await one(`select count(*)::int as n from acc_staff_moves where chair_id = $1 and kind = 'payout' and note like 'قبض قسيمة%' and voided_at is null`, [c])).toEqual({ n: 1 });
    expect(await fails(`select acc_payslip_approve($1, $2)`, [c, mk])).toMatch(/اتقبضت/);
    // the worker: own statement only, requests
    await as(BB);
    const me = (await one<{ m: { statement: { chair_id: string }; slips: unknown[] } }>(`select staff_me_pay($1) as m`, [shopT]))!.m;
    expect(me.statement.chair_id).toBe(c);
    expect(me.slips.length).toBe(1);
    expect(await fails(`select acc_staff_statement($1, $2)`, [other, mk])).toMatch(/مسموح/);
    await db.query(`select staff_request_leave($1, 'annual', current_date + 20, current_date + 21, 'فرح أخويا')`, [shopT]);
    const rq = (await one<{ id: string }>(`select staff_request_advance($1, 500, 'ظروف') as id`, [shopT]))!.id;
    expect(await fails(`select staff_request_advance($1, 100)`, [shopT])).toMatch(/مستني رد/);
    await as(PT);
    expect((await one<{ l: unknown[] }>(`select staff_advance_requests_list($1) as l`, [shopT]))!.l.length).toBe(1);
    await db.query(`select staff_advance_decide($1, true)`, [rq]);
    expect(await one(`select count(*)::int as n from acc_staff_moves where chair_id = $1 and kind = 'advance' and note = 'ظروف'`, [c])).toEqual({ n: 1 });
    // final settlement for the other worker: status left
    await db.query(`select acc_staff_final_settlement($1)`, [other]);
    expect(await one(`select status from acc_staff where chair_id = $1`, [other])).toEqual({ status: 'left' });
    await db.query(`update chairs set profile_id = null where id = $1`, [c]);
  });
  it('purchases: shipping spread by value into a moving weighted-average cost; retry-safe; void unwinds the cost (R18.6, R18.10)', async () => {
    await as(PT);
    const a = (await one<{ i: { id: string } }>(`select shop_item_save($1, null, 'product', 'كريم متوسط', 60, p_cost => 10, p_opening_stock => 10) as i`, [shopT]))!.i.id;
    const b = (await one<{ i: { id: string } }>(`select shop_item_save($1, null, 'product', 'زيت متوسط', 50, p_cost => 20, p_opening_stock => 0) as i`, [shopT]))!.i.id;
    const sp = (await one<{ id: string }>(`select acc_supplier_save($1, null, 'مورد المتوسط', null) as id`, [shopT]))!.id;
    const key = '00000000-0000-0000-0000-0000f0110101';
    const receive = (lines: unknown[], ship: number, req: string | null) => one<{ id: string }>(
      `select acc_purchase_receive($1, $2::jsonb, $3, 0, null, 'فاتورة', null, $4) as id`, [sp, JSON.stringify(lines), ship, req]);
    // 10 × 20 + 10 × 30 = 500, shipping 50 → 20 + 30 per line → 22 and 33 a unit
    const pu = (await receive([{ item_id: a, qty: 10, cost: 20 }, { item_id: b, qty: 10, cost: 30 }], 50, key))!.id;
    expect((await receive([{ item_id: a, qty: 10, cost: 20 }], 0, key))!.id).toBe(pu);   // retry: same purchase, no double stock
    const item = (id: string) => one<{ stock: number; avg_cost: string; cost: number }>(`select stock, avg_cost, cost from shop_items where id = $1`, [id]);
    expect(await item(a)).toMatchObject({ stock: 20, cost: 16 });            // (10 × 10 + 10 × 22) / 20 = 16
    expect(Number((await item(a))!.avg_cost)).toBe(16);
    expect(Number((await item(b))!.avg_cost)).toBe(33);                       // nothing on hand before: the landed cost
    const p = (await one<{ total: string; shipping: string; lines: { shipping: number; unit_cost: number }[] }>(`select total, shipping, lines from acc_purchases where id = $1`, [pu]))!;
    expect(Number(p.total)).toBe(550);
    expect(p.lines.map((l) => Number(l.shipping))).toEqual([20, 30]);
    const due = (await one<{ l: { id: string; due: number }[] }>(`select acc_suppliers_list($1) as l`, [shopT]))!.l.find((x) => x.id === sp)!.due;
    expect(Number(due)).toBe(550);
    // rounding: 3 lines, shipping 10 → shares still add up to 10
    const c3 = (await receive([{ item_id: a, qty: 1, cost: 1 }, { item_id: a, qty: 1, cost: 1 }, { item_id: a, qty: 1, cost: 1 }], 10, null))!.id;
    const l3 = (await one<{ lines: { shipping: number }[] }>(`select lines from acc_purchases where id = $1`, [c3]))!.lines;
    expect(l3.reduce((s, l) => s + Number(l.shipping), 0)).toBeCloseTo(10, 2);
    await db.query(`select acc_purchase_void($1)`, [c3]);
    expect(Number((await item(a))!.avg_cost)).toBeCloseTo(16, 2);            // void unwinds back to the previous average
    expect((await item(a))!.stock).toBe(20);
    await db.query(`select acc_purchase_void($1)`, [pu]);
    expect(await item(a)).toMatchObject({ stock: 10 });
    expect(Number((await item(a))!.avg_cost)).toBeCloseTo(10, 2);
    expect(await item(b)).toMatchObject({ stock: 0 });
    // valuation report, owner only
    const v = (await one<{ v: { total_value: number; items: { id: string; value: number }[] } }>(`select inventory_valuation($1) as v`, [shopT]))!.v;
    expect(Number(v.items.find((x) => x.id === a)!.value)).toBeCloseTo(100, 2);
    expect(await fails(`select acc_purchase_receive($1, '[{"item_id":"${a}","qty":1,"cost":1}]'::jsonb, -5, 0, null, '', null, null)`, [sp])).toMatch(/الشحن/);
    await as(MG);
    expect(await fails(`select inventory_valuation($1)`, [shopT])).toMatch(/صاحب المحل/);
    expect(await fails(`select acc_purchase_receive($1, '[]'::jsonb, 0, 0, null, '', null, null)`, [sp])).toMatch(/صاحب المحل/);
    expect(await one(`select has_function_privilege('anon','acc_purchase_receive(uuid,jsonb,numeric,numeric,uuid,text,date,uuid)','execute') as allowed`)).toEqual({ allowed: false });
  });

  it('stock count: staff count, the owner approves; differences land on today\'s stock with history (R18.8)', async () => {
    const CW = '00000000-0000-0000-0000-0000000b0905';
    const OUT = '00000000-0000-0000-0000-0000000b0906';
    for (const id of [CW, OUT]) await db.query('insert into auth.users (id) values ($1)', [id]);
    await as(CW); await one(`select ensure_profile('عداد', '01097140005')`);
    await as(PT);
    const ch = (await one<{ id: string }>(`select id from chairs where shop_id = $1 and barber_name = 'حلاق الوردية'`, [shopT]))!.id;
    await db.query(`update chairs set profile_id = $1 where id = $2`, [CW, ch]);
    const it = (await one<{ i: { id: string } }>(`select shop_item_save($1, null, 'product', 'جل الجرد', 40, p_cost => 15, p_opening_stock => 10) as i`, [shopT]))!.i.id;
    await as(CW);
    const c = (await one<{ c: { id: string; status: string; lines: { item_id: string; expected: number }[] } }>(`select stock_count_start($1, 'آخر الشهر') as c`, [shopT]))!.c;
    expect(c.status).toBe('open');
    expect(c.lines.find((l) => l.item_id === it)!.expected).toBe(10);
    expect((await one<{ c: { id: string } }>(`select stock_count_start($1) as c`, [shopT]))!.c.id).toBe(c.id);   // one at a time
    expect(await fails(`select stock_count_submit($1)`, [c.id])).toMatch(/صنف واحد/);
    await db.query(`select stock_count_set($1, $2, 7)`, [c.id, it]);         // 3 missing on the shelf
    expect(await fails(`select stock_count_set($1, $2, -1)`, [c.id, it])).toMatch(/العدد/);
    expect(await fails(`select stock_count_decide($1, true)`, [c.id])).toMatch(/صاحب المحل/);   // staff can't approve
    await db.query(`select stock_count_submit($1)`, [c.id]);
    expect(await fails(`select stock_count_set($1, $2, 8)`, [c.id, it])).toMatch(/اتقفل/);
    // a sale during the count: 10 → 9, the shelf difference (−3) still applies → 6
    await as(PT);
    await db.query(`update shop_items set stock = stock - 1 where id = $1`, [it]);
    const before = (await one<{ s: number }>(`select stock as s from shop_items where id = $1`, [it]))!.s;
    await as(OUT); await one(`select ensure_profile('غريب', '01097140006')`);
    expect(await fails(`select stock_count_get($1)`, [shopT])).toMatch(/مسموح|صاحب|الحلاق|العامل/);
    await as(PT);
    const done = (await one<{ c: { status: string } }>(`select stock_count_decide($1, true) as c`, [c.id]))!.c;
    expect(done.status).toBe('approved');
    await db.query(`select stock_count_decide($1, true)`, [c.id]);   // retry: no second move
    expect((await one<{ s: number }>(`select stock as s from shop_items where id = $1`, [it]))!.s).toBe(before - 3);
    expect((await db.query(`select delta, reason from stock_moves where item_id = $1 and reason = 'count'`, [it])).rows).toEqual([{ delta: -3, reason: 'count' }]);
    expect(await fails(`select stock_count_decide($1, false)`, [c.id])).toMatch(/اتقفل/);
    // a cancelled count changes nothing
    const c2 = (await one<{ c: { id: string } }>(`select stock_count_start($1) as c`, [shopT]))!.c;
    await db.query(`select stock_count_set($1, $2, 0)`, [c2.id, it]);
    await db.query(`select stock_count_decide($1, false)`, [c2.id]);
    expect((await one<{ s: number }>(`select stock as s from shop_items where id = $1`, [it]))!.s).toBe(before - 3);
    const h = (await one<{ g: { live: unknown; history: { status: string }[] } }>(`select stock_count_get($1) as g`, [shopT]))!.g;
    expect(h.live).toBeNull();
    expect(h.history.map((x) => x.status).slice(0, 2)).toEqual(['cancelled', 'approved']);
    expect(await one(`select has_function_privilege('anon','stock_count_decide(uuid,boolean)','execute') as allowed`)).toEqual({ allowed: false });
    expect(await one(`select has_function_privilege('authenticated','stock_count_json(stock_counts)','execute') as allowed`)).toEqual({ allowed: false });
    await db.query(`update chairs set profile_id = null where id = $1`, [ch]);
  });
  it('purchase orders: partial then full receipt at the ordered cost, retry-safe, cancel closes the rest (R18.6)', async () => {
    await as(PT);
    const it = (await one<{ i: { id: string } }>(`select shop_item_save($1, null, 'product', 'بلسم الطلبية', 55, p_cost => 30, p_opening_stock => 0) as i`, [shopT]))!.i.id;
    const it2 = (await one<{ i: { id: string } }>(`select shop_item_save($1, null, 'product', 'سيروم الطلبية', 90, p_cost => 50, p_opening_stock => 0) as i`, [shopT]))!.i.id;
    const sp = (await one<{ id: string }>(`select acc_supplier_save($1, null, 'مورد الطلبيات', null) as id`, [shopT]))!.id;
    const k = (n: number) => '00000000-0000-0000-0000-0000f0110' + String(200 + n).padStart(3, '0');
    const lines = JSON.stringify([{ item_id: it, qty: 10, cost: 30 }, { item_id: it2, qty: 4, cost: 50 }]);
    const po = (await one<{ id: string }>(`select acc_po_create($1, $2::jsonb, 'طلبية الشهر', $3) as id`, [sp, lines, k(1)]))!.id;
    expect((await one<{ id: string }>(`select acc_po_create($1, $2::jsonb, '', $3) as id`, [sp, lines, k(1)]))!.id).toBe(po);
    expect(await fails(`select acc_po_create($1, $2::jsonb, '', $3)`, [sp, JSON.stringify([{ item_id: it, qty: 1, cost: 1 }, { item_id: it, qty: 1, cost: 1 }]), k(2)])).toMatch(/متكرر/);
    expect((await one<{ s: number }>(`select stock as s from shop_items where id = $1`, [it]))!.s).toBe(0);   // ordering moves nothing
    const recv = (l: unknown[], req: string) => one<{ id: string }>(`select acc_po_receive($1, $2::jsonb, 0, 0, null, $3) as id`, [po, JSON.stringify(l), req]);
    expect(await fails(`select acc_po_receive($1, $2::jsonb, 0, 0, null, $3)`, [po, JSON.stringify([{ item_id: it, qty: 11 }]), k(3)])).toMatch(/أكبر من الباقي/);
    const p1 = (await recv([{ item_id: it, qty: 6 }], k(4)))!.id;
    expect((await recv([{ item_id: it, qty: 6 }], k(4)))!.id).toBe(p1);       // retry: no double receipt
    const st = () => one<{ status: string; lines: { item_id: string; received: number }[] }>(`select status, lines from acc_purchase_orders where id = $1`, [po]);
    expect((await st())!.status).toBe('partial');
    expect((await one<{ s: number }>(`select stock as s from shop_items where id = $1`, [it]))!.s).toBe(6);
    expect(await one(`select po_id = $2 as linked, total::int as t from acc_purchases where id = $1`, [p1, po])).toEqual({ linked: true, t: 180 });
    await recv([{ item_id: it, qty: 4 }, { item_id: it2, qty: 4 }], k(5));
    expect((await st())!.status).toBe('received');
    expect(await fails(`select acc_po_receive($1, $2::jsonb, 0, 0, null, $3)`, [po, JSON.stringify([{ item_id: it, qty: 1 }]), k(6)])).toMatch(/اتقفل/);
    // a second order cancelled after a partial receipt: only what arrived is owed
    const po2 = (await one<{ id: string }>(`select acc_po_create($1, $2::jsonb, '', $3) as id`, [sp, JSON.stringify([{ item_id: it, qty: 5, cost: 30 }]), k(7)]))!.id;
    await db.query(`select acc_po_receive($1, $2::jsonb, 0, 0, null, $3)`, [po2, JSON.stringify([{ item_id: it, qty: 2 }]), k(8)]);
    await db.query(`select acc_po_cancel($1)`, [po2]);
    expect(await one(`select status from acc_purchase_orders where id = $1`, [po2])).toEqual({ status: 'cancelled' });
    const due = (await one<{ l: { id: string; due: number }[] }>(`select acc_suppliers_list($1) as l`, [shopT]))!.l.find((x) => x.id === sp)!.due;
    expect(Number(due)).toBe(180 + 120 + 200 + 60);
    await as(MG);
    expect(await fails(`select acc_po_create($1, $2::jsonb, '', $3)`, [sp, lines, k(9)])).toMatch(/صاحب المحل/);
    expect(await fails(`select acc_po_cancel($1)`, [po2])).toMatch(/صاحب المحل/);
  });

  it('purchase returns lower stock, unwind cost and what is owed; capped per purchase; attachments; supplier statement (R18.6, R18.7)', async () => {
    await as(PT);
    const it = (await one<{ i: { id: string } }>(`select shop_item_save($1, null, 'product', 'شامبو المرتجع', 60, p_cost => 20, p_opening_stock => 10) as i`, [shopT]))!.i.id;
    const sp = (await one<{ id: string }>(`select acc_supplier_save($1, null, 'مورد المرتجعات', null) as id`, [shopT]))!.id;
    const pu = (await one<{ id: string }>(`select acc_purchase_receive($1, $2::jsonb, 0, 0, null, '', null, null) as id`, [sp, JSON.stringify([{ item_id: it, qty: 10, cost: 40 }])]))!.id;
    expect(Number((await one<{ a: string }>(`select avg_cost as a from shop_items where id = $1`, [it]))!.a)).toBe(30);
    const k = (n: number) => '00000000-0000-0000-0000-0000f0110' + String(300 + n).padStart(3, '0');
    const ret = (q: number, req: string) => one<{ id: string }>(`select acc_purchase_return($1, $2::jsonb, 'تالف من المورد', $3) as id`, [pu, JSON.stringify([{ item_id: it, qty: q }]), req]);
    const r1 = (await ret(4, k(1)))!.id;
    expect((await ret(4, k(1)))!.id).toBe(r1);                                 // retry
    const row = (await one<{ stock: number; avg_cost: string }>(`select stock, avg_cost from shop_items where id = $1`, [it]))!;
    expect(row.stock).toBe(16);
    expect(Number(row.avg_cost)).toBeCloseTo((20 * 30 - 4 * 40) / 16, 3);
    expect(await fails(`select acc_purchase_return($1, $2::jsonb, '', $3)`, [pu, JSON.stringify([{ item_id: it, qty: 7 }]), k(2)])).toMatch(/أكتر من 6/);
    expect(await fails(`select acc_purchase_void($1)`, [pu])).toMatch(/رجّع الباقي/);
    await db.query(`select acc_supplier_pay($1, 100)`, [sp]);
    const due = (await one<{ l: { id: string; due: number; returns: unknown[] }[] }>(`select acc_suppliers_list($1) as l`, [shopT]))!.l.find((x) => x.id === sp)!;
    expect(Number(due.due)).toBe(400 - 160 - 100);
    expect(due.returns).toHaveLength(1);
    expect((await db.query(`select delta from stock_moves where item_id = $1 and reason = 'purchase_return'`, [it])).rows).toEqual([{ delta: -4 }]);
    // statement: opening 0, purchase +400, return −160, payment −100 → closing 140, running balance
    const today = (await one<{ d: string }>(`select ((now() at time zone 'Africa/Cairo')::date)::text as d`))!.d;
    const s = (await one<{ s: { opening: number; closing: number; rows: { kind: string; amount: number; balance: number }[] } }>(`select acc_supplier_statement($1, $2::date - 30, $2::date) as s`, [sp, today]))!.s;
    expect(Number(s.opening)).toBe(0);
    expect(s.rows.map((r) => [r.kind, Number(r.amount), Number(r.balance)])).toEqual([['purchase', 400, 400], ['return', -160, 240], ['payment', -100, 140]]);
    expect(Number(s.closing)).toBe(140);
    const later = (await one<{ s: { opening: number; rows: unknown[] } }>(`select acc_supplier_statement($1, $2::date + 1, $2::date + 2) as s`, [sp, today]))!.s;
    expect(Number(later.opening)).toBe(140);
    expect(later.rows).toEqual([]);
    expect(await fails(`select acc_supplier_statement($1, $2::date, $2::date - 1)`, [sp, today])).toMatch(/الفترة/);
    // attachment
    expect(await fails(`select acc_purchase_attach($1, 'https://evil.example.com/x.jpg')`, [pu])).toMatch(/ارفع/);
    await db.query(`select acc_purchase_attach($1, 'https://abc.supabase.co/storage/v1/object/public/shop-photos/s/bill.jpg')`, [pu]);
    expect(await one(`select attachment_url is not null as has from acc_purchases where id = $1`, [pu])).toEqual({ has: true });
    await as(MG);
    expect(await fails(`select acc_supplier_statement($1, current_date - 1, current_date)`, [sp])).toMatch(/صاحب المحل/);
    expect(await fails(`select acc_purchase_return($1, '[]'::jsonb, '', $2)`, [pu, k(3)])).toMatch(/صاحب المحل/);
    expect(await one(`select has_function_privilege('anon','acc_purchase_return(uuid,jsonb,text,uuid)','execute') as allowed`)).toEqual({ allowed: false });
  });
  it('expiry: batches from receipts and manual entries; the report matches stock to the latest batches first (R18.4)', async () => {
    await as(PT);
    const it = (await one<{ i: { id: string } }>(`select shop_item_save($1, null, 'product', 'كريم الصلاحية', 70, p_cost => 30, p_opening_stock => 0) as i`, [shopT]))!.i.id;
    const sp = (await one<{ id: string }>(`select acc_supplier_save($1, null, 'مورد الصلاحية', null) as id`, [shopT]))!.id;
    const d = (n: number) => `(now() at time zone 'Africa/Cairo')::date + ${n}`;
    const day = async (n: number) => (await one<{ d: string }>(`select (${d(n)})::text as d`))!.d;
    // batch A: 5 expiring in 10 days; batch B: 5 expiring in 200 days
    await db.query(`select acc_purchase_receive($1, $2::jsonb, 0, 0, null, '', null, null)`, [sp, JSON.stringify([{ item_id: it, qty: 5, cost: 30, expires_on: await day(10) }])]);
    await db.query(`select acc_purchase_receive($1, $2::jsonb, 0, 0, null, '', null, null)`, [sp, JSON.stringify([{ item_id: it, qty: 5, cost: 30, expires_on: await day(200) }])]);
    expect(await fails(`select acc_purchase_receive($1, $2::jsonb, 0, 0, null, '', null, null)`, [sp, JSON.stringify([{ item_id: it, qty: 1, cost: 1, expires_on: '1990-01-01' }])])).toMatch(/الصلاحية/);
    const rep = async (days: number) => (await one<{ r: { item_id: string; qty: number; days_left: number; expired: boolean }[] }>(`select inventory_expiry($1, $2) as r`, [shopT, days]))!.r.filter((x) => x.item_id === it);
    expect(await rep(30)).toEqual([expect.objectContaining({ qty: 5, days_left: 10, expired: false })]);
    // sell 3: the soon-expiring batch is taken as sold first → 2 left of it
    await db.query(`update shop_items set stock = stock - 3 where id = $1`, [it]);
    expect((await rep(30))[0].qty).toBe(2);
    expect((await rep(365)).map((x) => x.qty)).toEqual([2, 5]);
    // expired stock entered by hand for units already on the shelf
    const old = (await one<{ i: { id: string } }>(`select shop_item_save($1, null, 'product', 'زيت قديم', 40, p_cost => 20, p_opening_stock => 3) as i`, [shopT]))!.i.id;
    await db.query(`select shop_item_add_expiry($1, (${d(-1)}), 1)`, [old]);
    const ex = (await one<{ r: { item_id: string; qty: number; expired: boolean }[] }>(`select inventory_expiry($1, 0) as r`, [shopT]))!.r.find((x) => x.item_id === old);
    expect(ex).toMatchObject({ qty: 1, expired: true });
    expect(await fails(`select shop_item_add_expiry($1, (${d(5)}), 999)`, [it])).toMatch(/الكمية/);
    // purchase orders pass the date through
    const po = (await one<{ id: string }>(`select acc_po_create($1, $2::jsonb, '', '00000000-0000-0000-0000-0000f0110401') as id`, [sp, JSON.stringify([{ item_id: it, qty: 2, cost: 30 }])]))!.id;
    await db.query(`select acc_po_receive($1, $2::jsonb, 0, 0, null, '00000000-0000-0000-0000-0000f0110402')`, [po, JSON.stringify([{ item_id: it, qty: 2, expires_on: await day(20) }])]);
    expect(await one(`select count(*)::int as n from stock_expiry where item_id = $1 and expires_on = ${d(20)}`, [it])).toEqual({ n: 1 });
    await as(MG);
    expect(await fails(`select shop_item_add_expiry($1, current_date + 5, 1)`, [it])).toMatch(/صاحب المحل/);
    expect(await one(`select has_function_privilege('anon','inventory_expiry(uuid,integer)','execute') as allowed`)).toEqual({ allowed: false });
  });
  it('plan lifecycle: 7-day grace after any paid period; 7 temporary days on proof, once, closed by confirm or refusal (R19.3, R19.7)', async () => {
    const saved = (await one<{ s: Record<string, unknown> }>(`select to_jsonb(s) as s from subscriptions s where shop_id = $1`, [shopT]))!.s;
    const state = async () => (await one<{ st: string }>(`select sub_state($1) as st`, [shopT]))!.st;
    // grace: manual paid period ended 2 days ago → still open; 8 days ago → locked
    await db.query(`update subscriptions set status = 'active', auto_renew = false, period_end = now() - interval '2 days' where shop_id = $1`, [shopT]);
    expect(await state()).toBe('grace');
    await as(PT);
    expect((await one<{ h: { sub: { state: string; days_left: number } } }>(`select shop_home_status($1) as h`, [shopT]))!.h.sub).toMatchObject({ state: 'grace', days_left: 5 });
    await db.query(`update subscriptions set period_end = now() - interval '8 days' where shop_id = $1`, [shopT]);
    expect(await state()).toBe('ended');
    // proof sent while locked → 7 temporary days, owner notified
    await as(PT);
    const o1 = (await one<{ o: { id: string } }>(`select plan_order($1, 'pro', 'month', 'instapay', '') as o`, [shopT]))!.o;
    expect(await state()).toBe('ended');                                       // ordering alone opens nothing
    // no picture, no report: neither the RPC nor a direct update marks it sent, so no temporary days
    const hint = async (sql: string, params: unknown[] = []) => {
      try { await db.query(sql, params); } catch (e) { return (e as { hint?: string }).hint ?? null; }
      return 'no error';
    };
    expect(await hint(`select submit_subscription_transfer($1, '01099990000', '', 'image/png', null)`, [o1.id])).toBe('proof_required');
    expect(await hint(`select submit_subscription_transfer_to($1, '01099990000', '', 'image/png', '', null)`, [o1.id])).toBe('proof_required');
    expect(await hint(`update invoices set payer = '01099990000', submitted_at = now() where id = $1`, [o1.id])).toBe('proof_required');
    expect(await hint(`select plan_payment_sent($1, '01099990000', 'TX')`, [o1.id])).toBe('proof_required');
    expect(await one(`select submitted_at is null as open from invoices where id = $1`, [o1.id])).toEqual({ open: true });
    expect(await state()).toBe('ended');
    await db.query(`select submit_subscription_transfer($1, '01099990000', '', 'image/png', 'iVBORw0KGgoAATP1')`, [o1.id]);
    expect(await state()).toBe('grace');
    const t = (await one<{ days: number; used: boolean }>(`select extract(epoch from temp_until - now()) / 86400 as days, temp_used_at is not null as used from subscriptions where shop_id = $1`, [shopT]))!;
    expect(Number(t.days)).toBeGreaterThan(6.9);
    expect(await one(`select count(*)::int as n from notifications where shop_id = $1 and title like 'المحل اتفتح مؤقت%'`, [shopT])).toEqual({ n: 1 });
    // refused → locked again
    await as(ADMIN);
    await db.query(`select admin_confirm_payment($1, false, 'مفيش تحويل')`, [o1.id]);
    expect(await state()).toBe('ended');
    // a second proof: no second temporary activation
    await as(PT);
    const o2 = (await one<{ o: { id: string } }>(`select plan_order($1, 'pro', 'month', 'instapay', '') as o`, [shopT]))!.o;
    await db.query(`select submit_subscription_transfer($1, '01099990000', '', 'image/png', 'iVBORw0KGgoAATP2')`, [o2.id]);
    expect(await state()).toBe('ended');
    // confirmed → the paid period, not the temporary days
    await as(ADMIN);
    await db.query(`select admin_confirm_payment($1, true)`, [o2.id]);
    expect(await state()).toBe('active');
    // a shop that already has access does not use up its temporary days
    await db.query(`update subscriptions set temp_used_at = null, temp_until = null, temp_invoice = null where shop_id = $1`, [shopT]);
    await as(PT);
    const o3 = (await one<{ o: { id: string } }>(`select plan_order($1, 'pro', 'month', 'instapay', '') as o`, [shopT]))!.o;
    await db.query(`select submit_subscription_transfer($1, '01099990000', '', 'image/png', 'iVBORw0KGgoAATP3')`, [o3.id]);
    expect(await one(`select temp_used_at is null as unused from subscriptions where shop_id = $1`, [shopT])).toEqual({ unused: true });
    await as(ADMIN);
    await db.query(`select admin_confirm_payment($1, false, 'تجربة')`, [o3.id]);
    expect(await one(`select has_function_privilege('authenticated','invoice_temp_activation()','execute') as x`)).toEqual({ x: false });
    // leave the shared shop as it was
    await db.query(`update subscriptions s set status = x.status, plan = x.plan, cycle = x.cycle, period_end = x.period_end, trial_ends_at = x.trial_ends_at,
      auto_renew = x.auto_renew, temp_until = null, temp_used_at = null, temp_invoice = null
      from jsonb_populate_record(null::subscriptions, $2::jsonb) x where s.shop_id = $1`, [shopT, JSON.stringify(saved)]);
  });
  it('launch offer: approved before launch → free until the admin date; after launch → 7 days; only lengthens (R19.8)', async () => {
    const LO = '00000000-0000-0000-0000-0000000b0907';
    await db.query('insert into auth.users (id) values ($1)', [LO]);
    const cairo = (d: string) => `(('${d}')::date)::timestamp at time zone 'Africa/Cairo'`;
    await as(ADMIN);
    const before = (await one<{ v: unknown }>(`select admin_launch_offer() as v`))!.v;
    const free = (await one<{ d: string }>(`select ((now() at time zone 'Africa/Cairo')::date + 60)::text as d`))!.d;
    const launch = (await one<{ d: string }>(`select ((now() at time zone 'Africa/Cairo')::date + 50)::text as d`))!.d;
    // a pre-launch shop approved now: free until the set date (longer than a month)
    await db.query(`select admin_set_launch_offer($1::date, $2::date)`, [free, launch]);
    await as(LO);
    const s1 = (await one<{ id: string }>(`select register_owner('لؤي', '01097140007', 'صالون العرض', 'الهرم', 30.0, 31.2, '', array['لؤي'], '{"hair":80}'::jsonb) as id`))!.id;
    await as(ADMIN);
    await db.query(`select admin_set_verified($1, true)`, [s1]);
    expect(await one(`select trial_ends_at = ${cairo(free)} as ok from subscriptions where shop_id = $1`, [s1])).toEqual({ ok: true });
    // moving the date later lengthens the free period; moving it earlier never shortens it
    const later = (await one<{ d: string }>(`select ((now() at time zone 'Africa/Cairo')::date + 70)::text as d`))!.d;
    expect((await one<{ n: number }>(`select admin_set_launch_offer($1::date, $2::date) as n`, [later, launch]))!.n).toBeGreaterThanOrEqual(1);
    expect(await one(`select trial_ends_at = ${cairo(later)} as ok from subscriptions where shop_id = $1`, [s1])).toEqual({ ok: true });
    await db.query(`select admin_set_launch_offer($1::date, $2::date)`, [free, launch]);
    expect(await one(`select trial_ends_at = ${cairo(later)} as ok from subscriptions where shop_id = $1`, [s1])).toEqual({ ok: true });
    // after the launch day apply() changes nothing; a shop registered before it still gets the launch terms on a late approval
    const past = (await one<{ d: string }>(`select ((now() at time zone 'Africa/Cairo')::date - 1)::text as d`))!.d;
    expect((await one<{ n: number }>(`select admin_set_launch_offer($1::date, $2::date) as n`, [free, past]))!.n).toBe(0);
    const again = async (created: string) => {
      await db.query(`update shops set approval_trial_started = false, is_verified = false, created_at = ${created} where id = $1`, [s1]);
      await db.query(`update subscriptions set trial_ends_at = now() where shop_id = $1`, [s1]);
      await db.query(`select admin_set_verified($1, true)`, [s1]);
    };
    await again(`now() - interval '3 days'`);
    expect(await one(`select trial_ends_at = ${cairo(free)} as ok from subscriptions where shop_id = $1`, [s1])).toEqual({ ok: true });
    await again('now()');
    const days = (await one<{ d: number }>(`select extract(epoch from trial_ends_at - now()) / 86400 as d from subscriptions where shop_id = $1`, [s1]))!.d;
    expect(Number(days)).toBeCloseTo(7, 2);
    // the first paid month is still half price (the existing first-month discount)
    expect((await one<{ q: { first_month: boolean } }>(`select plan_quote_for($1, 'pro', 'month') as q`, [s1]))!.q.first_month).toBe(true);
    expect(await fails(`select admin_set_launch_offer(null, current_date)`)).toMatch(/التواريخ/);
    await as(LO);
    expect(await fails(`select admin_set_launch_offer(current_date, current_date)`)).toMatch(/مسموح/);
    expect(await one(`select has_function_privilege('authenticated','launch_offer_apply()','execute') as x`)).toEqual({ x: false });
    // restore the setting
    await db.query(`update app_settings set value = $1::jsonb where key = 'launch_offer'`, [JSON.stringify(before)]);
  });
});

describe('platform roles, admin 2FA and the audit log (platform_roles_mfa_audit)', () => {
  const S1 = '00000000-0000-0000-0000-00000000ad51';
  const SUP = '00000000-0000-0000-0000-00000000ad52';
  const ACC = '00000000-0000-0000-0000-00000000ad53';
  const MKT = '00000000-0000-0000-0000-00000000ad54';
  const claims = (c: Record<string, unknown> | null) => db.query(`select set_config('request.jwt.claims', $1, false)`, [c ? JSON.stringify(c) : '']);
  const aal2 = (minutesAgo = 0) => claims({ aal: 'aal2', amr: [{ method: 'totp', timestamp: Math.floor(Date.now() / 1000) - minutesAgo * 60 }] });

  beforeAll(async () => {
    const people: [string, string, string][] = [[S1, 'مدير عام', '01077770051'], [SUP, 'دعم', '01077770052'], [ACC, 'محاسب', '01077770053'], [MKT, 'تسويق', '01077770054']];
    for (const [id, name, phone] of people) {
      await db.query('insert into auth.users values ($1)', [id]);
      await as(id); await one(`select ensure_profile($1, $2)`, [name, phone]);
      await db.query(`update profiles set phone_verified = true where id = $1`, [id]);
    }
    await claims(null);
  });

  it('an admin made by hand (no role row) is a super admin, so the current sign-in keeps working', async () => {
    await as(ADMIN);
    expect(await one(`select platform_me()->>'role' as r, is_admin() as a`)).toEqual({ r: 'super_admin', a: true });
    await as(C1);
    expect(await one(`select platform_me() as m, whoami()->>'is_admin' as a`)).toEqual({ m: null, a: 'false' });
  });

  it('a super admin gives roles by phone; each role reaches only its own sections', async () => {
    await as(ADMIN);
    for (const [phone, role] of [['01077770051', 'super_admin'], ['01077770052', 'support'], ['01077770053', 'accountant'], ['01077770054', 'marketing']]) {
      await one(`select admin_set_role($1, $2)`, [phone, role]);
    }
    expect(await fails(`select admin_set_role('01077770052', 'owner')`)).toMatch(/الدور/);
    await as(S1); expect(await fails(`select admin_set_role('01077770051', null)`)).toMatch(/بنفسك/); await as(ADMIN);   // own account
    const ov = (await one<{ v: boolean; ph: string }>(`select phone_verified as v, phone as ph from profiles where id = $1`, [OWNER]))!;
    await db.query(`update profiles set phone_verified = true where id = $1`, [OWNER]);
    try { expect(await fails(`select admin_set_role($1, 'support')`, [ov.ph])).toMatch(/حلاق/); }   // the shop owner
    finally { await db.query(`update profiles set phone_verified = $2 where id = $1`, [OWNER, ov.v]); }
    expect(await fails(`select admin_set_role('01077779999', 'support')`)).toMatch(/مفيش حساب/);
    // true = allowed, false = refused for lack of permission; any other error fails the test
    const can = async (uid: string, sql: string) => {
      await as(uid); const e = await fails(sql);
      if (e === null) return true;
      expect(e).toMatch(/مش مسموح/);
      return false;
    };
    // support: accounts and moderation, never money or prices
    expect(await can(SUP, `select admin_safety_reports()`)).toBe(true);
    expect(await can(SUP, `select admin_accounts()`)).toBe(true);
    expect(await can(SUP, `select admin_pending_payments()`)).toBe(false);
    expect(await can(SUP, `select admin_set_plan_limits('pro', null, null)`)).toBe(false);
    expect(await can(SUP, `select admin_audit_log()`)).toBe(false);
    expect(await can(SUP, `select admin_set_role('01077770053', null)`)).toBe(false);
    await as(SUP); expect(await one(`select is_admin() as a, whoami()->>'is_admin' as w`)).toEqual({ a: false, w: 'true' });
    // accountant: payments and books
    expect(await can(ACC, `select admin_pending_payments()`)).toBe(true);
    expect(await can(ACC, `select admin_books(current_date - 30, current_date)`)).toBe(true);
    expect(await can(ACC, `select admin_coupons()`)).toBe(false);
    expect(await can(ACC, `select admin_launch_offer()`)).toBe(true);
    expect(await can(SUP, `select admin_launch_offer()`)).toBe(false);
    expect(await can(ACC, `select admin_accounts()`)).toBe(false);
    // marketing: coupons and map listings
    expect(await can(MKT, `select admin_coupons()`)).toBe(true);
    expect(await can(MKT, `select admin_listing_stats()`)).toBe(true);
    expect(await can(MKT, `select admin_books(current_date - 30, current_date)`)).toBe(false);
    expect(await can(MKT, `select admin_delete_account('${C1}')`)).toBe(false);
    // only a super admin manages staff
    expect(await can(S1, `select admin_staff_list()`)).toBe(true);
  });

  it('supports named custom platform roles without privileged delegation and refreshes permissions server-side', async () => {
    await db.query('begin');
    try {
      await as(ADMIN);
      await db.query('savepoint no_platform_delegation');
      expect(await fails("select admin_save_custom_role(null,'غير مسموح',array['platform'])")).toMatch(/صلاحيات/);
      await db.query('rollback to savepoint no_platform_delegation');
      const custom = (await one<{ id: string }>("select admin_save_custom_role(null,'متابعة الحجوزات',array['bookings.read','bookings.read']) as id"))!.id;
      await db.query("select admin_set_role('01077770052',$1)", [`custom:${custom}`]);
      await as(SUP);
      expect(await one("select platform_me()->>'role_label' as name, platform_me()->'perms' as perms, is_admin() as broad")).toEqual({
        name: 'متابعة الحجوزات', perms: ['bookings.read'], broad: false,
      });
      expect(await fails('select admin_bookings()')).toBeNull();
      await db.query('savepoint denied_custom_edit');
      expect(await fails("select admin_save_custom_role(null,'إدارة',array['accounts.read'])")).toMatch(/مش مسموح/);
      await db.query('rollback to savepoint denied_custom_edit');
      await as(ADMIN);
      await db.query("select admin_save_custom_role($1,'قراءة المستخدمين',array['accounts.read'])", [custom]);
      await as(SUP);
      expect(await one("select platform_can('bookings.read') as old, platform_can('accounts.read') as current")).toEqual({ old: false, current: true });
      await as(ADMIN);
      expect(await one("select has_table_privilege('authenticated','platform_custom_roles','select') as allowed")).toEqual({ allowed: false });
      expect(await one("select count(*)::int as n from platform_audit_log where target_table='platform_custom_roles' and target_id=$1", [custom])).toEqual({ n: 2 });
    } finally {
      await db.query('rollback');
    }
  });

  it('keeps read-only shop support sessions isolated by shop and operator and enforces expiry', async () => {
    await db.query('begin');
    try {
      await as(ADMIN);
      await db.query("select admin_set_role('01077770052','support')");
      await as(SUP);
      const first = (await one<{ id: string }>("select admin_shop_support_start($1,'فحص انتظار محل') as id", [shop]))!.id;
      expect(await one("select admin_shop_support_view($1)->>'id' as active", [shop])).toEqual({ active: first });
      expect(await one("select admin_shop_support_view(gen_random_uuid()) as other")).toEqual({ other: null });
      await as(ADMIN);
      expect(await one("select admin_shop_support_view($1) as other", [shop])).toEqual({ other: null });
      await db.query('savepoint deny_cross_operator_end');
      expect(await fails('select admin_shop_support_end($1)', [first])).toMatch(/مش موجودة/);
      await db.query('rollback to savepoint deny_cross_operator_end');
      await as(SUP);
      await db.query('select admin_shop_support_end($1)', [first]);
      expect(await one("select admin_shop_support_view($1) as ended", [shop])).toEqual({ ended: null });
      const second = (await one<{ id: string }>("select admin_shop_support_start($1,'جلسة متابعة') as id", [shop]))!.id;
      await db.query("update shop_support_sessions set started_at=now()-interval '16 minutes', expires_at=now()-interval '1 minute' where id=$1", [second]);
      expect(await one("select admin_shop_support_view($1) as expired", [shop])).toEqual({ expired: null });
      await as(ADMIN);
      expect(await one("select has_table_privilege('authenticated','shop_support_sessions','select') as allowed")).toEqual({ allowed: false });
      expect(await one("select count(*)::int as n from platform_audit_log where target_table='shop_support_sessions' and target_id=$1", [first])).toEqual({ n: 2 });
    } finally {
      await db.query('rollback');
    }
  });

  it('2FA: with a factor, admin work needs aal2; sensitive work needs a code from the last 15 minutes', async () => {
    await db.exec(`create table if not exists auth.mfa_factors (user_id uuid, status text)`);
    await db.query(`insert into auth.mfa_factors values ($1, 'verified')`, [S1]);
    try {
      await as(S1);
      await claims({ aal: 'aal1' });
      expect(await fails(`select admin_stats()`)).toMatch(/كود التحقق/);
      expect(await one(`select is_admin() as a, (platform_me()->>'aal_ok')::boolean as ok`)).toEqual({ a: false, ok: false });
      await aal2();
      expect(await fails(`select admin_stats()`)).toBeNull();
      const before = (await one<{ p: { max_staff: number | null; max_chairs: number | null } }>(
        `select x as p from jsonb_array_elements(admin_plans()) x where x->>'key' = 'pro'`))!.p;
      expect(await fails(`select admin_set_plan_limits('pro', $1, $2)`, [before.max_staff, before.max_chairs])).toBeNull();
      await aal2(30);   // the code was entered 30 minutes ago
      expect(await fails(`select admin_stats()`)).toBeNull();
      expect(await fails(`select admin_set_plan_limits('pro', $1, $2)`, [before.max_staff, before.max_chairs])).toMatch(/تاني/);

      // the switch: only from an aal2 session, then every platform account needs 2FA
      await claims(null); await as(ADMIN);
      expect(await fails(`select admin_mfa_require(true)`)).toMatch(/فعّل/);
      await as(S1); await aal2();
      expect(await one(`select admin_mfa_require(true) as on`)).toEqual({ on: true });
      await claims(null); await as(ADMIN);
      expect(await one(`select is_admin() as a`)).toEqual({ a: false });
      expect(await fails(`select admin_stats()`)).toMatch(/كود التحقق/);
      await as(S1); await aal2();
      expect(await one(`select admin_mfa_require(false) as on`)).toEqual({ on: false });
    } finally {
      await claims(null);
      await db.query(`delete from auth.mfa_factors where user_id = $1`, [S1]);
    }
    await as(ADMIN);
    expect(await one(`select is_admin() as a`)).toEqual({ a: true });
  });

  it('the audit log keeps who changed what, before and after, and can never be changed', async () => {
    await as(ADMIN);
    const p = (await one<{ p: { max_staff: number | null; max_chairs: number | null } }>(
      `select x as p from jsonb_array_elements(admin_plans()) x where x->>'key' = 'pro'`))!.p;
    await db.query(`select admin_set_plan_limits('pro', 7, 9)`);
    await db.query(`select admin_set_plan_limits('pro', $1, $2)`, [p.max_staff, p.max_chairs]);
    const log = (await one<{ l: { actor: string; actor_role: string; action: string; target_id: string; before: { max_chairs: number }; after: { max_chairs: number } }[] }>(
      `select admin_audit_log(5, null, 'plans') as l`))!.l;
    const change = log.find((r) => r.after?.max_chairs === 9)!;
    expect(change).toMatchObject({ actor: ADMIN, actor_role: 'super_admin', action: 'update', target_id: 'pro' });
    expect(change.before.max_chairs).toBe(p.max_chairs);
    // role changes are logged too
    expect((await one<{ n: number }>(`select count(*)::int as n from platform_audit_log where target_table = 'platform_roles' and target_id = $1`, [SUP]))!.n).toBeGreaterThan(0);
    // nobody edits or deletes it
    expect(await fails(`update platform_audit_log set actor = null`)).toMatch(/مينفعش/);
    expect(await fails(`delete from platform_audit_log`)).toMatch(/مينفعش/);
    expect(await fails(`truncate platform_audit_log`)).toMatch(/مينفعش/);
    // a shop owner's own change is not a platform action
    const n0 = (await one<{ n: number }>(`select count(*)::int as n from platform_audit_log where target_table = 'shops'`))!.n;
    await as(OWNER); await db.query(`select shop_max_wait_set($1, null)`, [shop]);
    expect((await one<{ n: number }>(`select count(*)::int as n from platform_audit_log where target_table = 'shops'`))!.n).toBe(n0);
    // customers and support cannot read it
    await as(C1); expect(await fails(`select admin_audit_log()`)).toMatch(/مسموح/);
    // the browser roles have no grant on the table at all
    expect(await one(`select count(*)::int as n from information_schema.role_table_grants where table_name = 'platform_audit_log' and grantee in ('anon','authenticated','PUBLIC')`)).toEqual({ n: 0 });
  });
});

describe('FAQ help bot and support contacts (R24.1–R24.3)', () => {
  const FQ = '00000000-0000-0000-0000-00000000fa01';
  type Q = { id: string; section: string; audience: string; plans: string[] | null; q_ar: string; q_en: string | null; active: boolean };
  const list = async (aud: string, plan: string | null = null) =>
    (await one<{ l: Q[] }>(`select faq_list($1, $2) as l`, [aud, plan]))!.l;

  it('answers written for pro and start also reach plus and startup; payment and used-up answers are current (V2 item 11)', async () => {
    await as(null);
    const qs = (l: Q[]) => l.filter((q) => q.plans).map((q) => q.q_ar).sort();
    expect(qs(await list('barber', 'plus'))).toEqual(qs(await list('barber', 'pro')));
    expect(qs(await list('barber', 'startup'))).toEqual(qs(await list('barber', 'start')));
    expect(await one(`select a_ar like '%صورة التحويل%' and a_ar not like '%رقم العملية%' as ok from faq where q_ar = 'إزاي أدفع الاشتراك؟'`))
      .toEqual({ ok: true });
    expect(await one(`select a_ar like '%حجوزات إضافية%' as ok from faq where q_ar = 'خلصت عدد الزباين اللي في باقتي، أعمل إيه؟'`))
      .toEqual({ ok: true });
  });
  it('shows the seeded questions by user type and plan', async () => {
    await as(null);
    const cust = await list('customer');
    expect(cust.length).toBeGreaterThan(5);
    expect(cust.every((q) => q.audience !== 'barber' && q.plans === null)).toBe(true);
    expect(cust.some((q) => q.section === 'bookings')).toBe(true);
    expect(cust.some((q) => q.section === 'subscriptions')).toBe(false);
    const start = await list('barber', 'start');
    expect(start.every((q) => q.audience !== 'customer')).toBe(true);
    expect(start.some((q) => q.plans?.includes('start'))).toBe(true);
    expect(start.some((q) => q.plans && !q.plans.includes('start'))).toBe(false);
    const sys = await list('barber', 'system');
    expect(sys.some((q) => q.plans?.includes('system'))).toBe(true);
    expect(sys.some((q) => q.plans?.includes('start') && !q.plans.includes('system'))).toBe(false);
    const noShop = await list('barber');
    expect(noShop.every((q) => q.plans === null)).toBe(true);
    // every seeded question has English too
    expect([...cust, ...start, ...sys].every((q) => !!q.q_en)).toBe(true);
    // the table itself is closed to the browser
    expect(await one(`select has_table_privilege('anon', 'faq', 'select') as allowed`)).toEqual({ allowed: false });
    expect(await one(`select has_table_privilege('authenticated', 'faq', 'insert') as allowed`)).toEqual({ allowed: false });
    expect(await one(`select has_function_privilege('anon', 'faq_list(text, text)', 'execute') as allowed`)).toEqual({ allowed: true });
    expect(await one(`select has_function_privilege('anon', 'admin_faq_save(uuid, text, text, text[], text, text, text, text, int, boolean)', 'execute') as allowed`)).toEqual({ allowed: false });
  });

  it('lets only the admin add, edit, hide and delete questions', async () => {
    await db.query('insert into auth.users values ($1)', [FQ]);
    await as(FQ); await one(`select ensure_profile('سائل', '01097990001')`);
    expect(await fails(`select admin_faq_save(null, 'support', 'all', null, 'سؤال تجربة؟', 'إجابة تجربة.')`)).toMatch(/مش مسموح/);
    expect(await fails(`select admin_faq_list()`)).toMatch(/مش مسموح/);
    expect(await fails(`select admin_set_support('201000000000', 'x@y.com')`)).toMatch(/مش مسموح/);

    await as(ADMIN);
    expect(await fails(`select admin_faq_save(null, 'other', 'all', null, 'سؤال تجربة؟', 'إجابة تجربة.')`)).toMatch(/القسم/);
    expect(await fails(`select admin_faq_save(null, 'support', 'all', null, '', 'إجابة.')`)).toMatch(/بالعربي/);
    expect(await fails(`select admin_faq_save(null, 'system', 'barber', array['gold'], 'سؤال تجربة؟', 'إجابة تجربة.')`)).toMatch(/الباقة/);
    expect(await fails(`select admin_faq_save(null, 'system', 'customer', array['pro'], 'سؤال تجربة؟', 'إجابة تجربة.')`)).toMatch(/للحلاقين/);
    const q = (await one<{ q: Q }>(`select admin_faq_save(null, 'system', 'barber', array['pro', 'pro'], ' سؤال تجربة؟ ', 'إجابة تجربة.', 'Test question?', 'Test answer.', 5) as q`))!.q;
    expect(q).toMatchObject({ q_ar: 'سؤال تجربة؟', plans: ['pro'], q_en: 'Test question?', active: true });
    expect((await list('barber', 'pro')).some((x) => x.id === q.id)).toBe(true);
    expect((await list('barber', 'start')).some((x) => x.id === q.id)).toBe(false);
    expect((await list('customer')).some((x) => x.id === q.id)).toBe(false);
    // edit: for everyone, English cleared, hidden
    const e = (await one<{ q: Q }>(`select admin_faq_save($1, 'support', 'all', '{}', 'سؤال متعدّل؟', 'إجابة.', '', null, 5, false) as q`, [q.id]))!.q;
    expect(e).toMatchObject({ section: 'support', plans: null, q_en: null, active: false });
    expect((await list('customer')).some((x) => x.id === q.id)).toBe(false);
    expect((await one<{ l: Q[] }>(`select admin_faq_list() as l`))!.l.some((x) => x.id === q.id && !x.active)).toBe(true);
    await as(FQ);
    expect(await fails(`select admin_faq_delete($1)`, [q.id])).toMatch(/مش مسموح/);
    await as(ADMIN);
    await db.query(`select admin_faq_delete($1)`, [q.id]);
    expect(await fails(`select admin_faq_delete($1)`, [q.id])).toMatch(/مش موجود/);
    expect(await fails(`select admin_faq_save($1, 'support', 'all', null, 'سؤال تاني؟', 'إجابة.')`, [q.id])).toMatch(/مش موجود/);
  });

  it('keeps the support contacts in the database, set by the admin', async () => {
    await as(null);
    expect((await one<{ s: unknown }>(`select support_contacts() as s`))!.s).toEqual({ whatsapp: '201141036287', email: 'ehlaqly.eg@gmail.com' });
    await as(ADMIN);
    expect(await fails(`select admin_set_support('12', null)`)).toMatch(/كود الدولة/);
    expect(await fails(`select admin_set_support(null, 'not-an-email')`)).toMatch(/الإيميل/);
    expect((await one<{ s: unknown }>(`select admin_set_support('010 1234 5678', ' Help@Ehlaqly.com ') as s`))!.s)
      .toEqual({ whatsapp: '201012345678', email: 'help@ehlaqly.com' });
    expect((await one<{ s: unknown }>(`select admin_set_support('', 'help@ehlaqly.com') as s`))!.s).toEqual({ email: 'help@ehlaqly.com' });
    await db.query(`select admin_set_support('201141036287', 'ehlaqly.eg@gmail.com')`);
    await as(null);
    expect((await one<{ s: unknown }>(`select support_contacts() as s`))!.s).toEqual({ whatsapp: '201141036287', email: 'ehlaqly.eg@gmail.com' });
  });
});

describe('feature flags and the maintenance switch (feature_flags_maintenance)', () => {
  it('only a super admin changes a switch; everyone reads it; every change is audited', async () => {
    await as(null);
    expect(await one(`select app_flags()->'maintenance' as m`)).toEqual({ m: { on: false, message: '' } });
    await as(OWNER);
    expect(await fails(`select admin_set_flag('maintenance', true)`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    expect(await fails(`select admin_set_flag('Bad Key!', true)`)).toMatch(/المفتاح/);
    const f = (await one<{ f: { key: string; enabled: boolean } }>(`select admin_set_flag('new_search', true, null, 'test') as f`))!.f;
    expect(f).toMatchObject({ key: 'new_search', enabled: true });
    expect(await one(`select (app_flags()->'new_search'->>'on')::boolean as on`)).toEqual({ on: true });
    expect((await one<{ n: number }>(`select count(*)::int as n from platform_audit_log where target_table = 'feature_flags' and target_id = 'new_search'`))!.n).toBe(1);
    await db.query(`select admin_set_flag('new_search', false)`);
  });

  it('maintenance refuses new customer bookings and new shops, not the team or a walk-in', async () => {
    await clearQueue(); await setUsed(0);
    await as(ADMIN); await db.query(`select admin_set_flag('maintenance', true, 'صيانة 10 دقايق')`);
    try {
      expect(await one(`select app_flags()->'maintenance' as m`)).toEqual({ m: { on: true, message: 'صيانة 10 دقايق' } });
      await as(C2);
      expect(await fails(`select book($1, '[["hair"]]'::jsonb)`, [shop])).toMatch(/صيانة 10 دقايق/);
      await as(OWNER);
      expect(await fails(`select shop_add_walk_in($1, array['hair'], null, 'ضيف')`, [shop])).toBeNull();
    } finally {
      await as(ADMIN); await db.query(`select admin_set_flag('maintenance', false)`);
      await clearQueue();
    }
    await as(C2);
    expect(await fails(`select book($1, '[["hair"]]'::jsonb)`, [shop])).toBeNull();
    await clearQueue();
  });
});

describe('phase 02: one entitlements system (plan_features_entitlements)', () => {
  const setPlan = (p: string) => db.query(`update subscriptions set plan = $2 where shop_id = $1`, [shop, p]);
  const planOf = async () => (await one<{ p: string }>(`select plan as p from subscriptions where shop_id = $1`, [shop]))!.p;

  it('each plan lists what it opens; the desk reads it from shop_entitlements', async () => {
    const f = (await db.query<{ key: string; features: string[]; color: string }>(`select key, features, color from plans where active order by sort`)).rows;
    expect(f.find((x) => x.key === 'start')!.features).toEqual(['requests', 'stats']);
    expect(f.find((x) => x.key === 'system')!.features).not.toContain('requests');
    expect(f.find((x) => x.key === 'chain')!.features).toEqual(expect.arrayContaining(['custom', 'branches', 'auto_accept']));
    expect(f.every((x) => /^#[0-9A-F]{6}$/i.test(x.color))).toBe(true);
    // decision 4: the approved matrix, the same lists as desk-access.test.ts «the four plans match the approved matrix»
    const of = (k: string) => [...f.find((x) => x.key === k)!.features].sort();
    expect(of('pro')).toEqual(['accounts', 'auto_accept', 'customers', 'money', 'pos', 'queue', 'reports', 'requests', 'staff', 'stats', 'stock']);
    expect(of('chain')).toEqual(['accounts', 'auto_accept', 'branches', 'custom', 'customers', 'money', 'pos', 'queue', 'reports', 'requests', 'staff', 'stats', 'stock']);
    expect(of('system')).toEqual(['accounts', 'customers', 'money', 'pos', 'queue', 'reports', 'staff', 'stock']);
    await as(OWNER);
    const e = (await one<{ e: { plan: string; features: string[] } }>(`select shop_entitlements($1) as e`, [shop]))!.e;
    expect(e.plan).toBe(await planOf());
    await as(C3);
    expect(await fails(`select shop_entitlements($1)`, [shop])).toMatch(/مش مسموح|صاحب المحل|الفريق/);
  });

  it('the admin changes what a plan opens and every server check follows at once', async () => {
    const before = await planOf();
    await as(OWNER);
    expect(await fails(`select admin_set_plan_features('pro', array['requests'])`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    const old = (await one<{ f: string[] }>(`select features as f from plans where key = 'pro'`))!.f;
    try {
      await setPlan('pro');
      expect(await fails(`select admin_set_plan_features('pro', array['nope'])`)).toMatch(/مش معروفة/);
      expect(await fails(`select admin_set_plan_features('pro', $1, 'blue')`, [old])).toMatch(/اللون/);
      await db.query(`select admin_set_plan_features('pro', array_remove($1::text[], 'money'))`, [old]);
      await as(OWNER);
      expect(await fails(`select shop_expense_add($1, 'rent', 10)`, [shop])).toMatch(/plan|باقة/);
      expect((await one<{ e: { features: string[] } }>(`select shop_entitlements($1) as e`, [shop]))!.e.features).not.toContain('money');
    } finally {
      await as(ADMIN); await db.query(`select admin_set_plan_features('pro', $1)`, [old]);
      await setPlan(before);
    }
    await as(OWNER);
    const id = (await one<{ id: string }>(`select shop_expense_add($1, 'rent', 10) as id`, [shop]))!.id;
    await db.query(`select shop_expense_delete($1)`, [id]);
  });

  it('auto-accept needs the plan: Basic is manual only, and moving to Basic turns it off', async () => {
    const before = await planOf();
    try {
      await setPlan('pro');
      await as(OWNER);
      await db.query(`select shop_set_auto_accept($1, true)`, [shop]);
      await setPlan('start');
      expect(await one(`select auto_accept from shops where id = $1`, [shop])).toEqual({ auto_accept: false });
      expect(await fails(`select shop_set_auto_accept($1, true)`, [shop])).toMatch(/الاحترافي/);
      expect(await fails(`select shop_set_auto_accept($1, false)`, [shop])).toBeNull();
    } finally { await setPlan(before); }
  });
});

describe('phase 03: the barber home — debts, «حجز جديد», card order (desk_booking_and_home)', () => {
  const used = async () => (await one<{ n: number }>(`select coalesce((select tickets from shop_usage where shop_id = $1 and month = month_key(now())), 0)::int as n`, [shop]))!.n;
  const setPlan = (p: string) => db.query(`update subscriptions set plan = $2 where shop_id = $1`, [shop, p]);

  it('a walk-in and a desk booking never count on the plan (R10.16)', async () => {
    await clearQueue(); await setUsed(3);
    await as(OWNER);
    await db.query(`select shop_add_walk_in($1, array['hair'], null, 'ضيف')`, [shop]);
    const now = (await one<{ b: { no: number; status: string } }>(`select shop_desk_book($1, 'كريم', '01012345678', array['hair']) as b`, [shop]))!.b;
    expect(now.status).toBe('queued');
    expect(now.no).toBeGreaterThan(0);
    expect(await used()).toBe(3);
    await clearQueue(); await setUsed(0);
  });

  it('books a later slot until every chair holds it (hint slot_full), and checks its input', async () => {
    await as(OWNER);
    const at = `(date_trunc('day', now() at time zone 'Africa/Cairo') + interval '2 days 15 hours') at time zone 'Africa/Cairo'`;
    const cap = (await one<{ n: number }>(`select greatest(count(*), 1)::int as n from chairs where shop_id = $1`, [shop]))!.n;
    const ids: string[] = [];
    try {
      for (let i = 0; i < cap; i++) {
        const b = (await one<{ b: { id: string; status: string; no: number | null } }>(`select shop_desk_book($1, 'زبون ' || $2, null, array['hair'], ${at}) as b`, [shop, i]))!.b;
        expect(b).toMatchObject({ status: 'booked', no: null });
        ids.push(b.id);
      }
      expect(await fails(`select shop_desk_book($1, 'زيادة', null, array['hair'], ${at})`, [shop])).toMatch(/اتملى/);
      expect(await fails(`select shop_desk_book($1, '', null, array['hair'])`, [shop])).toMatch(/اسم/);
      expect(await fails(`select shop_desk_book($1, 'سامي', '123', array['hair'])`, [shop])).toMatch(/الموبايل/);
      expect(await fails(`select shop_desk_book($1, 'سامي', null, array['hair'], now() - interval '1 day')`, [shop])).toMatch(/فات/);
      await as(C3);
      expect(await fails(`select shop_desk_book($1, 'سامي', null, array['hair'])`, [shop])).toBeTruthy();
    } finally {
      await db.query(`update tickets set status = 'cancelled' where id = any($1::uuid[])`, [ids]);
    }
  });

  it('Basic has no queue, so no desk booking', async () => {
    const before = (await one<{ p: string }>(`select plan as p from subscriptions where shop_id = $1`, [shop]))!.p;
    try {
      await setPlan('start');
      await as(OWNER);
      expect(await fails(`select shop_desk_book($1, 'كريم', null, array['hair'])`, [shop])).toMatch(/باقة/);
    } finally { await setPlan(before); }
  });

  it('the home numbers carry the debts still owed at the period end (R7.3)', async () => {
    await as(OWNER);
    const day = `(now() at time zone 'Africa/Cairo')::date`;
    const r = (await one<{ r: { cur: { debts: number } } }>(`select shop_home_numbers($1, ${day}, ${day}) as r`, [shop]))!.r;
    const owed = (await one<{ n: number }>(`select coalesce(sum(total), 0)::int as n from receipts where shop_id = $1 and pay_method = 'credit' and credit_paid_at is null and voided_at is null`, [shop]))!.n;
    expect(Number(r.cur.debts)).toBe(owed);
  });

  it('each person orders their own cards; unknown cards are refused (R7.5)', async () => {
    await as(OWNER);
    expect(await fails(`select shop_home_cards_order_set($1, array['nope'])`, [shop])).toMatch(/الكارت/);
    await db.query(`select shop_home_cards_order_set($1, array['debts', 'sales', 'debts'])`, [shop]);
    expect((await one<{ s: { order: string[] } }>(`select shop_home_status($1) as s`, [shop]))!.s.order).toEqual(['debts', 'sales']);
    await as(WORKER);
    expect((await one<{ s: { order: string[] } }>(`select shop_home_status($1) as s`, [shop]))!.s.order).toEqual([]);
    await as(OWNER);
    await db.query(`select shop_home_cards_order_set($1, '{}')`, [shop]);
  });
});

describe('downgrades and active workers (R19.10)', () => {
  it('blocks an oversized team at checkout and payment review, and accepts the exact limit', async () => {
    const owner = '00000000-0000-0000-0000-0000000b1910';
    await db.query('insert into auth.users (id) values ($1)', [owner]);
    await as(owner);
    const id = (await one<{ id: string }>(`select register_owner('مالك', '01097141910', 'محل الباقات', 'الدقي', 30.05, 31.23, '', array['مالك'], jsonb_build_object('hair', 80)) as id`))!.id;
    await db.query(`update subscriptions set plan = 'chain', status = 'active', cycle = 'month', period_end = now() + interval '15 days' where shop_id = $1`, [id]);
    await as(ADMIN);
    await db.query(`select admin_set_pay_targets('01012345678', 'ehlaqly@instapay')`);
    const previous = (await one<{ max_staff: number }>(`select max_staff from plans where key = 'pro'`))!.max_staff;
    await db.query(`update plans set max_staff = 2 where key = 'pro'`);
    try {
      await as(owner);
      const chairs: string[] = [];
      for (const name of ['عامل أول', 'عامل تاني', 'عامل تالت']) {
        const chair = (await one<{ id: string }>(`select shop_team_add($1, $2) as id`, [id, name]))!.id;
        await db.query(`insert into acc_staff (chair_id, shop_id) values ($1, $2)`, [chair, id]);
        chairs.push(chair);
      }
      const checkout = `select plan_order($1, 'pro', 'month', 'instapay')->>'id' as id`;
      expect(await fails(checkout, [id])).toMatch(/عدد العمال/);
      await db.query(`update subscriptions set period_end = now() - interval '1 day' where shop_id = $1`, [id]);
      expect(await fails(checkout, [id])).toMatch(/عدد العمال/);
      await db.query(`update subscriptions set period_end = now() + interval '15 days' where shop_id = $1`, [id]);
      expect(await one(`select count(*)::int as n from invoices where shop_id = $1`, [id])).toEqual({ n: 0 });
      await db.query(`update acc_staff set status = 'left' where chair_id = $1`, [chairs[2]]);
      const invoice = (await one<{ id: string }>(checkout, [id]))!.id;
      await db.query(`select submit_subscription_transfer($1, '01011112222', 'DOWNGRADE-1910', 'image/png', 'iVBORw0KGgoAAABZ')`, [invoice]);
      await db.query(`update acc_staff set status = 'leave' where chair_id = $1`, [chairs[2]]);
      await as(ADMIN);
      expect(await fails(`select admin_confirm_payment($1, true)`, [invoice])).toMatch(/عدد العمال/);
      expect(await one(`select status from invoices where id = $1`, [invoice])).toEqual({ status: 'pending' });
      expect(await one(`select plan from subscriptions where shop_id = $1`, [id])).toEqual({ plan: 'chain' });
      await db.query(`update acc_staff set status = 'stopped' where chair_id = $1`, [chairs[2]]);
      await db.query(`select admin_confirm_payment($1, true)`, [invoice]);
      expect(await one(`select status from invoices where id = $1`, [invoice])).toEqual({ status: 'paid' });
      expect(await one(`select count(*)::int as n from acc_staff where shop_id = $1`, [id])).toEqual({ n: 3 });
    } finally {
      await db.query(`update plans set max_staff = $1 where key = 'pro'`, [previous]);
    }
  });
});

describe('prorated upgrades and prepaid downgrades (R19.9)', () => {
  it('charges the remaining difference, keeps the end date, then holds a prepaid downgrade until the boundary', async () => {
    const owner = '00000000-0000-0000-0000-0000000b1909';
    await db.query('insert into auth.users (id) values ($1)', [owner]);
    await as(owner);
    const id = (await one<{ id: string }>(`select register_owner('صاحب المحل', '01097141909', 'محل الترقية', 'الدقي', 30.05, 31.23, '', array['صاحب المحل'], jsonb_build_object('hair', 80)) as id`))!.id;
    const end = (await one<{ period_end: string }>(`update subscriptions set plan = 'pro', status = 'active', cycle = 'month',
      period_end = now() + interval '14 days' where shop_id = $1 returning period_end`, [id]))!.period_end;
    await as(ADMIN);
    await db.query("select admin_set_pay_targets('01012345678', 'ehlaqly@instapay')");
    await as(owner);
    const price = await one<{ quote: { kind: string; egp: number } }>(
      `select plan_change_quote($1, 'chain', 'month') as quote`, [id]);
    expect(price!.quote.kind).toBe('upgrade');
    expect(price!.quote.egp).toBeGreaterThan(1700);
    expect(price!.quote.egp).toBeLessThan(2100);
    expect(await fails(`select plan_order($1, 'chain', 'year', 'instapay')`, [id])).toMatch(/نفس مدة/);
    const upgrade = (await one<{ id: string; egp: number }>(`select o->>'id' as id, (o->>'egp')::int as egp
      from (select plan_order($1, 'chain', 'month', 'instapay') as o) q`, [id]))!;
    expect(Math.abs(upgrade.egp - price!.quote.egp)).toBeLessThanOrEqual(1);
    expect(await one(`select plan from subscriptions where shop_id = $1`, [id])).toEqual({ plan: 'pro' });
    await db.query(`select submit_subscription_transfer($1, '01011112222', 'UPGRADE-1909', 'image/png', 'iVBORw0KGgoAAABU')`, [upgrade.id]);
    await as(ADMIN);
    await db.query(`select admin_confirm_payment($1, true)`, [upgrade.id]);
    expect(await one(`select plan, period_end from subscriptions where shop_id = $1`, [id])).toEqual({ plan: 'chain', period_end: end });

    await as(owner);
    const downgrade = (await one<{ id: string }>(`select plan_order($1, 'pro', 'year', 'instapay')->>'id' as id`, [id]))!.id;
    await db.query(`select submit_subscription_transfer($1, '01011112222', 'DOWNGRADE-1909', 'image/png', 'iVBORw0KGgoAAABV')`, [downgrade]);
    await as(ADMIN);
    await db.query(`select admin_confirm_payment($1, true)`, [downgrade]);
    expect(await one(`select plan, period_end from subscriptions where shop_id = $1`, [id])).toEqual({ plan: 'chain', period_end: end });
    expect(await one(`select period_start, status from invoices where id = $1`, [downgrade])).toEqual({ period_start: end, status: 'paid' });

    await as(owner);
    const status = (await one<{ s: { scheduled: unknown } }>(`select plan_status($1) as s`, [id]))!.s;
    expect(status.scheduled).toMatchObject({ plan: 'pro', cycle: 'year' });
    expect(await fails(`select plan_order($1, 'chain', 'month', 'instapay')`, [id])).toMatch(/تخفيض/);
    await db.query(`update invoices set period_start = now() - interval '1 second', period_end = now() + interval '1 year' where id = $1`, [downgrade]);
    expect(await one(`select (shop_plan($1)).key as plan, sub_state($1) as state`, [id])).toEqual({ plan: 'pro', state: 'active' });
    await db.query('select billing_tick()');
    expect(await one(`select plan, cycle, next_plan_invoice from subscriptions where shop_id = $1`, [id]))
      .toEqual({ plan: 'pro', cycle: 'year', next_plan_invoice: null });
  });
});

describe('owner access to locked desk records (R19.9)', () => {
  it('pages the current shop records on Basic and rejects access from another account', async () => {
    const owner = '00000000-0000-0000-0000-0000000b1911';
    await db.query('insert into auth.users (id) values ($1)', [owner]);
    await as(owner);
    const id = (await one<{ id: string }>(`select register_owner('مالك السجل', '01097141911', 'محل السجل', 'الدقي', 30.05, 31.23, '', array['مالك'], jsonb_build_object('hair', 80)) as id`))!.id;
    await db.query(`update subscriptions set plan = 'pro' where shop_id = $1`, [id]);
    await db.query(`insert into shop_items (shop_id, name, kind, price)
      select $1, 'Test item ' || n, 'product', n from generate_series(1, 21) n`, [id]);
    await db.query(`update subscriptions set plan = 'start' where shop_id = $1`, [id]);
    expect(await one(`select shop_has($1, 'stock') as enabled`, [id])).toEqual({ enabled: false });
    const archive = async (section: string, page = 0) =>
      (await one<{ a: { records: { id: string; shop_id?: string }[]; more: boolean } }>(
        'select shop_record_archive($1, $2, $3) as a', [id, section, page]))!.a;
    const first = await archive('shop_items');
    const second = await archive('shop_items', 1);
    expect(first.records).toHaveLength(20);
    expect(first.more).toBe(true);
    expect(second.records).toHaveLength(1);
    expect(second.more).toBe(false);
    expect(first.records.some((row) => row.id === second.records[0].id || row.shop_id != null)).toBe(false);

    for (const section of ['receipts', 'shop_customers', 'acc_accounts', 'acc_ledger', 'acc_shifts', 'shop_expenses',
      'acc_period_closes', 'stock_moves', 'stock_counts', 'stock_expiry', 'acc_suppliers', 'acc_purchases',
      'acc_purchase_orders', 'acc_purchase_returns', 'acc_staff', 'acc_staff_pay', 'acc_staff_moves',
      'staff_payslips', 'attendance', 'staff_schedules', 'staff_leaves', 'staff_advance_requests']) {
      expect(Array.isArray((await archive(section)).records)).toBe(true);
    }
    expect(await fails("select shop_record_archive($1, 'profiles', 0)", [id])).toMatch(/اختار سجل/);
    await as(C1);
    expect(await fails("select shop_record_archive($1, 'shop_items', 0)", [id])).toMatch(/صاحب المحل/);
    expect(await one(`select has_function_privilege('anon','shop_record_archive(uuid,text,integer)','execute') as open`))
      .toEqual({ open: false });
  });
});

describe('payment history, plan invoices and logged refunds (R19.11)', () => {
  it('numbers paid invoices, pages the history, prints for the owner only, and caps refunds at what was paid', async () => {
    const owner = '00000000-0000-0000-0000-0000000b1912';
    await db.query('insert into auth.users (id) values ($1)', [owner]);
    await as(owner);
    const id = (await one<{ id: string }>(`select register_owner('صاحب الفواتير', '01097141912', 'محل الفواتير', 'الدقي', 30.05, 31.23, '', array['صاحب الفواتير'], jsonb_build_object('hair', 80)) as id`))!.id;
    await db.query(`update subscriptions set plan = 'pro', status = 'active', cycle = 'month', period_end = now() - interval '9 days' where shop_id = $1`, [id]);
    await as(ADMIN);
    await db.query("select admin_set_pay_targets('01012345678', 'ehlaqly@instapay')");
    const order = async (ref: string, image: string) => {
      await as(owner);
      const inv = (await one<{ id: string }>(`select plan_order($1, 'pro', 'month', 'instapay')->>'id' as id`, [id]))!.id;
      await db.query(`select submit_subscription_transfer($1, '01011113333', $2, 'image/png', $3)`, [inv, ref, image]);
      await as(ADMIN);
      return inv;
    };
    const refused = await order('REFUSE-1912', 'iVBORw0KGgoAAABX');
    await db.query(`select admin_confirm_payment($1, false, 'ما وصلتش')`, [refused]);
    const paid = await order('PAID-1912', 'iVBORw0KGgoAAABY');
    await db.query(`select admin_confirm_payment($1, true)`, [paid]);

    const inv = (await one<{ number: string | null; egp: number }>(`select number, egp from invoices where id = $1`, [paid]))!;
    expect(inv.number).not.toBeNull();
    expect(await one(`select number from invoices where id = $1`, [refused])).toEqual({ number: null });
    expect(await fails(`update invoices set number = number + 1000 where id = $1`, [paid])).toMatch(/رقم الفاتورة/);

    // the owner's copy is queued; it goes to the owner's real e-mail once there is one
    await db.query(`update subscription_payment_emails set sent_at = now() where invoice_id <> $1 and sent_at is null`, [paid]);
    const ownerMail = async () => ((await one<{ e: { invoice: string; event: string; to: string | null }[] }>(
      'select claim_subscription_payment_emails() as e'))!.e).filter((e) => e.invoice === paid && e.event === 'receipt');
    expect(await ownerMail()).toEqual([expect.objectContaining({ to: null })]);
    await db.query(`insert into recovery_emails (user_id, email) values ($1, 'owner1912@example.com')`, [owner]);
    await db.query(`update subscription_payment_emails set retry_at = now() where invoice_id = $1 and event = 'receipt'`, [paid]);
    expect(await ownerMail()).toEqual([expect.objectContaining({ to: 'owner1912@example.com' })]);

    // refunds: payments admins only, a reason, never more than was paid, never edited
    const refund = `select admin_refund_payment($1, $2, 'vodafone_cash', 'RF-1', $3) as r`;
    await as(owner);
    expect(await fails(refund, [paid, 100, 'سبب'])).toMatch(/مش مسموح/);
    await as(ADMIN);
    expect(await fails(refund, [refused, 100, 'سبب'])).toMatch(/مدفوعة بس/);
    expect(await fails(refund, [paid, 100, ''])).toMatch(/سبب الاسترداد/);
    expect(await fails(refund, [paid, inv.egp + 1, 'كتير'])).toMatch(/أكبر من اللي فاضل/);
    expect((await one<{ r: { left: number } }>(refund, [paid, 100, 'خصم متفق عليه']))!.r.left).toBe(inv.egp - 100);
    expect((await one<{ r: { left: number } }>(refund, [paid, inv.egp - 100, 'إلغاء الاشتراك']))!.r.left).toBe(0);
    expect(await fails(refund, [paid, 1, 'تاني'])).toMatch(/أكبر من اللي فاضل/);
    expect(await fails(`update plan_refunds set egp = 1 where invoice_id = $1`, [paid])).toMatch(/مبيتعدلش/);
    expect(await fails(`delete from plan_refunds where invoice_id = $1`, [paid])).toMatch(/مبيتعدلش/);
    expect(await one(`select count(*)::int as n from platform_audit_log where target_table = 'plan_refunds' and after->>'invoice_id' = $1`, [paid]))
      .toEqual({ n: 2 });
    expect(await one(`select count(*)::int as n from subscription_payment_emails where invoice_id = $1 and event = 'refund'`, [paid]))
      .toEqual({ n: 2 });
    expect(await one(`select count(*)::int as n from notifications where user_id = $1 and title = 'رجّعنالك فلوس'`, [owner])).toEqual({ n: 2 });
    expect(await one(`select has_table_privilege('authenticated', 'plan_refunds', 'select') as open`)).toEqual({ open: false });

    // history: newest first, paged, with what was refunded
    await as(owner);
    const page = async (before: string | null, limit: number) => (await one<{ h: { items: { id: string; status: string; refunded: number; created_at: string }[]; more: boolean } }>(
      'select plan_payment_history($1, $2, $3) as h', [id, before, limit]))!.h;
    const all = await page(null, 20);
    expect(all.items.map((x) => x.id)).toEqual([paid, refused]);
    expect(all.items[0]).toMatchObject({ status: 'paid', refunded: inv.egp });
    const first = await page(null, 1);
    expect(first.more).toBe(true);
    expect((await page(first.items[0].created_at, 1)).items.map((x) => x.id)).toEqual([refused]);

    // the printable invoice: the owner or a payments admin, paid invoices only
    const printed = (await one<{ p: { number: string; shop: { name: string }; refunded: number; refunds: unknown[] } }>('select plan_invoice($1) as p', [paid]))!.p;
    expect(printed).toMatchObject({ number: inv.number, shop: { name: 'محل الفواتير' }, refunded: inv.egp });
    expect(printed.refunds).toHaveLength(2);
    expect(await fails('select plan_invoice($1)', [refused])).toMatch(/بعد ما الدفعة تتأكد/);
    await as(C1);
    expect(await fails('select plan_invoice($1)', [paid])).toMatch(/صاحب المحل/);
    expect(await fails('select plan_payment_history($1)', [id])).toMatch(/صاحب المحل/);
    await as(ADMIN);
    expect((await one<{ p: { number: string } }>('select plan_invoice($1) as p', [paid]))!.p.number).toBe(inv.number);
    const adminRow = ((await one<{ h: { id: string; refunded: number; number: string }[] }>('select admin_payment_history(200) as h'))!.h).find((x) => x.id === paid);
    expect(adminRow).toMatchObject({ refunded: inv.egp, number: inv.number });
  });
});

describe('branches on Business, billed and synced to the main period (R20.1, R5.7)', () => {
  it('opens branches only on Business, runs them on the main subscription, and bills extra branches to the main period end', async () => {
    const owner = '00000000-0000-0000-0000-0000000b2001';
    await db.query('insert into auth.users (id) values ($1)', [owner]);
    await as(ADMIN);
    await db.query("select admin_set_pay_targets('01012345678', 'ehlaqly@instapay')");
    await as(owner);
    const main = (await one<{ id: string }>(`select register_owner('صاحب الفروع', '01097142001', 'المحل الرئيسي', 'الدقي', 30.05, 31.23, '', array['صاحب الفروع'], jsonb_build_object('hair', 90)) as id`))!.id;
    await db.query(`update subscriptions set plan = 'pro', status = 'active', cycle = 'month', period_end = now() + interval '15 days', trial_ends_at = null where shop_id = $1`, [main]);
    expect(await fails(`select branch_create($1, 'فرع المهندسين')`, [main])).toMatch(/بيزنس|باقة/);
    await db.query(`update subscriptions set plan = 'chain' where shop_id = $1`, [main]);
    await as(C1);
    expect(await fails(`select branch_create($1, 'فرع غريب')`, [main])).toMatch(/صاحب المحل/);
    await as(owner);
    const branch = (await one<{ id: string }>(`select branch_create($1, 'فرع المهندسين', 'المهندسين') as id`, [main]))!.id;
    expect(await fails(`select branch_create($1, 'فرع من فرع')`, [branch])).toMatch(/المحل الرئيسي/);
    expect(await one(`select main_shop_id, is_verified, lat from shops where id = $1`, [branch])).toEqual({ main_shop_id: main, is_verified: true, lat: 30.05 });
    expect(await one(`select price from shop_services where shop_id = $1 and key = 'hair'`, [branch])).toEqual({ price: 90 });

    // nothing paid for the branch in a paid period: locked; the main shop runs
    expect(await one(`select sub_state($1) as main, sub_state($2) as branch, (shop_plan($2)).key as plan`, [main, branch]))
      .toEqual({ main: 'active', branch: 'ended', plan: 'chain' });
    expect(await fails(`select plan_order($1, 'chain', 'month', 'instapay')`, [branch])).toMatch(/اشتراك المحل الرئيسي/);

    // half a month left: about half of 1,000
    const info = (await one<{ b: { per_branch: number; due_egp: number; branches: { id: string; state: string }[] } }>('select shop_branches($1) as b', [main]))!.b;
    expect(info.per_branch).toBe(1000);
    expect(info.due_egp).toBeGreaterThan(400);
    expect(info.due_egp).toBeLessThan(560);
    expect(info.branches).toEqual([expect.objectContaining({ id: branch, state: 'ended' })]);
    expect(await fails(`select branch_fees_order($1, 'instapay')`, [branch])).toMatch(/المحل الرئيسي/);
    const inv = (await one<{ o: { id: string; egp: number; kind: string } }>(`select branch_fees_order($1, 'instapay') as o`, [main]))!.o;
    expect(inv).toMatchObject({ kind: 'branches', egp: info.due_egp });
    await db.query(`select submit_subscription_transfer($1, '01011114444', 'BRANCH-2001', 'image/png', 'iVBORw0KGgoAAB2Q')`, [inv.id]);
    await as(ADMIN);
    await db.query(`select admin_confirm_payment($1, true)`, [inv.id]);
    const end = (await one<{ period_end: string }>(`select period_end from subscriptions where shop_id = $1`, [main]))!.period_end;
    expect(await one(`select branch_paid_until from shops where id = $1`, [branch])).toEqual({ branch_paid_until: end });
    expect(await one(`select sub_state($1) as branch, plan from subscriptions where shop_id = $2`, [branch, main])).toEqual({ branch: 'active', plan: 'chain' });
    await as(owner);
    expect((await one<{ b: { due_egp: number } }>('select shop_branches($1) as b', [main]))!.b.due_egp).toBe(0);
    expect(await fails(`select branch_fees_order($1, 'instapay')`, [main])).toMatch(/مفيش رسوم/);

    // the next period: the branch is due again for a full month
    await db.query(`update subscriptions set period_end = period_end + interval '1 month' where shop_id = $1`, [main]);
    const next = (await one<{ b: { due_egp: number } }>('select shop_branches($1) as b', [main]))!.b;
    expect(next.due_egp).toBe(1000);
    expect(await one(`select sub_state($1) as branch`, [branch])).toEqual({ branch: 'active' });   // paid days still run

    // the main shop leaves Business: the branch is locked, its data kept
    await db.query(`update subscriptions set plan = 'pro' where shop_id = $1`, [main]);
    expect(await one(`select sub_state($1) as branch`, [branch])).toEqual({ branch: 'ended' });
    // a trial main shop: the branch runs on the trial
    await db.query(`update subscriptions set plan = 'chain', status = 'trial', trial_ends_at = now() + interval '10 days', period_end = null where shop_id = $1`, [main]);
    expect(await one(`select sub_state($1) as branch`, [branch])).toEqual({ branch: 'trial' });
    const shops = (await one<{ s: { id: string; main_shop_id: string | null }[] }>('select my_shops() as s'))!.s;
    expect(shops.map((x) => [x.id, x.main_shop_id])).toEqual([[main, null], [branch, main]]);
    expect(await one(`select has_function_privilege('anon', 'branch_create(uuid,text,text)', 'execute') as anon_create,
      has_function_privilege('authenticated', 'branch_fee_lines(uuid)', 'execute') as lines`)).toEqual({ anon_create: false, lines: false });
  });
});

describe('Subscription V2 plan order for upgrades and downgrades (#501)', () => {
  it('classifies an enrolled shop by the V2 order and a legacy shop by plans.sort', async () => {
    const prev = (await one<{v:string}>("select current_setting('request.jwt.claim.sub', true) as v"))!.v;
    await db.query('begin');
    try {
      const owner = (await one<{id:string}>('select owner_id as id from shops where id=$1',[shop]))!.id;
      const legacy = await one(`select subscription_v2.plan_rank($1,'start') as s, subscription_v2.plan_rank($1,'pro') as p,
        subscription_v2.plan_rank($1,'plus') as plus`,[shop]);
      expect(legacy).toEqual(await one(`select (select sort from plans where key='start') as s, (select sort from plans where key='pro') as p, null::int as plus`));
      await db.query(`insert into plans select (jsonb_populate_record(null::plans, v.snapshot || jsonb_build_object('active',false,'signup_hidden',true))).*
        from subscription_v2.plan_versions v where v.plan_key='plus' and v.revision=2`);
      await db.query(`insert into subscription_v2.offer_versions(plan_key,revision) values('startup',2),('start',2),('plus',2),('pro',2)`);
      await db.query('insert into subscription_v2.shop_enrollments(shop_id) values($1)',[shop]);
      expect(await one(`select subscription_v2.plan_rank($1,'startup') as a, subscription_v2.plan_rank($1,'start') as b,
        subscription_v2.plan_rank($1,'plus') as c, subscription_v2.plan_rank($1,'pro') as d, subscription_v2.plan_rank($1,'chain') as none`,[shop]))
        .toEqual({a:1,b:2,c:3,d:4,none:null});
      await db.query(`update subscriptions set plan='plus',status='active',cycle='month',period_end=now()+interval '20 days',
        next_plan_invoice=null where shop_id=$1`,[shop]);
      await as(owner);
      expect(await one(`select plan_change_quote($1,'pro','month')->>'kind' as up, plan_change_quote($1,'start','month')->>'kind' as down,
        plan_change_quote($1,'startup','month')->>'kind' as down2`,[shop])).toEqual({up:'upgrade',down:'downgrade',down2:'downgrade'});
      for (const role of ['anon','authenticated','service_role']) {
        expect(await one(`select has_function_privilege($1,'subscription_v2.plan_rank(uuid,text)','EXECUTE') as ok`,[role])).toEqual({ok:false});
      }
    } finally { await db.query('rollback'); await as(prev || null); }
  });
});

describe('Subscription V2 plan choice during the free trial (#501)', () => {
  it('lets an enrolled trial shop pick only selected offers', async () => {
    const prev = (await one<{v:string}>("select current_setting('request.jwt.claim.sub', true) as v"))!.v;
    await db.query('begin');
    try {
      const owner = (await one<{id:string}>('select owner_id as id from shops where id=$1',[shop]))!.id;
      await as(owner);
      // Legacy shop: my_shops shows the plans row (with overrides), as before.
      expect((await one<{s:{id:string;limit:number|null;tier:number}[]}>('select my_shops() as s'))!.s.find(x => x.id === shop))
        .toMatchObject(await one(`select coalesce(o.monthly_tickets,p.monthly_tickets) as limit, p.tier from plans p
          left join shop_plan_overrides o on o.shop_id=$1 where p.key=(select plan from subscriptions where shop_id=$1)`,[shop]) as object);
      await db.query(`insert into plans select (jsonb_populate_record(null::plans, v.snapshot || jsonb_build_object('active',false,'signup_hidden',true))).*
        from subscription_v2.plan_versions v where v.plan_key='plus' and v.revision=2`);
      await db.query(`update subscriptions set plan='start',status='trial',trial_ends_at=now()+interval '10 days',period_end=null where shop_id=$1`,[shop]);
      await as(owner);
      // Legacy shop: the inactive V2-only row cannot be chosen.
      await db.query('savepoint legacy');
      expect(await fails(`select shop_choose_tier('${shop}','plus')`)).toContain('الفئة دي مش موجودة');
      await db.query('rollback to savepoint legacy');
      await db.query(`insert into subscription_v2.offer_versions(plan_key,revision) values('plus',2),('start',2)`);
      await db.query('insert into subscription_v2.shop_enrollments(shop_id) values($1)',[shop]);
      await db.query(`select shop_choose_tier($1,'plus')`,[shop]);
      expect(await one('select plan from subscriptions where shop_id=$1',[shop])).toEqual({plan:'plus'});
      expect(await one(`select (plan_for_shop($1,'plus')).monthly_tickets as n`,[shop])).toEqual({n:300});
      const mine = (await one<{s:{id:string;limit:number;plan_name:string;tier:number}[]}>('select my_shops() as s'))!.s.find(x => x.id === shop)!;
      expect(mine).toMatchObject({limit:300,plan_name:'بلس',tier:2});
      await db.query('savepoint nooffer');
      expect(await fails(`select shop_choose_tier('${shop}','chain')`)).toContain('الفئة دي مش موجودة');
      await db.query('rollback to savepoint nooffer');
    } finally { await db.query('rollback'); await as(prev || null); }
  });
});

describe('Subscription V2 Business includes main + 2 branches (#501)', () => {
  it('charges only branches beyond the included slots for an enrolled shop', async () => {
    const prev = (await one<{v:string}>("select current_setting('request.jwt.claim.sub', true) as v"))!.v;
    const owner = '00000000-0000-0000-0000-0000000b2501';
    await db.query('begin');
    try {
      await db.query('insert into auth.users (id) values ($1)', [owner]);
      await as(ADMIN);
      await db.query("select admin_set_pay_targets('01012345678', 'ehlaqly@instapay')");
      await as(owner);
      const main = (await one<{ id: string }>(`select register_owner('صاحب بيزنس', '01097142501', 'بيزنس الرئيسي', 'الدقي', 30.05, 31.23, '', array['صاحب بيزنس'], jsonb_build_object('hair', 90)) as id`))!.id;
      await db.query(`update subscriptions set plan = 'chain', status = 'active', cycle = 'month', period_end = now() + interval '15 days', trial_ends_at = null where shop_id = $1`, [main]);
      await db.query(`insert into subscription_v2.offer_versions(plan_key,revision) values('chain',2)`);
      await db.query('insert into subscription_v2.shop_enrollments(shop_id) values($1)', [main]);
      const ids: string[] = [];
      for (const n of ['فرع أ', 'فرع ب', 'فرع ج']) ids.push((await one<{ id: string }>('select branch_create($1, $2) as id', [main, n]))!.id);
      const order = (await one<{ ids: string[] }>(`select array_agg(id order by created_at, id) as ids from shops where main_shop_id = $1`, [main]))!.ids;
      const lines = (await db.query<{ branch_id: string; egp: number }>('select branch_id, egp from branch_fee_lines($1)', [main])).rows;
      expect(lines.map(l => l.branch_id)).toEqual([order[2]]);
      expect(lines[0].egp).toBeGreaterThan(600);
      expect(lines[0].egp).toBeLessThan(850);
      expect(await one('select sub_state($1) as a, sub_state($2) as b, sub_state($3) as c', order))
        .toEqual({ a: 'active', b: 'active', c: 'ended' });
      // Pausing an included branch frees its slot for the next active one.
      await db.query(`update shops set branch_status = 'paused' where id = $1`, [order[0]]);
      expect((await db.query('select branch_id from branch_fee_lines($1)', [main])).rows).toEqual([]);
      expect(await one('select sub_state($1) as c', [order[2]])).toEqual({ c: 'active' });
      // A legacy (unenrolled) shop never gets included slots.
      expect(await one(`select cardinality(subscription_v2.included_branch_ids($1, 'chain', now())) as n`, [shop])).toEqual({ n: 0 });
      for (const role of ['anon','authenticated','service_role']) {
        expect(await one(`select has_function_privilege($1,'subscription_v2.included_branch_ids(uuid,text,timestamptz)','EXECUTE') as ok`,[role])).toEqual({ok:false});
      }
    } finally { await db.query('rollback'); await as(prev || null); }
  });
});

describe('branch data, central management and branch managers (R20.2)', () => {
  it('gives the owner one view of every branch and keeps a branch manager inside their branch', async () => {
    const owner = '00000000-0000-0000-0000-0000000b2002';
    const manager = '00000000-0000-0000-0000-0000000b2003';
    for (const id of [owner, manager]) await db.query('insert into auth.users (id) values ($1)', [id]);
    await as(manager); await one(`select ensure_profile('مدير الفرع', '01097142003')`);
    await as(owner);
    const main = (await one<{ id: string }>(`select register_owner('صاحب السلسلة', '01097142002', 'السلسلة الرئيسي', 'الدقي', 30.05, 31.23, '', array['صاحب السلسلة'], jsonb_build_object('hair', 70)) as id`))!.id;
    await db.query(`update subscriptions set plan = 'chain', status = 'trial', trial_ends_at = now() + interval '20 days' where shop_id = $1`, [main]);
    const branch = (await one<{ id: string }>(`select branch_create($1, 'فرع الزمالك', 'الزمالك') as id`, [main]))!.id;
    const chair = (await one<{ id: string }>(`insert into chairs (shop_id, position, barber_name, profile_id) values ($1, 5, 'مدير الفرع', $2) returning id`, [branch, manager]))!.id;
    const unlinked = (await one<{ id: string }>(`select id from chairs where shop_id = $1 and profile_id is null limit 1`, [branch]))!.id;

    expect(await fails('select branch_manager_set($1, true)', [unlinked])).toMatch(/داخل بحسابه/);
    await db.query('select branch_manager_set($1, true)', [chair]);

    const view = (await one<{ v: { shops: { id: string; is_main: boolean; state: string; managers: { name: string }[] }[] } }>(
      'select branches_overview($1) as v', [branch]))!.v;   // from a branch too: the whole business
    expect(view.shops.map((s) => [s.id, s.is_main, s.state])).toEqual([[main, true, 'trial'], [branch, false, 'trial']]);
    expect(view.shops[1].managers).toEqual([{ chair, name: 'مدير الفرع' }]);

    // the manager runs the branch, and nothing else
    await as(manager);
    expect(await one('select shop_role($1) as r', [branch])).toEqual({ r: 'manager' });
    expect(await fails('select shop_report($1, current_date, current_date)', [branch])).toBeNull();
    expect(await fails('select shop_report($1, current_date, current_date)', [main])).not.toBeNull();
    expect(await fails('select branches_overview($1)', [branch])).toMatch(/صاحب المحل/);
    expect(await fails('select branch_manager_set($1, false)', [chair])).toMatch(/صاحب المحل/);
    expect(await fails(`select branch_create($1, 'فرع المدير')`, [main])).toMatch(/صاحب المحل/);
    expect(await fails(`select branch_fees_order($1, 'instapay')`, [main])).toMatch(/صاحب المحل/);

    await as(C1);
    expect(await fails('select branches_overview($1)', [main])).toMatch(/صاحب المحل/);
    await as(owner);
    await db.query('select branch_manager_set($1, false)', [chair]);
    expect(await one('select role from chairs where id = $1', [chair])).toEqual({ role: 'barber' });
  });
});

describe('moving staff and stock between branches, pause and archive (R20.3)', () => {
  it('moves a worker and stock with history, and pauses or archives a branch only when it has no live bookings', async () => {
    const owner = '00000000-0000-0000-0000-0000000b2004';
    const worker = '00000000-0000-0000-0000-0000000b2005';
    const stranger = '00000000-0000-0000-0000-0000000b2006';
    for (const id of [owner, worker, stranger]) await db.query('insert into auth.users (id) values ($1)', [id]);
    await as(worker); await one(`select ensure_profile('عامل متنقل', '01097142005')`);
    await as(stranger);
    const other = (await one<{ id: string }>(`select register_owner('غريب', '01097142006', 'محل غريب', 'شبرا', 30.1, 31.24, '', array['غريب'], jsonb_build_object('hair', 50)) as id`))!.id;
    await as(owner);
    const main = (await one<{ id: string }>(`select register_owner('صاحب النقل', '01097142004', 'محل النقل', 'الدقي', 30.05, 31.23, '', array['صاحب النقل'], jsonb_build_object('hair', 70)) as id`))!.id;
    await db.query(`update subscriptions set plan = 'chain', status = 'trial', trial_ends_at = now() + interval '20 days' where shop_id = $1`, [main]);
    const b1 = (await one<{ id: string }>(`select branch_create($1, 'فرع أول') as id`, [main]))!.id;
    const b2 = (await one<{ id: string }>(`select branch_create($1, 'فرع تاني') as id`, [main]))!.id;
    const chair = (await one<{ id: string }>(`insert into chairs (shop_id, position, barber_name, profile_id, role, commission_pct) values ($1, 7, 'عامل متنقل', $2, 'manager', 30) returning id`, [b1, worker]))!.id;
    await db.query(`insert into acc_staff (chair_id, shop_id, salary_monthly, code) values ($1, $2, 4000, 'W7')`, [chair, b1]);

    // a worker with a live booking can't move; then moves with role, commission and staff file
    const ticket = (await one<{ id: string }>(`insert into tickets (shop_id, chair_id, name, source, services, duration_min, price, status)
      values ($1, $2, 'زبون', 'walk_in', array['hair'], 30, 70, 'queued') returning id`, [b1, chair]))!.id;
    expect(await fails('select branch_move_worker($1, $2)', [chair, b2])).toMatch(/عليه زباين/);
    await db.query(`update tickets set status = 'cancelled' where id = $1`, [ticket]);
    expect(await fails('select branch_move_worker($1, $2)', [chair, other])).toMatch(/صاحب المحل|نفس المحل/);
    const moved = (await one<{ id: string }>('select branch_move_worker($1, $2, $3) as id', [chair, b2, 'نقل للفرع التاني']))!.id;
    expect(await one('select shop_id, profile_id, role, commission_pct from chairs where id = $1', [moved]))
      .toEqual({ shop_id: b2, profile_id: worker, role: 'manager', commission_pct: 30 });
    expect(await one('select profile_id, status from chairs where id = $1', [chair])).toEqual({ profile_id: null, status: 'off' });
    expect(await one('select a.status as old, b.status as new, b.salary_monthly as salary from acc_staff a, acc_staff b where a.chair_id = $1 and b.chair_id = $2', [chair, moved]))
      .toEqual({ old: 'left', new: 'active', salary: '4000.00' });

    // stock: out of one branch at its average cost, into the other, matched by name or made there
    const item = (await one<{ id: string }>(`insert into shop_items (shop_id, kind, name, price, cost, avg_cost, stock) values ($1, 'product', 'جل شعر', 60, 30, 30, 10) returning id`, [b1]))!.id;
    expect(await fails('select branch_move_stock($1, $2, 11)', [item, b2])).toMatch(/مش كفاية/);
    expect(await fails('select branch_move_stock($1, $2, 0)', [item, b2])).toMatch(/الكمية/);
    const r = (await one<{ r: { from: { stock: number }; to: { id: string; stock: number; avg_cost: string } } }>('select branch_move_stock($1, $2, 4) as r', [item, b2]))!.r;
    expect(r.from.stock).toBe(6);
    expect(r.to.stock).toBe(4);
    expect(Number(r.to.avg_cost)).toBe(30);
    await db.query('select branch_move_stock($1, $2, 2)', [item, b2]);
    expect(await one('select stock from shop_items where id = $1', [r.to.id])).toEqual({ stock: 6 });
    expect(await one(`select count(*)::int as n from stock_moves where item_id in ($1, $2) and reason in ('transfer_out', 'transfer_in')`, [item, r.to.id])).toEqual({ n: 4 });
    // each branch prices its own copy (R18.3 prices per branch)
    await db.query('update shop_items set price = 75 where id = $1', [r.to.id]);
    expect(await one('select (select price from shop_items where id = $1) as here, (select price from shop_items where id = $2) as there', [item, r.to.id]))
      .toEqual({ here: 60, there: 75 });

    // pause and archive: locked, not billed, out of the central view; brought back
    await db.query(`insert into tickets (shop_id, name, source, services, duration_min, price, status) values ($1, 'زبون', 'walk_in', array['hair'], 30, 70, 'queued')`, [b2]);
    expect(await fails(`select branch_set_status($1, 'paused')`, [b2])).toMatch(/زباين أو حجوزات/);
    await db.query(`update tickets set status = 'cancelled' where shop_id = $1`, [b2]);
    await db.query(`select branch_set_status($1, 'paused', 'تجديدات')`, [b2]);
    expect(await one('select sub_state($1) as st, is_open from shops where id = $1', [b2])).toEqual({ st: 'ended', is_open: false });
    expect(await fails(`select branch_set_status($1, 'paused')`, [main])).toMatch(/للفروع بس/);
    await db.query(`select branch_set_status($1, 'archived')`, [b1]);
    const view = (await one<{ v: { shops: { id: string }[] } }>('select branches_overview($1) as v', [main]))!.v;
    expect(view.shops.map((s) => s.id)).toEqual([main, b2]);
    await db.query(`select branch_set_status($1, 'active')`, [b2]);
    expect(await one('select sub_state($1) as st', [b2])).toEqual({ st: 'trial' });

    const log = (await one<{ l: { kind: string }[] }>('select branch_transfer_log($1) as l', [b2]))!.l;
    expect(log.map((x) => x.kind).sort()).toEqual(['staff', 'status', 'status', 'status', 'stock', 'stock']);
    expect(await fails(`update branch_transfers set note = 'x' where main_shop_id = $1`, [main])).toMatch(/مبيتعدلش/);
    await as(worker);
    expect(await fails('select branch_transfer_log($1)', [b2])).toMatch(/صاحب المحل/);
    expect(await fails(`select branch_set_status($1, 'paused')`, [b2])).toMatch(/صاحب المحل/);
  });
});

describe('a barber or owner deletes their own account after a recovery period (R8.12, C-11)', () => {
  it('reviews, needs the typed words, can be withdrawn, and deletes only when the period is over', async () => {
    const owner = '00000000-0000-0000-0000-0000000b0412';
    await db.query('insert into auth.users (id) values ($1)', [owner]);
    await as(owner);
    const id = (await one<{ id: string }>(`select register_owner('صاحب ماشي', '01097140412', 'محل هيتقفل', 'الدقي', 30.05, 31.23, '', array['صاحب ماشي'], jsonb_build_object('hair', 80)) as id`))!.id;
    const review = (await one<{ s: { role: string; request: unknown; shops: { id: string; live: number }[] } }>('select account_deletion_status() as s'))!.s;
    expect(review).toMatchObject({ role: 'barber', request: null, shops: [{ id, live: 0 }] });
    expect(await fails(`select account_deletion_start('امسح')`)).toMatch(/امسح حسابي/);
    const req = (await one<{ r: { delete_after: string } }>(`select account_deletion_start(' امسح حسابي ', 'مسافر') as r`))!.r;
    const days = (new Date(req.delete_after).getTime() - Date.now()) / 86400000;
    expect(days).toBeGreaterThan(29.9);
    expect(days).toBeLessThan(30.1);
    expect(await one(`select count(*)::int as n from notifications where user_id = $1 and title = 'طلب مسح حسابك'`, [owner])).toEqual({ n: 1 });

    // withdrawn, then asked again; not due yet: nothing happens
    expect(await one('select account_deletion_cancel() as ok')).toEqual({ ok: true });
    expect(await one('select account_deletion_cancel() as ok')).toEqual({ ok: false });
    await db.query(`select account_deletion_start('امسح حسابي')`);
    expect(await one(`select has_function_privilege('authenticated', 'account_delete_due(uuid)', 'execute') as due,
      has_function_privilege('authenticated', 'account_delete_now(uuid)', 'execute') as now_`)).toEqual({ due: false, now_: false });
    expect(await one('select account_delete_due($1) as r', [owner])).toEqual({ r: null });
    expect((await one<{ d: string[] }>('select account_deletions_due(20) as d'))!.d).not.toContain(owner);

    // the period ends: the server deletes it like the admin would
    await db.query(`update account_deletion_requests set delete_after = now() - interval '1 minute' where user_id = $1`, [owner]);
    expect((await one<{ d: string[] }>('select account_deletions_due(20) as d'))!.d).toContain(owner);
    const done = (await one<{ r: { already: boolean; shops: string[] } }>('select account_delete_due($1) as r', [owner]))!.r;
    expect(done).toMatchObject({ already: false, shops: [id] });
    expect(await one('select deleted_at is not null as gone, phone from profiles where id = $1', [owner])).toEqual({ gone: true, phone: null });
    expect(await one('select deleted_at is not null as gone from shops where id = $1', [id])).toEqual({ gone: true });
    expect(await one('select count(*)::int as n from account_deletion_requests where user_id = $1', [owner])).toEqual({ n: 0 });
    const buyer = '00000000-0000-0000-0000-0000000b0413';
    await db.query('insert into auth.users (id) values ($1)', [buyer]);
    await as(buyer); await one(`select ensure_profile('زبون جديد', '01097140413')`);
    expect(await fails(`select account_deletion_start('امسح حسابي')`)).toMatch(/الزبون/);
  });
});

describe('how-to videos in «محتاج مساعدة؟» (R8.9)', () => {
  it('lets only the admin set safe video links, and everyone read them', async () => {
    await as(C1);
    expect(await fails(`select admin_set_help_videos('[]'::jsonb)`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    expect(await fails(`select admin_set_help_videos('[{"title":"الحجز","url":"javascript:alert(1)"}]'::jsonb)`)).toMatch(/مش مظبوط/);
    expect(await fails(`select admin_set_help_videos('[{"title":"الحجز","url":"https://evil.example/x"}]'::jsonb)`)).toMatch(/مش مظبوط/);
    await db.query(`select admin_set_help_videos('[{"title":" إزاي تحجز ","url":"https://youtu.be/abc123"}]'::jsonb)`);
    await as(null);
    expect(await one('select help_videos() as v')).toEqual({ v: [{ title: 'إزاي تحجز', url: 'https://youtu.be/abc123' }] });
  });
});

describe('the bottom bar is a synced setting (R8.6)', () => {
  it('keeps up to 4 pinned section keys and drops anything else', async () => {
    await as(C2);
    expect(await one(`select settings_save('{"bar":["accounts","stock"]}'::jsonb)->'bar' as bar`)).toEqual({ bar: ['accounts', 'stock'] });
    expect(await one(`select settings_save('{"bar":["a","b","c","d","e"]}'::jsonb) ? 'bar' as kept`)).toEqual({ kept: false });
    expect(await one(`select settings_save('{"bar":["<script>"]}'::jsonb) ? 'bar' as kept`)).toEqual({ kept: false });
  });
});

describe('ready product and drink lists (R9.15)', () => {
  it('lists the ready items and adds the ticked ones with a price, once', async () => {
    const owner = '00000000-0000-0000-0000-0000000b0915';
    await db.query('insert into auth.users (id) values ($1)', [owner]);
    await as(owner);
    const shop = (await one<{ id: string }>(`select register_owner('صاحب البوفيه', '01097140915', 'محل البوفيه', 'الدقي', 30.05, 31.23, '', array['صاحب البوفيه'], jsonb_build_object('hair', 80)) as id`))!.id;
    await db.query(`update subscriptions set plan = 'pro' where shop_id = $1`, [shop]);
    const list = (await one<{ l: { id: number; name: string; have: boolean }[] }>(`select item_presets_list($1, 'drink') as l`, [shop]))!.l;
    const tea = list.find((x) => x.name === 'شاي')!;
    const water = list.find((x) => x.name === 'مياه')!;
    expect(tea.have).toBe(false);
    expect(await fails(`select item_presets_add($1, $2::jsonb)`, [shop, JSON.stringify([{ id: tea.id, price: 0 }])])).toMatch(/اكتب سعر/);
    expect(await one(`select item_presets_add($1, $2::jsonb) as n`, [shop, JSON.stringify([{ id: tea.id, price: 15 }, { id: water.id, price: 10 }])])).toEqual({ n: 2 });
    expect(await one(`select item_presets_add($1, $2::jsonb) as n`, [shop, JSON.stringify([{ id: tea.id, price: 20 }])])).toEqual({ n: 0 });
    expect(await one(`select price, track_stock, kind from shop_items where shop_id = $1 and name = 'شاي'`, [shop])).toEqual({ price: 15, track_stock: false, kind: 'drink' });
    await as(C1);
    expect(await fails(`select item_presets_add($1, $2::jsonb)`, [shop, JSON.stringify([{ id: tea.id, price: 15 }])])).toMatch(/صاحب المحل/);
  });
});

describe('phase 07: auto close with the hours, and a warning on open items (R11.8)', () => {
  const today = `(now() at time zone 'Africa/Cairo')::date`;
  const closeToday = () => db.query(`insert into shop_special_days (shop_id, day, closed) values ($1, ${today}, true)
                                     on conflict (shop_id, day) do update set closed = true, opens = null, closes = null`, [shop]);
  const reopenToday = () => db.query(`delete from shop_special_days where shop_id = $1 and day = ${today}`, [shop]);
  const openAllDay = () => db.query(`insert into shop_special_days (shop_id, day, closed, opens, closes) values ($1, ${today}, false, '00:00', '00:00')
                                     on conflict (shop_id, day) do update set closed = false, opens = '00:00', closes = '00:00'`, [shop]);
  const isOpen = async () => (await one<{ o: boolean }>(`select is_open as o from shops where id = $1`, [shop]))!.o;
  const notes = async (title: string) =>
    (await one<{ n: number }>(`select count(*)::int as n from notifications where user_id = $1 and title = $2`, [OWNER, title]))!.n;

  it('only the owner switches auto close, and the shop closes and opens with its hours', async () => {
    await clearQueue();
    await openAllDay();
    await as(C3);
    expect(await fails(`select shop_auto_close_set($1, true)`, [shop])).toMatch(/صاحب المحل/);
    await as(OWNER);
    await db.query(`select shop_update($1, true)`, [shop]);
    await db.query(`select shop_auto_close_set($1, true)`, [shop]);
    expect(await one(`select auto_close from shops where id = $1`, [shop])).toEqual({ auto_close: true });
    try {
      await db.query(`select shop_add_walk_in($1, array['hair'], null, 'ضيف')`, [shop]);
      const before = await notes('المحل اتقفل للطلبات');

      // the hours end: the shop stops taking requests and the owner hears what is still open
      await closeToday();
      await db.query(`select shops_hours_tick()`);
      expect(await isOpen()).toBe(false);
      expect(await notes('المحل اتقفل للطلبات')).toBe(before + 1);
      expect((await one<{ b: string }>(`select body as b from notifications where user_id = $1 and title = 'المحل اتقفل للطلبات'
                                        order by created_at desc limit 1`, [OWNER]))!.b).toMatch(/1/);

      // manual control: the owner opens again after hours, and the next ticks leave it open
      await as(OWNER); await db.query(`select shop_update($1, true)`, [shop]);
      await db.query(`select shops_hours_tick()`);
      expect(await isOpen()).toBe(true);

      // the owner closes by hand during the day; the hours start again: the shop opens
      await db.query(`select shop_update($1, false)`, [shop]);
      await openAllDay();
      await db.query(`select shops_hours_tick()`);
      expect(await isOpen()).toBe(true);
    } finally {
      await reopenToday();
      await as(OWNER);
      await db.query(`select shop_auto_close_set($1, false)`, [shop]);
      await db.query(`select shop_update($1, true)`, [shop]);
      await clearQueue();
    }
  });

  it('a shop without auto close is never touched by the tick', async () => {
    await as(OWNER); await db.query(`select shop_update($1, true)`, [shop]);
    await db.query(`update shops set hours_open_seen = true where id = $1`, [shop]);
    await closeToday();
    try {
      await db.query(`select shops_hours_tick()`);
      expect(await isOpen()).toBe(true);
    } finally { await reopenToday(); }
  });

  it('lists what is still open before closing, for staff only', async () => {
    await clearQueue();
    await as(OWNER);
    await db.query(`select shop_add_walk_in($1, array['hair'], null, 'ضيف')`, [shop]);
    await db.query(`select shop_add_walk_in($1, array['hair'], null, 'ضيف تاني')`, [shop]);
    const items = (await one<{ i: Record<string, number | boolean> }>(`select shop_open_items($1) as i`, [shop]))!.i;
    expect(Number(items.waiting) + Number(items.serving)).toBe(2);
    expect(items).toEqual(expect.objectContaining({ requests: 0, appointments: 0 }));
    expect(typeof items.open_shift).toBe('boolean');
    await as(C3);
    expect(await fails(`select shop_open_items($1)`, [shop])).toMatch(/مش مسموح|صاحب المحل|الفريق/);
    await clearQueue();
  });
});

describe('phase 07: the queue closes and reopens with the wait limit (R11.8 part 2)', () => {
  type QState = { now_open: boolean; reason: string | null; wait_min: number; limit: number | null };
  const state = async () => (await one<{ s: QState }>(`select shop_queue_state($1) as s`, [shop]))!.s;

  it('anyone sees whether «now» bookings are taken, and why not', async () => {
    await clearQueue(); await setUsed(0);
    // every chair busy for another hour: the next people wait about an hour
    await db.query(`update chairs set status = 'busy', ticket_id = null, ends_at = now() + interval '60 minutes' where shop_id = $1`, [shop]);
    try {
      await as(OWNER);
      await db.query(`select shop_update($1, true)`, [shop]);
      await db.query(`select shop_max_wait_set($1, 15)`, [shop]);
      await as(null);
      expect(await state()).toEqual(expect.objectContaining({ now_open: true, reason: null, limit: 15 }));

      // the wait passes the limit: closed by itself, and booking agrees
      const first = await request(C1, '[["hair"]]'); await respond(first.request_id, true);
      await as(null);
      const busy = await state();
      expect(busy.wait_min).toBeGreaterThan(15);
      expect(busy).toEqual(expect.objectContaining({ now_open: false, reason: 'busy' }));
      await as(C3);
      expect(await fails(`select book($1, '[["hair"]]'::jsonb)`, [shop])).toMatch(/زحمة/);

      // the wait drops (the chairs free up): open again by itself
      await db.query(`update chairs set status = 'free', ticket_id = null, ends_at = null where shop_id = $1`, [shop]);
      await clearQueue();
      await as(C3);
      expect(await state()).toEqual(expect.objectContaining({ now_open: true, reason: null }));

      // manual control: the owner closes the shop by hand
      await as(OWNER); await db.query(`select shop_update($1, false)`, [shop]);
      await as(null);
      expect(await state()).toEqual(expect.objectContaining({ now_open: false, reason: 'closed' }));
      expect(await one(`select shop_queue_state(gen_random_uuid()) as s`)).toEqual({ s: null });
    } finally {
      await as(OWNER);
      await db.query(`select shop_max_wait_set($1, null)`, [shop]);
      await db.query(`select shop_update($1, true)`, [shop]);
      await db.query(`update chairs set status = 'free', ticket_id = null, ends_at = null where shop_id = $1`, [shop]);
      await clearQueue();
    }
  });
});

describe('phase 07: chair names, order and states (R11.2 part 1)', () => {
  type Ch = { id: string; position: number; label: string | null; status: string; off_reason: string | null };
  const desk = async () => {
    await as(OWNER);
    return (await one<{ s: { chairs: Ch[] } }>(`select shop_state($1) as s`, [shop]))!.s.chairs;
  };

  it('the owner names chairs and changes their order; staff set break or out of service', async () => {
    await clearQueue();
    const before = await desk();
    expect(before.length).toBeGreaterThan(1);
    const [a, b] = before;
    try {
      await as(WORKER);
      expect(await fails(`select shop_chair_label($1, 'الشباك')`, [a.id])).toMatch(/صاحب المحل|مسموح/);
      await as(OWNER);
      await db.query(`select shop_chair_label($1, '  الشباك  ')`, [a.id]);
      expect(await fails(`select shop_chair_label($1, $2)`, [a.id, 'x'.repeat(31)])).toMatch(/30/);
      await db.query(`select shop_chair_move($1, 1)`, [a.id]);
      let now = await desk();
      expect(now.map((c) => c.id).slice(0, 2)).toEqual([b.id, a.id]);
      expect(now.find((c) => c.id === a.id)!.label).toBe('الشباك');
      expect(await fails(`select shop_chair_move($1, -1)`, [b.id])).toBeNull();   // already first: nothing moves
      expect((await desk())[0].id).toBe(b.id);

      await as(OWNER);
      await db.query(`select shop_chair_state($1, 'out_of_service')`, [a.id]);
      now = await desk();
      expect(now.find((c) => c.id === a.id)).toEqual(expect.objectContaining({ status: 'off', off_reason: 'out_of_service' }));
      expect(await fails(`select shop_chair_state($1, 'nap')`, [a.id])).toMatch(/مش مظبوط/);
      await db.query(`select shop_chair_state($1, 'break')`, [a.id]);
      expect((await desk()).find((c) => c.id === a.id)!.off_reason).toBe('break');
      await db.query(`select shop_chair_state($1, 'free')`, [a.id]);
      expect((await desk()).find((c) => c.id === a.id)).toEqual(expect.objectContaining({ status: 'free', off_reason: null }));

      // the old break switch keeps working and records a break
      await db.query(`select shop_toggle_break($1)`, [a.id]);
      expect((await desk()).find((c) => c.id === a.id)).toEqual(expect.objectContaining({ status: 'off', off_reason: 'break' }));
      await db.query(`select shop_toggle_break($1)`, [a.id]);

      // customers see the name and why a chair is not working
      await db.query(`select shop_chair_state($1, 'out_of_service')`, [a.id]);
      await as(null);
      const slug = (await one<{ s: string }>(`select slug as s from shops where id = $1`, [shop]))!.s;
      const pub = (await one<{ p: { chairs: Ch[] } }>(`select shop_public($1) as p`, [slug]))!.p.chairs;
      expect(pub.find((c) => c.id === a.id)).toEqual(expect.objectContaining({ label: 'الشباك', off_reason: 'out_of_service' }));
      await as(C3);
      expect(await fails(`select shop_chair_state($1, 'free')`, [a.id])).toMatch(/مش مسموح|صاحب المحل|الفريق|مش بتاعك/);
    } finally {
      await as(OWNER);
      await db.query(`update chairs set status = 'free', off_reason = null, label = null where shop_id = $1`, [shop]);
      for (const c of before) await db.query(`update chairs set position = -1 - position where id = $1`, [c.id]);
      for (const c of before) await db.query(`update chairs set position = $2 where id = $1`, [c.id, c.position]);
    }
  });

  it('a busy chair cannot be taken out of service', async () => {
    await clearQueue();
    const [a] = await desk();
    await db.query(`update chairs set status = 'busy' where id = $1`, [a.id]);
    try {
      await as(OWNER);
      expect(await fails(`select shop_chair_state($1, 'break')`, [a.id])).toMatch(/مشغول/);
    } finally { await db.query(`update chairs set status = 'free' where id = $1`, [a.id]); }
  });
});

describe('phase 07: a fixed or a changing worker per chair (R11.2 part 2)', () => {
  type Ch = { id: string; fixed_seat: boolean; seat: string | null };
  const desk = async () => {
    await as(OWNER);
    return (await one<{ s: { chairs: Ch[] } }>(`select shop_state($1) as s`, [shop]))!.s.chairs;
  };

  it('a worker on a changing chair picks today’s seat; their records stay theirs', async () => {
    const [a, b] = await desk();
    expect(a.fixed_seat).toBe(true);
    try {
      await as(OWNER);
      expect(await fails(`select shop_chair_seat($1, 'كرسي 3')`, [a.id])).toMatch(/ثابت/);
      await as(WORKER);
      expect(await fails(`select shop_chair_fixed($1, false)`, [a.id])).toMatch(/صاحب المحل|مسموح/);
      await as(OWNER);
      await db.query(`select shop_chair_fixed($1, false)`, [a.id]);
      await db.query(`select shop_chair_fixed($1, false)`, [b.id]);
      await db.query(`select shop_chair_seat($1, '  كرسي 3 ')`, [a.id]);
      expect((await desk()).find((c) => c.id === a.id)).toEqual(expect.objectContaining({ fixed_seat: false, seat: 'كرسي 3' }));
      // two workers can't sit on the same seat the same day
      expect(await fails(`select shop_chair_seat($1, 'كرسي 3')`, [b.id])).toMatch(/قاعد عليه/);
      // yesterday's seat is gone today
      await db.query(`update chairs set seat_day = seat_day - 1 where id = $1`, [a.id]);
      expect((await desk()).find((c) => c.id === a.id)!.seat).toBeNull();
      expect(await fails(`select shop_chair_seat($1, 'كرسي 3')`, [b.id])).toBeNull();
      // empty = no seat today; back to fixed clears it
      await db.query(`select shop_chair_seat($1, '')`, [b.id]);
      expect((await desk()).find((c) => c.id === b.id)!.seat).toBeNull();
      await db.query(`select shop_chair_seat($1, 'الشباك')`, [b.id]);
      await db.query(`select shop_chair_fixed($1, true)`, [b.id]);
      expect((await desk()).find((c) => c.id === b.id)).toEqual(expect.objectContaining({ fixed_seat: true, seat: null }));
      await as(C3);
      expect(await fails(`select shop_chair_seat($1, 'x')`, [a.id])).toMatch(/مش مسموح|صاحب المحل|الفريق/);
    } finally {
      await db.query(`update chairs set fixed_seat = true, seat = null, seat_day = null where shop_id = $1`, [shop]);
    }
  });
});

describe('phase 07: drag and drop in the queue (R11.4)', () => {
  const order = async () => (await db.query<{ name: string }>(
    `select name from tickets where shop_id = $1 and status = 'queued' order by queue_pos, id`, [shop])).rows.map((r) => r.name);
  const idOf = async (name: string) => (await one<{ id: string }>(
    `select id from tickets where shop_id = $1 and status = 'queued' and name = $2`, [shop, name]))!.id;

  it('staff move a waiting customer before another one or to the end; the customer moved back is told', async () => {
    await clearQueue();
    await db.query(`update chairs set status = 'busy', ticket_id = null, ends_at = now() + interval '60 minutes' where shop_id = $1`, [shop]);
    try {
      await as(OWNER);
      for (const n of ['أ', 'ب', 'ج']) await db.query(`select shop_add_walk_in($1, array['hair'], null, $2)`, [shop, n]);
      expect(await order()).toEqual(['أ', 'ب', 'ج']);
      await db.query(`select shop_queue_reorder($1, $2)`, [await idOf('ج'), await idOf('أ')]);
      expect(await order()).toEqual(['ج', 'أ', 'ب']);
      await db.query(`select shop_queue_reorder($1, null)`, [await idOf('أ')]);
      expect(await order()).toEqual(['ج', 'ب', 'أ']);
      // a new walk-in still joins at the end
      await db.query(`select shop_add_walk_in($1, array['hair'], null, 'د')`, [shop]);
      expect(await order()).toEqual(['ج', 'ب', 'أ', 'د']);
      // a booked customer moved back hears about it
      const r = await request(C2, '[["hair"]]'); await respond(r.request_id, true);
      const name = (await one<{ n: string }>(`select name as n from tickets where id = $1`, [r.ticket_ids[0]]))!.n;
      const before = (await one<{ n: number }>(`select count(*)::int as n from notifications where user_id = $1 and title = 'دورك اتأخر'`, [C2]))!.n;
      await as(OWNER);
      await db.query(`select shop_queue_reorder($1, $2)`, [await idOf('ج'), r.ticket_ids[0]]);   // ج moves later: no customer to tell
      await db.query(`select shop_queue_reorder($1, $2)`, [r.ticket_ids[0], await idOf('ج')]);   // C2 moves earlier: not told
      expect((await one<{ n: number }>(`select count(*)::int as n from notifications where user_id = $1 and title = 'دورك اتأخر'`, [C2]))!.n).toBe(before);
      await db.query(`select shop_queue_reorder($1, null)`, [r.ticket_ids[0]]);   // C2 to the end: told
      expect((await one<{ n: number }>(`select count(*)::int as n from notifications where user_id = $1 and title = 'دورك اتأخر'`, [C2]))!.n).toBe(before + 1);
      expect((await order()).at(-1)).toBe(name);

      expect(await fails(`select shop_queue_reorder($1, $1)`, [await idOf('ب')])).toMatch(/مش مظبوط/);
      await as(C3);
      expect(await fails(`select shop_queue_reorder($1, null)`, [await idOf('ب')])).toMatch(/مش مسموح|صاحب المحل|الفريق/);
    } finally {
      await db.query(`update chairs set status = 'free', ticket_id = null, ends_at = null where shop_id = $1`, [shop]);
      await clearQueue();
    }
  });
});

describe('phase 07: service timer on the desk (R11.5)', () => {
  it('a busy chair tells staff when the service started and who is in it; others see no name', async () => {
    await clearQueue();
    await as(OWNER);
    await db.query(`select shop_add_walk_in($1, array['hair'], null, 'زبون العداد')`, [shop]);
    const tk = (await one<{ id: string; chair_id: string }>(
      `select id, chair_id from tickets where shop_id = $1 and name = 'زبون العداد'`, [shop]))!;
    if (!tk.chair_id) {   // the walk-in waits: start it on the first free chair
      const free = (await one<{ id: string }>(`select id from chairs where shop_id = $1 and status = 'free' order by position limit 1`, [shop]))!.id;
      await db.query(`select shop_start_next($1)`, [free]);
    }
    try {
      const chairs = (await one<{ s: { chairs: { status: string; started_at: string | null; customer: string | null; ends_at: string | null }[] } }>(
        `select shop_state($1) as s`, [shop]))!.s.chairs;
      const c = chairs.find((x) => x.status === 'busy')!;
      expect(c.started_at).toBeTruthy();
      expect(c.customer).toBe('زبون العداد');
      expect(c.ends_at).not.toBeNull();
      await as(C3);
      const pub = (await one<{ s: { chairs: { status: string; started_at: string | null; customer: string | null }[] } }>(
        `select shop_state($1) as s`, [shop]))!.s.chairs.find((x) => x.status === 'busy')!;
      expect(pub.customer).toBeNull();
    } finally {
      await clearQueue();
    }
  });
});

describe('decision 8: chairs are picked on their own, the desk can steer, nobody sits twice', () => {
  it('a free chair takes the next customer, a moved customer waits for their chair, a busy chair takes nobody', async () => {
    await clearQueue();
    await as(OWNER);
    const [a, b] = (await db.query<{ id: string }>(`select id from chairs where shop_id = $1 order by position limit 2`, [shop])).rows.map((r) => r.id);
    expect(b).toBeTruthy();
    await db.query(`update chairs set status = 'off' where shop_id = $1`, [shop]);
    try {
      await db.query(`select shop_add_walk_in($1, array['hair'], null, 'كرسي أول')`, [shop]);
      await db.query(`select shop_add_walk_in($1, array['hair'], null, 'كرسي تاني')`, [shop]);
      const tk = async (name: string) => (await one<{ id: string; status: string; chair_id: string | null }>(
        `select id, status, chair_id from tickets where shop_id = $1 and name = $2 order by created_at desc limit 1`, [shop, name]))!;
      expect((await tk('كرسي أول')).status).toBe('queued');
      // the desk steers the first customer to chair B
      await db.query(`select shop_queue_move($1, $2)`, [(await tk('كرسي أول')).id, b]);
      await db.query(`update chairs set status = 'free' where id = any($1)`, [[a, b]]);
      // any desk action settles the shop first (lock_shop): free chairs take the queue on their own, A skips the one waiting for B
      await db.query(`select settle_shop($1, now())`, [shop]);
      expect((await tk('كرسي تاني')).chair_id).toBe(a);
      expect((await tk('كرسي أول')).chair_id).toBe(b);
      // a chair that already has someone takes nobody else
      expect(await fails(`select shop_start_next($1)`, [a])).toMatch(/مفيش زبون/);
      const twice = await one<{ n: number }>(`select count(*)::int as n from (select ticket_id from chairs where shop_id = $1 and ticket_id is not null
        group by ticket_id having count(*) > 1) x`, [shop]);
      expect(twice).toEqual({ n: 0 });
    } finally {
      await clearQueue();
    }
  });
});

describe('phase 08: service categories (R13.5)', () => {
  it('the owner groups services into categories; the desk and the shop page see them; nobody else may set them', async () => {
    await as(OWNER);
    const slug = (await one<{ slug: string }>(`select slug from shops where id = $1`, [shop]))!.slug;
    const cats = async () => Object.fromEntries((await one<{ l: { key: string; category: string | null }[] }>(
      `select shop_service_list($1) as l`, [shop]))!.l.map((x) => [x.key, x.category]));
    try {
      expect(await one(`select shop_service_category_set($1, 'hair', '  قص   وتسريح ') as c`, [shop])).toEqual({ c: 'قص وتسريح' });
      await db.query(`select shop_service_category_set($1, 'beard', 'دقن')`, [shop]);
      expect(await cats()).toMatchObject({ hair: 'قص وتسريح', beard: 'دقن' });
      expect(await fails(`select shop_service_category_set($1, 'hair', $2)`, [shop, 'ت'.repeat(31)])).toMatch(/30 حرف/);
      expect(await fails(`select shop_service_category_set($1, 'no-such-service', 'x')`, [shop])).toMatch(/مش موجودة/);
      await as(C3);
      const pub = (await one<{ p: { services: { key: string; category: string | null }[] } }>(`select shop_public($1) as p`, [slug]))!.p.services;
      expect(pub.find((x) => x.key === 'hair')?.category).toBe('قص وتسريح');
      expect(await fails(`select shop_service_category_set($1, 'hair', 'x')`, [shop])).toMatch(/صاحب المحل|مسموح/);
      await as(WORKER);
      expect(await fails(`select shop_service_category_set($1, 'hair', 'x')`, [shop])).toMatch(/صاحب المحل|مسموح/);
      await as(OWNER);
      expect(await one(`select shop_service_category_set($1, 'beard', '') as c`, [shop])).toEqual({ c: null });
      expect((await cats()).beard).toBeNull();
    } finally {
      await as(OWNER);
      await db.query(`delete from shop_service_categories where shop_id = $1`, [shop]);
    }
  });
});

describe('phase 08: price per worker (R13.5)', () => {
  it('a barber\'s own price is used wherever that barber is chosen; the shop price everywhere else', async () => {
    // a failing call inside the transaction needs its own savepoint
    const sp = async (sql: string, params: unknown[] = []) => {
      await db.query('savepoint worker_price');
      const e = await fails(sql, params);
      await db.query(e ? 'rollback to savepoint worker_price' : 'release savepoint worker_price');
      return e;
    };
    await db.query('begin');
    try {
      await as(OWNER);
      const base = (await one<{ p: number }>(`select svc_price(s, 'hair') as p from shops s where id = $1`, [shop]))!.p;
      const chairs = (await db.query<{ id: string; barber_name: string }>(
        `select id, barber_name from chairs where shop_id = $1 order by position`, [shop])).rows;
      const [a, b] = chairs;
      const special = base + 35;
      await db.query(`select shop_worker_price_set($1, 'hair', $2)`, [a.id, special]);
      await db.query(`select shop_worker_price_set($1, 'hair', $2)`, [a.id, special]);   // the same price again: no change

      // anyone may read a visible shop's prices; only the owner sets them
      await as(C3);
      const list = (await one<{ l: { chair_id: string; key: string; price: number }[] }>(`select shop_worker_prices($1) as l`, [shop]))!.l;
      expect(list).toEqual([expect.objectContaining({ chair_id: a.id, key: 'hair', price: special })]);
      expect(await sp(`select shop_worker_price_set($1, 'hair', 50)`, [a.id])).toMatch(/صاحب المحل|مسموح/);
      await as(WORKER);
      expect(await sp(`select shop_worker_price_set($1, 'hair', 50)`, [a.id])).toMatch(/صاحب المحل|مسموح/);
      await as(OWNER);
      expect(await sp(`select shop_worker_price_set($1, 'hair', 200000)`, [a.id])).toMatch(/السعر/);
      expect(await sp(`select shop_worker_price_set($1, 'no-such-service', 50)`, [a.id])).toMatch(/مش موجودة/);
      expect(await one(`select has_function_privilege('anon', 'svc_price_for(shops, text, uuid)', 'execute') as x`)).toEqual({ x: false });

      // the desk: walk-in and desk booking with the chosen chair
      const price = async (id: string) => (await one<{ p: number }>(`select price as p from tickets where id = $1`, [id]))!.p;
      expect(await price((await one<{ id: string }>(`select shop_add_walk_in($1, array['hair'], $2) as id`, [shop, a.id]))!.id)).toBe(special);
      expect(await price((await one<{ id: string }>(`select shop_add_walk_in($1, array['hair'], $2) as id`, [shop, b.id]))!.id)).toBe(base);
      expect(await price((await one<{ id: string }>(`select shop_add_walk_in($1, array['hair']) as id`, [shop]))!.id)).toBe(base);
      expect(await price((await one<{ id: string }>(`select (shop_desk_book($1, 'زبون سعر الحلاق', null, array['hair'], null, $2))->>'id' as id`, [shop, a.id]))!.id)).toBe(special);

      // a customer booking: each person's chosen barber
      await db.query(`update tickets set status = 'cancelled' where customer_id = $1 and status in ('requested', 'booked', 'queued', 'called', 'serving')`, [C1]);
      await as(C1);
      const at = (await one<{ t: string }>(`select ((date_trunc('day', now() at time zone 'Africa/Cairo') + interval '1 day 13 hours') at time zone 'Africa/Cairo')::text as t`))!.t;
      const members = JSON.stringify([{ services: ['hair'], chair_id: a.id }, { services: ['hair'], chair_id: b.id }]);
      const r = (await one<{ r: { request_id: string } }>(`select book($1, $2::jsonb, null, 'walk', 10, null, $3::timestamptz) as r`, [shop, members, at]))!.r;
      expect((await db.query<{ price: number }>(`select price from tickets where group_id = $1 order by group_index`, [r.request_id])).rows.map((x) => x.price))
        .toEqual([special, base]);

      // the POS: the one worker on a line sets its price; a shared line or no worker keeps the shop price
      await as(OWNER);
      const lines = JSON.stringify([{ kind: 'service', key: 'hair', worker: a.barber_name },
        { kind: 'service', key: 'hair', worker: `${a.barber_name} + ${b.barber_name}` }, { kind: 'service', key: 'hair' }]);
      const sale = (await one<{ r: { items: { price: number }[]; total: number } }>(`select pos_sell($1, 'worker-price-0001', $2::jsonb) as r`, [shop, lines]))!.r;
      expect(sale.items.map((x) => x.price)).toEqual([special, base, base]);
      expect(sale.total).toBe(special + base * 2);

      // cleared: back to the shop price; every change is in the shop log
      await db.query(`select shop_worker_price_set($1, 'hair', 0)`, [a.id]);
      expect((await one<{ l: unknown[] }>(`select shop_worker_prices($1) as l`, [shop]))!.l).toEqual([]);
      expect(await price((await one<{ id: string }>(`select shop_add_walk_in($1, array['hair'], $2) as id`, [shop, a.id]))!.id)).toBe(base);
      const log = (await one<{ l: { action: string }[] }>(`select shop_audit_log($1) as l`, [shop]))!.l.map((x) => x.action);
      expect(log).toEqual(expect.arrayContaining(['shop_worker_prices.insert', 'shop_worker_prices.delete']));
      expect(log.filter((x) => x === 'shop_worker_prices.update')).toHaveLength(0);
    } finally {
      await db.query('rollback');
      await as(OWNER);
    }
  });
});

describe('phase 08: service bundles and options (R13.5)', () => {
  it('a bundle price applies to exactly its services; the POS splits it into service lines; add-ons are sold at their price', async () => {
    const sp = async (sql: string, params: unknown[] = []) => {
      await db.query('savepoint extras');
      const e = await fails(sql, params);
      await db.query(e ? 'rollback to savepoint extras' : 'release savepoint extras');
      return e;
    };
    await db.query('begin');
    try {
      await as(OWNER);
      const p = async (k: string) => (await one<{ p: number }>(`select svc_price(s, $2) as p from shops s where id = $1`, [shop, k]))!.p;
      const hair = await p('hair'); const beard = await p('beard');
      const deal = hair + beard - 15;
      // only the owner, only offered services, 2 – 6 of them
      expect(await sp(`select shop_bundle_save($1, null, 'باقة', array['hair'], 50)`, [shop])).toMatch(/2 لـ 6/);
      expect(await sp(`select shop_bundle_save($1, null, 'باقة', array['hair', 'no-such'], 50)`, [shop])).toMatch(/مش موجودة/);
      expect(await sp(`select shop_bundle_save($1, null, 'باقة', array['hair', 'beard'], 0)`, [shop])).toMatch(/السعر/);
      const bundle = (await one<{ id: string }>(`select shop_bundle_save($1, null, 'قص ودقن', array['beard', 'hair', 'hair'], $2) as id`, [shop, deal]))!.id;
      await as(WORKER);
      expect(await sp(`select shop_bundle_save($1, null, 'باقة العامل', array['hair', 'beard'], 50)`, [shop])).toMatch(/صاحب المحل|مسموح/);
      await as(OWNER);
      const opt = (await one<{ id: string }>(`select shop_option_save($1, null, 'hair', 'شعر طويل', 20) as id`, [shop]))!.id;
      expect(await sp(`select shop_option_save($1, null, 'hair', 'شعر طويل', 30)`, [shop])).toMatch(/نفس الاسم/);

      // anyone sees the active ones
      await as(C3);
      const ex = (await one<{ e: { bundles: { id: string; price: number; regular: number }[]; options: { id: string; price: number }[] } }>(`select shop_extras($1) as e`, [shop]))!.e;
      expect(ex.bundles).toEqual([expect.objectContaining({ id: bundle, price: deal, regular: hair + beard })]);
      expect(ex.options).toEqual([expect.objectContaining({ id: opt, price: 20 })]);

      // the bundle price where the services are exactly the bundle's
      await as(OWNER);
      const price = async (id: string) => (await one<{ p: number }>(`select price as p from tickets where id = $1`, [id]))!.p;
      expect(await price((await one<{ id: string }>(`select shop_add_walk_in($1, array['hair', 'beard']) as id`, [shop]))!.id)).toBe(deal);
      expect(await price((await one<{ id: string }>(`select shop_add_walk_in($1, array['hair']) as id`, [shop]))!.id)).toBe(hair);
      expect(await price((await one<{ id: string }>(`select (shop_desk_book($1, 'زبون الباقة', null, array['beard', 'hair']))->>'id' as id`, [shop]))!.id)).toBe(deal);
      await db.query(`update tickets set status = 'cancelled' where customer_id = $1 and status in ('requested', 'booked', 'queued', 'called', 'serving')`, [C2]);
      await as(C2);
      const at = (await one<{ t: string }>(`select ((date_trunc('day', now() at time zone 'Africa/Cairo') + interval '1 day 14 hours') at time zone 'Africa/Cairo')::text as t`))!.t;
      const r = (await one<{ r: { request_id: string } }>(`select book($1, '[["hair","beard"]]'::jsonb, null, 'walk', 10, null, $2::timestamptz) as r`, [shop, at]))!.r;
      expect((await one<{ p: number }>(`select price as p from tickets where group_id = $1`, [r.request_id]))!.p).toBe(deal);

      // the POS: the bundle becomes its service lines; the add-on is its own line
      await as(OWNER);
      const sale = (await one<{ r: { items: { kind: string; key?: string; price: number; bundle?: string; worker?: string }[]; total: number } }>(
        `select pos_sell($1, 'bundle-sale-0001', $2::jsonb) as r`,
        [shop, JSON.stringify([{ kind: 'bundle', bundle_id: bundle, worker: 'سيد' }, { kind: 'option', option_id: opt }])]))?.r;
      if (!sale) throw new Error('no sale');
      expect(sale.items.filter((x) => x.bundle === 'قص ودقن').map((x) => x.key).sort()).toEqual(['beard', 'hair']);
      expect(sale.items.filter((x) => x.bundle).reduce((a, x) => a + x.price, 0)).toBe(deal);
      expect(sale.items.find((x) => x.kind === 'custom')).toMatchObject({ price: 20 });
      expect(sale.total).toBe(deal + 20);
      // a cashier can't change an add-on's price; an inactive bundle can't be sold
      await db.query(`select shop_bundle_save($1, $2, 'قص ودقن', array['hair', 'beard'], $3, false)`, [shop, bundle, deal]);
      expect(await sp(`select pos_sell($1, 'bundle-sale-0002', $2::jsonb)`, [shop, JSON.stringify([{ kind: 'bundle', bundle_id: bundle }])])).toMatch(/مش متاحة/);
      expect(await price((await one<{ id: string }>(`select shop_add_walk_in($1, array['hair', 'beard']) as id`, [shop]))!.id)).toBe(hair + beard);
      await as(C3);
      expect((await one<{ e: { bundles: unknown[] } }>(`select shop_extras($1) as e`, [shop]))!.e.bundles).toEqual([]);
      await as(OWNER);
      await db.query(`select shop_option_delete($1)`, [opt]);
      await db.query(`select shop_bundle_delete($1)`, [bundle]);
      const log = (await one<{ l: { action: string }[] }>(`select shop_audit_log($1) as l`, [shop]))!.l.map((x) => x.action);
      expect(log).toEqual(expect.arrayContaining(['shop_bundles.insert', 'shop_bundles.delete', 'shop_service_options.insert']));
    } finally {
      await db.query('rollback');
      await as(OWNER);
    }
  });
});

describe('phase 15: areas, banners and terms re-consent (R25.6)', () => {
  it('admins manage areas and banners; every account accepts a new terms version again', async () => {
    const sp = async (sql: string, params: unknown[] = []) => {
      await db.query('savepoint r256');
      const e = await fails(sql, params);
      await db.query(e ? 'rollback to savepoint r256' : 'release savepoint r256');
      return e;
    };
    // a plain customer of its own: earlier tests make the shared customers staff somewhere
    const CX = '00000000-0000-0000-0000-0000000256c1';
    await db.query('begin');
    try {
      await db.query('insert into auth.users values ($1)', [CX]);
      await as(CX); await one(`select ensure_profile('زبون الشروط', '01099990256')`);
      // areas: admin only; anyone reads the active ones
      await as(CX);
      expect(await sp(`select admin_area_save(null, 'المعادي')`)).toMatch(/مسموح/);
      await as(ADMIN);
      const a = (await one<{ id: string }>(`select admin_area_save(null, '  مدينة   نصر ', 'Nasr City', 2) as id`))!.id;
      await db.query(`select admin_area_save(null, 'الدقي', 'Dokki', 1, false)`);
      expect(await sp(`select admin_area_save(null, 'مدينة نصر')`)).toMatch(/موجودة/);
      await as(null);
      expect((await one<{ l: { id: string; name: string }[] }>(`select areas_public() as l`))!.l).toEqual([expect.objectContaining({ id: a, name: 'مدينة نصر' })]);

      // banners: by audience and time window; the link must be https or a path
      await as(ADMIN);
      expect(await sp(`select admin_banner_save(null, 'عرض', '', 'javascript:alert(1)', 'everyone', now(), now() + interval '1 day')`)).toMatch(/الرابط/);
      // «//site» is another website in a browser, not a page of احلقلي
      expect(await sp(`select admin_banner_save(null, 'عرض', '', '//evil.example', 'everyone', now(), now() + interval '1 day')`)).toMatch(/الرابط/);
      expect(await sp(`insert into platform_banners (text_ar, link, ends_at) values ('عرض', '//evil.example', now() + interval '1 day')`)).toMatch(/link_check/);
      expect(await sp(`select admin_banner_save(null, 'عرض', '', null, 'everyone', now(), now() + interval '200 days')`)).toMatch(/180/);
      await db.query(`select admin_banner_save(null, 'للزباين', 'For customers', '/explore', 'customers', now() - interval '1 minute', now() + interval '1 day')`);
      await db.query(`select admin_banner_save(null, 'للحلاقين', '', 'https://ehlaqly.com/barber', 'barbers', now() - interval '1 minute', now() + interval '1 day')`);
      await db.query(`select admin_banner_save(null, 'بكرة', '', null, 'everyone', now() + interval '1 day', now() + interval '2 days')`);
      const texts = async (uid: string | null) => { await as(uid); return (await one<{ l: { text_ar: string }[] }>(`select banners_now() as l`))!.l.map((x) => x.text_ar); };
      expect(await texts(CX)).toEqual(['للزباين']);
      expect(await texts(null)).toEqual(['للزباين']);
      expect(await texts(OWNER)).toEqual(['للحلاقين']);

      // terms: a new version asks every account again; an old version can't be accepted
      await as(CX);
      await db.query(`select accept_terms('2026-11')`);
      expect((await one<{ s: { needs: boolean } }>(`select my_terms_status() as s`))!.s.needs).toBe(false);
      expect(await sp(`select admin_set_terms_version('2027-01', 'تغيير في سياسة الخصوصية')`)).toMatch(/مسموح/);
      await as(ADMIN);
      expect(await sp(`select admin_set_terms_version('2026-10', 'نسخة قديمة جدا')`)).toMatch(/بعد/);
      await db.query(`select admin_set_terms_version('2027-01', 'تغيير في سياسة الخصوصية')`);
      await as(CX);
      expect((await one<{ s: { needs: boolean; required: string; summary: string } }>(`select my_terms_status() as s`))!.s)
        .toMatchObject({ needs: true, required: '2027-01', summary: 'تغيير في سياسة الخصوصية' });
      expect(await sp(`select accept_terms('2026-11')`)).toMatch(/أحدث/);
      await db.query(`select accept_terms('2027-01')`);
      expect((await one<{ s: { needs: boolean } }>(`select my_terms_status() as s`))!.s.needs).toBe(false);
      expect(await one(`select count(*)::int as n from platform_audit_log where target_table in ('platform_areas', 'platform_banners')`)).toEqual({ n: 5 });
    } finally {
      await db.query('rollback');
      await as(OWNER);
    }
  });
});

describe('scheduled platform group notices (R25.7)', () => {
  it('restricts dispatch, preserves the template version, uses saved language, and respects offers settings', async () => {
    await db.query('begin');
    try {
      await as(C1);
      await db.query('savepoint notice_denied');
      expect(await fails('select admin_platform_notices()')).toMatch(/مش مسموح/);
      await db.query('rollback to savepoint notice_denied');
      expect(await one(`select
        has_function_privilege('anon','dispatch_platform_notices()','execute') as anon,
        has_function_privilege('authenticated','dispatch_platform_notices()','execute') as member,
        has_function_privilege('service_role','dispatch_platform_notices()','execute') as server`))
        .toEqual({ anon: false, member: false, server: true });

      await as(ADMIN);
      const t = (await one<{ id: string }>(`select admin_notice_template_save(null,'Fixture group','تنبيه التجربة','Fixture alert','النص الأول','First body') as id`))!.id;
      const first = '00000000-0000-0000-0000-000000000a11';
      const cancel = '00000000-0000-0000-0000-000000000a12';
      for (const id of [first, cancel]) {
        await db.query(`select admin_notice_schedule($1,$2,'customers',now() + interval '1 minute')`, [id, t]);
      }
      expect(await one(`select admin_notice_schedule($1,$2,'customers',now() + interval '1 minute') as id`, [first, t])).toEqual({ id: first });
      await db.query('select admin_notice_cancel($1)', [cancel]);
      await db.query(`select admin_notice_template_save($1,'Fixture group','تنبيه معدل','Edited alert','نص جديد','New body')`, [t]);
      expect(await one(`select dispatch_platform_notices() as queued`)).toEqual({ queued: 0 });

      await db.query(`insert into user_settings(user_id,prefs)
        select id,'{"notify":{"announcements":false}}'::jsonb from profiles where role='customer'
        on conflict(user_id) do update set prefs=excluded.prefs`);
      const ar = '00000000-0000-0000-0000-000000000b11';
      const en = '00000000-0000-0000-0000-000000000b12';
      const optedOut = '00000000-0000-0000-0000-000000000b13';
      for (const [id, prefs] of [[ar, { lang: 'ar' }], [en, { lang: 'en' }], [optedOut, { notify: { offers: false } }]] as const) {
        await db.query('insert into auth.users(id) values ($1)', [id]);
        await db.query('insert into profiles(id) values ($1)', [id]);
        await db.query(`insert into user_settings(user_id,prefs) values ($1,$2)
          on conflict(user_id) do update set prefs=excluded.prefs`, [id, JSON.stringify(prefs)]);
      }
      await db.query(`update platform_notice_schedule set scheduled_at=now() where id in ($1,$2)`, [first, cancel]);
      expect(await one(`select dispatch_platform_notices() as queued`)).toEqual({ queued: 2 });
      expect(await one(`select dispatch_platform_notices() as queued`)).toEqual({ queued: 0 });
      expect((await db.query(`select user_id,title,body from notifications
        where kind='announcement' and title in ('تنبيه التجربة','Fixture alert','تنبيه معدل','Edited alert') order by user_id`)).rows).toEqual([
        { user_id: ar, title: 'تنبيه التجربة', body: 'النص الأول' },
        { user_id: en, title: 'Fixture alert', body: 'First body' },
      ]);
      expect(await one(`select queued,dispatched_at is not null as ready from platform_notice_schedule where id=$1`, [first]))
        .toEqual({ queued: 2, ready: true });
    } finally {
      await db.query('rollback');
    }
  });

  it('L07-03: carries the template link to every notice, and the tick sends due notices (internal only)', async () => {
    await db.query('begin');
    try {
      expect(await one(`select
        has_function_privilege('authenticated','platform_notices_tick()','execute') as member,
        has_function_privilege('anon','admin_notice_template_save(uuid,text,text,text,text,text,text)','execute') as anon`))
        .toEqual({ member: false, anon: false });
      await as(ADMIN);
      await db.query('savepoint bad_link');
      expect(await fails(`select admin_notice_template_save(null,'Bad link','عنوان','Title','نص','Body','https://evil.example')`)).toMatch(/check constraint/);
      await db.query('rollback to savepoint bad_link');
      const play = '/play';   // next.config.ts redirects it to the Google Play listing
      const t = (await one<{ id: string }>(`select admin_notice_template_save(null,'Play launch','احلقلي على Google Play','Ehlaqly on Google Play','نزّله دلوقتي','Get it now',$1) as id`, [play]))!.id;
      const job = '00000000-0000-0000-0000-000000000c11';
      await db.query(`select admin_notice_schedule($1,$2,'everyone',now() + interval '1 minute')`, [job, t]);
      const reader = '00000000-0000-0000-0000-000000000c12';
      await db.query('insert into auth.users(id) values ($1)', [reader]);
      await db.query('insert into profiles(id) values ($1)', [reader]);
      await db.query(`update platform_notice_schedule set scheduled_at=now() where id=$1`, [job]);
      await db.query('select platform_notices_tick()');
      expect(await one(`select url from notifications where user_id=$1 and kind='announcement'`, [reader])).toEqual({ url: play });
      expect(await one(`select dispatched_at is not null as done, url from platform_notice_schedule where id=$1`, [job])).toEqual({ done: true, url: play });
    } finally {
      await db.query('rollback');
    }
  });
});

describe('how far a scheduled notice got (Admin 2.0 §19)', () => {
  it('counts reached, no device, failed and waiting per notice; older notices show none', async () => {
    await db.query('begin');
    try {
      expect(await one(`select has_function_privilege('anon','push_reached(bigint[])','execute') as anon,
        has_function_privilege('authenticated','push_reached(bigint[])','execute') as member,
        has_function_privilege('service_role','push_reached(bigint[])','execute') as server`)).toEqual({ anon: false, member: false, server: true });
      await as(ADMIN);
      const t = (await one<{ id: string }>(`select admin_notice_template_save(null,'Delivery','إعلان','News','النص','Body') as id`))!.id;
      const job = '00000000-0000-0000-0000-000000000c21';
      await db.query(`select admin_notice_schedule($1,$2,'customers',now() + interval '1 minute')`, [job, t]);
      await db.query(`insert into user_settings(user_id,prefs)
        select id,'{"notify":{"announcements":false}}'::jsonb from profiles where role='customer'
        on conflict(user_id) do update set prefs=excluded.prefs`);
      const people = [1, 2, 3, 4].map((i) => `00000000-0000-0000-0000-000000000c3${i}`);
      for (const id of people) {
        await db.query('insert into auth.users(id) values ($1)', [id]);
        await db.query('insert into profiles(id) values ($1)', [id]);
      }
      const delivery = async () => (await one<{ d: unknown }>(`select x->'delivery' as d
        from jsonb_array_elements(admin_platform_notices()->'schedule') x where x->>'id' = $1`, [job]))!.d;
      expect(await delivery()).toBeNull();
      await db.query('update platform_notice_schedule set scheduled_at=now() where id=$1', [job]);
      await db.query('select platform_notices_tick()');
      expect(await delivery()).toEqual({ reached: 0, no_device: 0, failed: 0, waiting: 4 });
      const ids = (await db.query<{ id: number }>('select id from notifications where notice_id=$1 order by id', [job])).rows.map((r) => Number(r.id));
      expect(ids).toHaveLength(4);
      await db.query(`select push_finish(array[$1,$2]::bigint[], '{}')`, [ids[0], ids[1]]);
      await db.query('select push_reached(array[$1]::bigint[])', [ids[0]]);
      await db.query('update notifications set failed_at=now() where id=$1', [ids[2]]);
      expect(await delivery()).toEqual({ reached: 1, no_device: 1, failed: 1, waiting: 1 });
      // a booking message is never counted as an announcement
      const booking = (await one<{ id: number }>(`insert into notifications (user_id, kind, title, body) values ($1, 'bell', 't', 'b') returning id`, [people[0]]))!.id;
      await db.query('select push_reached(array[$1]::bigint[])', [booking]);
      expect(await one('select reached_at from notifications where id=$1', [booking])).toEqual({ reached_at: null });
      await db.query('delete from notifications where notice_id=$1', [job]);
      expect(await delivery()).toBeNull();
    } finally {
      await db.query('rollback');
    }
  });
});

describe('per-shop plan and limits by the platform team (R25.3 part 2)', () => {
  it('overrides one shop\'s limits and plan with a reason, logs both, and refuses everyone else', async () => {
    await db.query('begin');
    try {
      const planNow = async () => (await one<{ plan: string }>('select plan from subscriptions where shop_id=$1', [shop]))!.plan;
      const from = await planNow();
      const base = (await one<{ t: number | null; c: number | null }>(
        'select monthly_tickets as t, max_chairs as c from plans where key=$1', [from]))!;
      const chairs = (await one<{ n: number }>('select count(*)::int as n from chairs where shop_id=$1', [shop]))!.n;

      await as(C1);
      await db.query('savepoint plan_denied');
      expect(await fails(`select admin_shop_set_limits($1, null, null, 5, 'سبب كافي')`, [shop])).toMatch(/مش مسموح/);
      await db.query('rollback to savepoint plan_denied');
      await db.query('savepoint plan_denied2');
      expect(await fails(`select admin_shop_set_plan($1, 'chain', 'سبب كافي')`, [shop])).toMatch(/مش مسموح/);
      await db.query('rollback to savepoint plan_denied2');
      expect(await one(`select
        has_table_privilege('authenticated','shop_plan_overrides','select') as overrides,
        has_table_privilege('authenticated','shop_plan_admin_changes','select') as changes,
        has_function_privilege('anon','admin_shop_set_plan(uuid,text,text)','execute') as anon_plan,
        has_function_privilege('authenticated','plan_for_shop(uuid,text)','execute') as helper`))
        .toEqual({ overrides: false, changes: false, anon_plan: false, helper: false });

      await as(ADMIN);
      await db.query('savepoint no_reason');
      expect(await fails(`select admin_shop_set_limits($1, null, null, 5, '  ')`, [shop])).toMatch(/سبب/);
      await db.query('rollback to savepoint no_reason');

      // a smaller chair limit and a monthly limit just for this shop
      await db.query(`select admin_shop_set_limits($1, null, $2, 7, ' عرض خاص ')`, [shop, chairs]);
      expect(await one('select ticket_limit($1) as n', [shop])).toEqual({ n: 7 });
      expect(await one('select (shop_plan($1)).max_chairs as c', [shop])).toEqual({ c: chairs });
      await db.query('savepoint chair_limit');
      const err = await db.query(`insert into chairs (shop_id, position, barber_name) values ($1, 300, 'زيادة')`, [shop])
        .then(() => null, (e: { hint?: string }) => e);
      expect(err?.hint).toBe('plan_limit');
      await db.query('rollback to savepoint chair_limit');
      const row = (await one<{ list: { id: string; limit: number; overrides: { monthly_tickets: number; reason: string } }[] }>(
        'select admin_shops() as list'))!.list.find((s) => s.id === shop)!;
      expect(row).toMatchObject({ limit: 7, overrides: { monthly_tickets: 7, reason: 'عرض خاص' } });
      await as(OWNER);
      expect(await one('select (shop_entitlements($1)->>\'monthly_tickets\')::int as t', [shop])).toEqual({ t: 7 });
      expect(await one(`select (x->>'limit')::int as t from jsonb_array_elements(my_shops()) x where x->>'id'=$1`, [shop])).toEqual({ t: 7 });

      // all empty: back to the plan
      await as(ADMIN);
      await db.query(`select admin_shop_set_limits($1, null, null, null, 'رجوع للباقة')`, [shop]);
      expect(await one('select ticket_limit($1) as n, (shop_plan($1)).max_chairs as c', [shop])).toEqual({ n: base.t, c: base.c });
      expect(await one('select count(*)::int as n from shop_plan_overrides where shop_id=$1', [shop])).toEqual({ n: 0 });

      // the plan itself, for the running period
      await db.query(`select admin_shop_set_plan($1, 'chain', 'ترقية من الإدارة')`, [shop]);
      expect(await planNow()).toBe('chain');
      await db.query(`select admin_shop_set_plan($1, 'chain', 'نفس الباقة')`, [shop]);   // no change, no log line
      await db.query(`select admin_shop_set_limits($1, 0, null, null, 'من غير عمال')`, [shop]);
      const workers = (await one<{ n: number }>('select plan_worker_count($1) as n', [shop]))!.n;
      if (workers > 0) {
        await db.query('savepoint too_many');
        expect(await fails(`select admin_shop_set_plan($1, $2, 'تخفيض')`, [shop, from])).toMatch(/عدد العمال/);
        await db.query('rollback to savepoint too_many');
      }
      await db.query(`select admin_shop_set_limits($1, null, null, null, 'رجوع للباقة')`, [shop]);
      await db.query(`select admin_shop_set_plan($1, $2, 'رجوع للباقة الأصلية')`, [shop, from]);
      expect(await planNow()).toBe(from);

      // one transaction: created_at ties, so compare as a sorted list
      const log = (await db.query<{ r: string }>(`select concat_ws('|', kind, from_plan, to_plan, max_staff, monthly_tickets) as r
        from shop_plan_admin_changes where shop_id=$1`, [shop])).rows.map((x) => x.r).sort();
      expect(log).toEqual(['limits', 'limits', 'limits|0', 'limits|7', `plan|${from}|chain`, `plan|chain|${from}`].sort());
      expect(await one(`select count(*)::int as n from platform_audit_log where target_table='shop_plan_overrides'`)).toEqual({ n: 4 });
    } finally {
      await db.query('rollback');
    }
  });
});

describe('phase 15: least privilege and OTP replay (R27.4)', () => {
  const rows = async <T,>(sql: string) => (await db.query<T>(sql)).rows;
  const BROWSER = `('anon', 'authenticated')`;

  it('keeps RLS on every table and a fixed search_path on every SECURITY DEFINER function', async () => {
    expect(await rows(`select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity`)).toEqual([]);
    expect(await rows(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prosecdef
        and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')`)).toEqual([]);
  });

  it('gives browser roles read-only access to an exact list of tables, and never a secret column', async () => {
    const tables = await rows<{ grantee: string; table_name: string; p: string }>(`select grantee, table_name,
      string_agg(distinct privilege_type, ',' order by privilege_type) p from information_schema.role_table_grants
      where grantee in ${BROWSER} and table_schema = 'public' group by 1, 2 order by 1, 2`);
    expect(tables).toEqual([
      { grantee: 'anon', table_name: 'eg_cities', p: 'SELECT' },          // #304: the governorate and city lists
      { grantee: 'anon', table_name: 'eg_governorates', p: 'SELECT' },
      { grantee: 'anon', table_name: 'review_suggestions', p: 'SELECT' },
      { grantee: 'anon', table_name: 'service_catalog', p: 'SELECT' },
      { grantee: 'authenticated', table_name: 'booking_chat_events', p: 'SELECT' },   // Realtime signal only (no content), RLS: the two sides
      { grantee: 'authenticated', table_name: 'eg_cities', p: 'SELECT' },
      { grantee: 'authenticated', table_name: 'eg_governorates', p: 'SELECT' },
      { grantee: 'authenticated', table_name: 'notifications', p: 'SELECT' },
      { grantee: 'authenticated', table_name: 'profiles', p: 'SELECT' },
      { grantee: 'authenticated', table_name: 'push_tokens', p: 'DELETE,INSERT,SELECT,UPDATE' },
      { grantee: 'authenticated', table_name: 'review_suggestions', p: 'SELECT' },
      { grantee: 'authenticated', table_name: 'service_catalog', p: 'SELECT' },
      { grantee: 'authenticated', table_name: 'user_settings', p: 'SELECT' },
    ]);
    // no other writes, table or column level: every change goes through a SECURITY DEFINER function
    // (push_tokens: a phone saves its own token; RLS policy push_own)
    expect(await rows(`select grantee, table_name, column_name, privilege_type from information_schema.column_privileges
      where grantee in ${BROWSER} and table_schema = 'public' and privilege_type <> 'SELECT' and table_name <> 'push_tokens'`)).toEqual([]);
    // a new table starts closed to the browser
    await db.query('begin');
    try {
      await db.query('create table r274_new (id int)');
      expect(await one(`select has_table_privilege('anon', 'r274_new', 'select') a, has_table_privilege('authenticated', 'r274_new', 'select') u`))
        .toEqual({ a: false, u: false });
    } finally { await db.query('rollback'); }
    const secret = await rows<{ t: string }>(`select table_name || '.' || column_name as t from information_schema.column_privileges
      where grantee in ${BROWSER} and table_schema = 'public' and (
        (table_name = 'shops' and column_name = 'invite_code')
        or (table_name = 'chairs' and column_name in ('profile_id', 'commission_pct'))
        or (table_name = 'reviews' and column_name = 'customer_id')
        or column_name ~ '(phone|code_hash|password|token|secret|(^|_)ip)$')
      -- a signed-in person reads only their own row of these two (RLS profile_own, push_own)
      and not (grantee = 'authenticated' and table_name || '.' || column_name in ('profiles.phone', 'push_tokens.token'))`);
    expect(secret).toEqual([]);
    expect(await rows(`select tablename, qual from pg_policies where schemaname = 'public' and tablename in ('profiles', 'push_tokens') and cmd in ('SELECT', 'ALL') order by 1, 2`))
      .toEqual([
        { tablename: 'profiles', qual: '( SELECT session_alive() AS session_alive)' },
        { tablename: 'profiles', qual: '((id = auth.uid()) OR is_admin())' },
        { tablename: 'push_tokens', qual: '( SELECT session_alive() AS session_alive)' },
        { tablename: 'push_tokens', qual: '(user_id = auth.uid())' },
      ]);
    for (const t of ['otp_codes', 'rate_hits', 'platform_audit_log', 'app_settings', 'invoices', 'receipts', 'profiles', 'shop_custom_roles', 'shop_bundles', 'platform_banners', 'platform_areas']) {
      const r = await one<{ a: boolean; u: boolean }>(`select has_table_privilege('anon', $1, 'select,insert,update,delete') a,
        has_table_privilege('authenticated', $1, 'insert,update,delete') u`, [t]);
      expect([t, r]).toEqual([t, { a: false, u: false }]);
    }
  });

  it('keeps internal helpers and every trigger function out of reach of browser roles', async () => {
    const open = await rows<{ proname: string }>(`select distinct p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and (p.prorettype = 'trigger'::regtype or p.proname in ('settle_invoice', 'notify_user', 'rate_take',
        'rate_cleanup', 'auth_user_id_by_email', 'shop_role_perms', 'svc_price_for', 'bundle_price'))
        and (has_function_privilege('anon', p.oid, 'execute') or has_function_privilege('authenticated', p.oid, 'execute'))`);
    expect(open).toEqual([]);
    // admin functions are not open to signed-out visitors
    expect(await rows(`select p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname like 'admin\_%' and has_function_privilege('anon', p.oid, 'execute')`)).toEqual([]);
  });

  it('lets one code check win the try and one use win the code (the statements checkCode sends)', async () => {
    await db.query('begin');
    try {
      const id = (await one<{ id: string }>(`insert into otp_codes (phone, purpose, code_hash, expires_at)
        values ('+201099990001', 'signup', 'x', now() + interval '10 minutes') returning id`))!.id;
      // two checks read attempts = 0 at the same moment; the compare-and-set lets only the first one take the try
      const take = () => db.query(`update otp_codes set attempts = 0 + 1 where id = $1 and attempts = 0 and consumed_at is null returning id`, [id]);
      expect((await take()).rows.length).toBe(1);
      expect((await take()).rows.length).toBe(0);
      // a right code used twice (replay): only the first use consumes it
      const consume = () => db.query(`update otp_codes set consumed_at = now() where id = $1 and consumed_at is null returning id`, [id]);
      expect((await consume()).rows.length).toBe(1);
      expect((await consume()).rows.length).toBe(0);
      expect((await one<{ a: number }>(`select attempts a from otp_codes where id = $1`, [id]))!.a).toBe(1);
    } finally { await db.query('rollback'); }
  });

  it('counts rate limits per key and refuses past the limit', async () => {
    await db.query('begin');
    try {
      const take = async (k: string) => (await one<{ ok: boolean }>(`select rate_take($1, 900, 3) ok`, [k]))!.ok;
      expect([await take('otp-check:+201099990002'), await take('otp-check:+201099990002'), await take('otp-check:+201099990002')]).toEqual([true, true, true]);
      expect(await take('otp-check:+201099990002')).toBe(false);
      expect(await take('otp-check:+201099990003')).toBe(true);   // another number has its own count
    } finally { await db.query('rollback'); }
  });
});

describe('phase 15: performance indexes (R29.1)', () => {
  it('indexes every foreign key the app looks rows up by', async () => {
    // a foreign key with no index starting with its columns; record-only columns (created_by, voided_by…) may skip it
    const missing = (await db.query<{ tbl: string; cols: string }>(`select * from (
      select c.conrelid::regclass::text as tbl, c.conname, (select string_agg(a.attname, ',' order by k.ord) from unnest(c.conkey) with ordinality k(attnum, ord) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.attnum) as cols
      from pg_constraint c join pg_namespace n on n.oid = c.connamespace
      where c.contype = 'f' and n.nspname = 'public'
        and not exists (select 1 from pg_index i where i.indrelid = c.conrelid
                        and (i.indkey::int2[])[0:cardinality(c.conkey)-1] @> c.conkey and (i.indkey::int2[])[0:cardinality(c.conkey)-1] <@ c.conkey)
      
    ) x where cols ~ '^(shop_id|chair_id|preferred_chair_id|customer_id|user_id|account_id|from_account|to_account|profile_id|receipt_id|item_id|po_id|purchase_id|listing_id|template_id|move_id|claimed_shop_id|from_shop|to_shop|item_from|item_to|chair_from|chair_to|reader|sender|blocked)$' order by 1, 3`)).rows;
    expect(missing).toEqual([]);
  });
});

describe('phase 15: money and limits for every plan (R31.1)', () => {
  // price (EGP a month), tickets a month, staff, chairs: the values in CLAUDE.md, from the plans table
  const PLANS = [
    { key: 'system', egp: 150, tickets: null, staff: 5, chairs: 5 },
    { key: 'start', egp: 500, tickets: 500, staff: 1, chairs: null },
    { key: 'pro', egp: 1000, tickets: 2000, staff: 15, chairs: 15 },
    { key: 'chain', egp: 5000, tickets: null, staff: 50, chairs: 50 },
  ] as const;
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jX1sAAAAASUVORK5CYII=';

  PLANS.forEach((plan, n) => {
    it(`${plan.key}: price, first month, year, payment and limits`, async () => {
      const owner = `00000000-0000-0000-0000-0000000311a${n + 1}`;
      await db.query('begin');
      try {
        await as(ADMIN);
        await db.query(`select admin_set_pay_targets('01012345678', 'ehlaqly@instapay')`);
        const row = (await one<{ usd: number; monthly_tickets: number | null; max_staff: number | null; max_chairs: number | null; discount_pct: number }>(
          `select usd, monthly_tickets, max_staff, max_chairs, discount_pct from plans where key = $1`, [plan.key]))!;
        expect({ egp: row.usd * 50, tickets: row.monthly_tickets, staff: row.max_staff, chairs: row.max_chairs })
          .toEqual({ egp: plan.egp, tickets: plan.tickets, staff: plan.staff, chairs: plan.chairs });

        await db.query('insert into auth.users values ($1)', [owner]);
        await as(owner);
        const sid = (await one<{ id: string }>(`select register_owner('مالك ${plan.key}', '0109993110${n}', 'صالون ${plan.key}', 'المعادي', 29.96, 31.25, '', array['أ'], '{"hair":80}'::jsonb) as id`))!.id;
        await as(ADMIN); await db.query(`select admin_set_verified($1, true)`, [sid]);
        await as(owner);

        // the first month is discounted once; a year is 10 months at the full price
        const intro = Math.ceil((row.usd * (100 - row.discount_pct) / 100) * 50 / 5) * 5;
        const first = (await one<{ q: { egp: number; first_month: boolean } }>(`select plan_quote_for($1, $2, 'month') as q`, [sid, plan.key]))!.q;
        expect(first).toMatchObject({ egp: row.discount_pct > 0 ? intro : plan.egp, first_month: row.discount_pct > 0 });
        expect((await one<{ q: { egp: number } }>(`select plan_quote_for($1, $2, 'year') as q`, [sid, plan.key]))!.q.egp).toBe(plan.egp * 10);

        // order → transfer proof → admin confirms: the invoice keeps the quoted amount and the plan is on
        const o = (await one<{ o: { id: string; egp: number } }>(`select plan_order($1, $2, 'month', 'instapay') as o`, [sid, plan.key]))!.o;
        expect(o.egp).toBe(first.egp);
        // each transfer has its own screenshot (the same image sent twice is refused as a reused proof)
        const proof = Buffer.concat([Buffer.from(png, 'base64'), Buffer.from(`r311-${plan.key}`)]).toString('base64');
        await db.query(`select submit_subscription_transfer($1, '01099998888', 'TX311${n}', 'image/png', $2)`, [o.id, proof]);
        await as(ADMIN); await db.query(`select admin_confirm_payment($1, true)`, [o.id]);
        expect(await one(`select status, egp from invoices where id = $1`, [o.id])).toEqual({ status: 'paid', egp: first.egp });
        expect(await one(`select plan, status from subscriptions where shop_id = $1`, [sid])).toEqual({ plan: plan.key, status: 'active' });
        await as(owner);
        expect((await one<{ q: { egp: number; first_month: boolean } }>(`select plan_quote_for($1, $2, 'month') as q`, [sid, plan.key]))!.q)
          .toMatchObject({ egp: plan.egp, first_month: false });

        // tickets a month: up to the limit, then refused; no limit means no refusal
        if (plan.tickets) {
          expect(await one(`select take_tickets($1, $2) as e`, [sid, plan.tickets])).toEqual({ e: null });
          expect((await one<{ e: string }>(`select take_tickets($1, 1) as e`, [sid]))!.e).toMatch(new RegExp(String(plan.tickets)));
        } else {
          expect(await one(`select take_tickets($1, 100000) as e`, [sid])).toEqual({ e: null });
        }

        // chairs: up to the plan's number, then refused with hint plan_limit
        const have = (await one<{ c: number }>(`select count(*)::int c from chairs where shop_id = $1`, [sid]))!.c;
        const addChair = (i: number) => db.query(`insert into chairs (shop_id, barber_name, position) values ($1, $2, $3)`, [sid, `ك${i}`, 100 + i]);
        if (plan.chairs) {
          for (let i = have; i < plan.chairs; i++) await addChair(i);
          await db.query('savepoint r311');
          const e = await addChair(999).then(() => null, (x: Error & { hint?: string }) => x);
          await db.query('rollback to savepoint r311');
          expect(e?.hint).toBe('plan_limit');
        } else {
          for (let i = have; i < 60; i++) await addChair(i);
          expect((await one<{ c: number }>(`select count(*)::int c from chairs where shop_id = $1`, [sid]))!.c).toBe(60);
        }
      } finally {
        await db.query('rollback');
        await as(OWNER);
      }
    });
  });
});

describe('Ehlaqly 2.0: simple and full desk view (decisions 11, 12, 31)', () => {
  it('a new shop starts simple; each person may save auto / easy / full; anything else is dropped', async () => {
    await as(OWNER);
    expect(await one(`select desk_view_default as v from shops where id = $1`, [shop])).toEqual({ v: 'easy' });
    expect((await one<{ s: Record<string, unknown> }>(`select settings_save('{"desk":"full","lang":"ar"}') as s`))!.s).toMatchObject({ desk: 'full' });
    expect((await one<{ s: Record<string, unknown> }>(`select settings_save('{"desk":"wizard"}') as s`))!.s).not.toHaveProperty('desk');
    expect((await one<{ s: Record<string, unknown> }>(`select settings_save('{"desk":"auto"}') as s`))!.s).toEqual({ desk: 'auto' });
    await db.query(`select settings_save('{}')`);
  });
});

describe('Ehlaqly 2.0: pause app bookings without closing (decision 34)', () => {
  it('the owner pauses and resumes; customers can not book or see times meanwhile; the shop stays open', async () => {
    const slug = (await one<{ s: string }>(`select slug as s from shops where id = $1`, [shop]))!.s;
    const pub = async () => (await one<{ p: { is_open: boolean; bookings_paused_until: string | null } }>(`select shop_public($1) as p`, [slug]))!.p;
    const open0 = (await pub()).is_open;
    await as(C1);
    expect(await fails(`select shop_bookings_pause($1, 60)`, [shop])).toMatch(/صاحب المحل|مسموح/);
    await as(OWNER);
    expect(await fails(`select shop_bookings_pause($1, 2000)`, [shop])).toMatch(/المدة/);
    try {
      expect((await one<{ u: string | null }>(`select shop_bookings_pause($1, 60) as u`, [shop]))!.u).not.toBeNull();
      expect(await pub()).toMatchObject({ is_open: open0 });
      expect((await pub()).bookings_paused_until).not.toBeNull();
      await as(C1);
      expect(await fails(`select book($1, '[["hair"]]'::jsonb)`, [shop])).toMatch(/موقف الحجز/);
      const day = `(now() at time zone 'Africa/Cairo')::date + 1`;
      expect((await one<{ s: { slots: unknown[] } }>(`select shop_customer_slots($1, ${day}, array[30], array[null]::uuid[]) as s`, [shop]))!.s.slots).toEqual([]);
      await as(OWNER);
      expect((await one<{ u: string }>(`select shop_bookings_pause($1, -1)::text as u`, [shop]))!.u).toBe('infinity');
      expect((await pub()).bookings_paused_until).not.toBeNull();
    } finally {
      await as(OWNER);
      expect((await one<{ u: string | null }>(`select shop_bookings_pause($1, 0) as u`, [shop]))!.u).toBeNull();
    }
    expect((await pub()).bookings_paused_until).toBeNull();
  });
});

describe('Ehlaqly 2.0: «هتأخر» late notice (decision 71)', () => {
  it('only the customer of an accepted booking; at most 3 times; staff are told and the queue shows it', async () => {
    await clearQueue(); await setUsed(0);
    await as(OWNER);
    await db.query(`select shop_update($1, true)`, [shop]);
    const r = await request(C1, '[["hair"]]', 'late-notice-0001');
    try {
      await as(C1);
      expect(await fails(`select booking_late($1, 10)`, [r.request_id])).toMatch(/مش متاح/);   // still a request
      // every chair busy: the accepted booking waits in the queue
      await db.query(`update chairs set status = 'busy', ticket_id = null, ends_at = now() + interval '60 minutes' where shop_id = $1`, [shop]);
      await respond(r.request_id, true);
      await as(C1);
      expect(await fails(`select booking_late($1, 0)`, [r.request_id])).toMatch(/قد إيه/);
      const before = (await one<{ n: number }>(`select count(*)::int as n from notifications where shop_id = $1 and title = 'زبون هيتأخر'`, [shop]))!.n;
      expect((await one<{ n: number }>(`select booking_late($1, 10) as n`, [r.request_id]))!.n).toBe(2);
      expect((await one<{ n: number }>(`select count(*)::int as n from notifications where shop_id = $1 and title = 'زبون هيتأخر'`, [shop]))!.n).toBeGreaterThan(before);
      expect(await one(`select body from booking_messages where group_id = $1 order by id desc limit 1`, [r.request_id])).toEqual({ body: '⏳ الزبون هيتأخر حوالي 10 دقيقة.' });
      await as(C3);
      expect(await fails(`select booking_late($1, 10)`, [r.request_id])).toMatch(/مش متاح/);   // not their booking
      await as(OWNER);
      const q = (await one<{ s: { queue: { late_min?: number | null }[] } }>(`select shop_state($1) as s`, [shop]))!.s.queue;
      expect(q.some((x) => x.late_min === 10)).toBe(true);
      await as(C1);
      await db.query(`select booking_late($1, 5)`, [r.request_id]);
      expect((await one<{ n: number }>(`select booking_late($1, 15) as n`, [r.request_id]))!.n).toBe(0);
      const e = await fails(`select booking_late($1, 5)`, [r.request_id]);
      expect(e).toMatch(/3 مرات/);
    } finally {
      await clearQueue();
    }
  });
});

describe('Ehlaqly 2.0: booking share link (decision 89)', () => {
  it('only the customer makes it; it shows the shop, time and state and nothing personal; it can be stopped', async () => {
    await clearQueue(); await setUsed(0);
    await as(OWNER);
    await db.query(`select shop_update($1, true)`, [shop]);
    const r = await request(C1, '[["hair"]]', 'share-link-0001');
    try {
      await as(C3);
      expect(await fails(`select booking_share_create($1)`, [r.request_id])).toMatch(/مش متاح/);
      await as(C1);
      const a = (await one<{ s: { token: string; expires_at: string } }>(`select booking_share_create($1) as s`, [r.request_id]))!.s;
      expect(a.token).toMatch(/^[a-f0-9]{64}$/);
      const b = (await one<{ s: { token: string } }>(`select booking_share_create($1) as s`, [r.request_id]))!.s;
      expect(b.token).toBe(a.token);   // one live link per booking
      await as(null);
      const v = (await one<{ v: Record<string, unknown> }>(`select booking_share_view($1) as v`, [a.token]))!.v;
      expect(v).toMatchObject({ people: 1, state: 'waiting' });
      expect(Object.keys(v).sort()).toEqual(['area', 'expires_at', 'lat', 'lng', 'people', 'scheduled_at', 'shop', 'shop_code', 'slug', 'state']);
      expect(JSON.stringify(v)).not.toMatch(/0109|price|name/);
      expect((await one<{ v: unknown }>(`select booking_share_view('not-a-token') as v`))!.v).toBeNull();
      await db.exec('set role app_user');
      try { expect((await db.query(`select token from booking_shares`)).rows.length).toBe(0); }
      finally { await db.exec('reset role'); }
      await as(C3);
      expect((await one<{ n: number }>(`select booking_share_revoke($1) as n`, [r.request_id]))!.n).toBe(0);   // not theirs
      await as(C1);
      expect((await one<{ n: number }>(`select booking_share_revoke($1) as n`, [r.request_id]))!.n).toBe(1);
      await as(null);
      expect((await one<{ v: unknown }>(`select booking_share_view($1) as v`, [a.token]))!.v).toBeNull();
    } finally {
      await clearQueue();
    }
  });
});

describe('Paymob retired (20261215182708_retire_paymob.sql, R19)', () => {
  it('no gateway functions, no new Paymob invoice, renewals default to a manual method, empty treasury closed', async () => {
    const owner = '00000000-0000-0000-0000-0000000324a1';
    // inside the transaction an error must not abort the rest
    const failsIn = async (sql: string, params: unknown[] = []) => {
      await db.query('savepoint pm'); const e = await fails(sql, params); await db.query('rollback to savepoint pm'); return e;
    };
    await db.query('begin');
    try {
      for (const f of ['paymob_create_order(uuid,uuid,text,text,text)', 'paymob_bind_order(uuid,uuid,bigint)', 'paymob_confirm_order(bigint,bigint,bigint)']) {
        expect(await one(`select to_regprocedure('public.${f}') is null as gone`)).toEqual({ gone: true });
      }
      await as(ADMIN);
      await db.query(`select admin_set_pay_targets('01012345678', 'ehlaqly@instapay')`);
      await db.query('insert into auth.users values ($1)', [owner]);
      await as(owner);
      const sid = (await one<{ id: string }>(`select register_owner('مالك بايموب', '01099932401', 'صالون بايموب', 'المعادي', 29.96, 31.25, '', array['أ'], '{"hair":80}'::jsonb) as id`))!.id;
      await as(ADMIN); await db.query(`select admin_set_verified($1, true)`, [sid]);
      await as(owner);
      expect(await failsIn(`select plan_order($1, 'pro', 'month', 'paymob')`, [sid])).toMatch(/فودافون كاش أو إنستاباي/);
      // the old server path (p_online) is closed too
      expect(await failsIn(`select plan_order_with_provider($1, 'pro', 'month', 'paymob', null, true)`, [sid])).toMatch(/فودافون كاش أو إنستاباي/);
      await as(null);
      const inv = await one<{ provider: string }>(
        `insert into invoices (shop_id, plan, cycle, usd, egp_per_usd, rate_date, egp) values ($1, 'pro', 'month', 10, 50, now(), 500) returning provider`, [sid]);
      expect(inv).toEqual({ provider: 'vodafone_cash' });
      expect(await failsIn(`insert into invoices (shop_id, plan, cycle, usd, egp_per_usd, rate_date, egp, provider) values ($1, 'pro', 'month', 10, 50, now(), 500, 'paymob')`, [sid]))
        .toMatch(/invoices_provider_not_paymob/);
      expect(await one(`select active from platform_treasuries where key = 'paymob_clearing'`)).toEqual({ active: false });
      expect(await one(`select platform_treasury_route('paymob') as r`)).toEqual({ r: 'unassigned' });
    } finally {
      await db.query('rollback');
    }
  });
});

describe('admin deletes a shop for good (20261212000330_admin_purge_shop.sql)', () => {
  const P_OWNER = '00000000-0000-0000-0000-0000000002f1';
  const P_CUST = '00000000-0000-0000-0000-0000000002f2';
  const P_REF = '00000000-0000-0000-0000-0000000002f3';
  let gone = '';
  let referring = '';
  const n = async (sql: string, params: unknown[]) => (await one<{ n: number }>(sql, params))!.n;

  beforeAll(async () => {
    for (const id of [P_OWNER, P_CUST, P_REF]) await db.query('insert into auth.users values ($1)', [id]);
    await as(P_OWNER);
    gone = (await one<{ id: string }>(
      `select register_owner('مالك', '01066000001', 'صالون المسح', 'المعادي', 29.96, 31.25, '', array['مالك'], '{"hair":80}'::jsonb) as id`))!.id;
    await as(ADMIN); await db.query(`select admin_set_verified($1, true)`, [gone]);
    await as(P_OWNER);
    const paid = (await one<{ id: string }>(`select plan_checkout($1, 'start', 'month', false, true, 'purge-key-01') as id`, [gone]))!.id;
    await db.query(`select settle_invoice($1, true, 'pm-purge')`, [paid]);
    await db.query(`update subscriptions set plan = 'pro' where shop_id = $1`, [gone]);
    await one(`select shop_receipt_create($1, '[{"key":"hair"}]'::jsonb, 'street')`, [gone]);
    await as(P_CUST); await one(`select ensure_profile('زبون المسح', '01066000002')`);
    await one(`select book($1, '[["hair"]]'::jsonb)`, [gone]);
    await as(P_REF);
    referring = (await one<{ id: string }>(
      `select register_owner('محيل', '01066000003', 'صالون محيل', 'المعادي', 29.96, 31.25, '', array['محيل'], '{"hair":80}'::jsonb) as id`))!.id;
    await db.query(`update shops set referred_by = $1 where id = $2`, [gone, referring]);
  });

  it('only the admin; nothing to type', async () => {
    for (const who of [P_OWNER, P_CUST, OWNER]) {
      await as(who);
      expect(await fails(`select admin_purge_shop($1, 'صالون المسح')`, [gone])).toMatch(/مش مسموح/);
    }
    await as(ADMIN);
    expect(await fails(`select admin_purge_shop('00000000-0000-0000-0000-0000000002ff', 'x')`)).toMatch(/مش موجود/);
    expect(await n(`select count(*)::int as n from shops where id = $1`, [gone])).toBe(1);
  });

  it('deletes the shop and everything on it, tells the customer, keeps the owner and an audit row', async () => {
    await as(ADMIN);
    const r = (await one<{ r: { name: string; bookings_cancelled: number } }>(`select admin_purge_shop($1) as r`, [gone]))!.r;
    expect(r).toMatchObject({ name: 'صالون المسح', bookings_cancelled: 1 });
    for (const t of ['shops where id', 'tickets where shop_id', 'receipts where shop_id', 'invoices where shop_id', 'chairs where shop_id'])
      expect(await n(`select count(*)::int as n from ${t} = $1`, [gone])).toBe(0);
    expect(await n(`select count(*)::int as n from notifications where user_id = $1 and title = 'حجزك اتلغى'`, [P_CUST])).toBe(1);
    expect(await n(`select count(*)::int as n from profiles where id = $1`, [P_OWNER])).toBe(1);
    expect(await n(`select count(*)::int as n from shops where id = $1 and referred_by is null`, [referring])).toBe(1);
    expect(await n(`select count(*)::int as n from platform_audit_log where action = 'purge' and target_id = $1 and actor = $2`, [gone, ADMIN])).toBe(1);
  });
});

describe('admin shop list gives the owner e-mail (20261212000333_admin_shops_contact.sql)', () => {
  it('uses the recovery e-mail when the login is a phone', async () => {
    await db.query(`insert into recovery_emails (user_id, email) values ($1, 'owner@example.com') on conflict (user_id) do update set email = excluded.email`, [OWNER]);
    await as(ADMIN);
    const list = (await one<{ l: { id: string; email: string | null }[] }>(`select admin_shops('') as l`))!.l;
    expect(list.find((x) => x.id === shop)?.email).toBe('owner@example.com');
    await db.query(`delete from recovery_emails where user_id = $1`, [OWNER]);
  });
});

describe('admin search and shop detail (20261212000335_admin_search_and_shop_detail.sql)', () => {
  const S_OWNER = '00000000-0000-0000-0000-0000000002f4';
  const S_CUST = '00000000-0000-0000-0000-0000000002f5';
  let found = '';

  beforeAll(async () => {
    for (const id of [S_OWNER, S_CUST]) await db.query('insert into auth.users values ($1)', [id]);
    await as(S_OWNER);
    found = (await one<{ id: string }>(
      `select register_owner('مالك البحث', '01066000011', 'صالون البحث الشامل', 'الدقي', 30.03, 31.21, '', array['مالك'], '{"hair":80}'::jsonb) as id`))!.id;
    await as(S_CUST); await one(`select ensure_profile('زبون البحث', '01066000012')`);
  });

  it('only platform accounts may search or open a shop', async () => {
    for (const who of [S_OWNER, S_CUST, OWNER]) {
      await as(who);
      expect(await fails(`select admin_search('صالون')`)).toMatch(/مش مسموح/);
      expect(await fails(`select admin_shop_detail($1)`, [found])).toMatch(/مش مسموح/);
    }
  });

  it('finds the shop by name, owner phone and id; the customer by name with only 4 digits', async () => {
    await as(ADMIN);
    const byName = (await one<{ r: { shops: { id: string }[]; people: { name: string; phone_last4: string }[] } }>(
      `select admin_search('البحث الشامل') as r`))!.r;
    expect(byName.shops.map((s) => s.id)).toContain(found);
    const byPhone = (await one<{ r: { shops: { id: string }[] } }>(`select admin_search('01066000011') as r`))!.r;
    expect(byPhone.shops.map((s) => s.id)).toContain(found);
    const byId = (await one<{ r: { shops: { id: string }[] } }>(`select admin_search($1) as r`, [found]))!.r;
    expect(byId.shops.map((s) => s.id)).toEqual([found]);
    const people = (await one<{ r: { people: Record<string, unknown>[] } }>(`select admin_search('زبون البحث') as r`))!.r.people;
    expect(people[0]).toMatchObject({ name: 'زبون البحث', phone_last4: '0012' });
    expect(JSON.stringify(people)).not.toContain('01066000012');
    expect((await one<{ r: object }>(`select admin_search('ص') as r`))!.r).toEqual({});
  });

  it('shop detail: owner, counts and setup checklist; unknown shop says so', async () => {
    await as(ADMIN);
    const d = (await one<{ r: Record<string, unknown> }>(`select admin_shop_detail($1) as r`, [found]))!.r;
    expect(d).toMatchObject({ id: found, name: 'صالون البحث الشامل', bookings_total: 0, branches: 0 });
    expect((d.owner as { phone: string }).phone).toBe('01066000011');
    expect((d.setup as { services: boolean }).services).toBe(true);
    expect(Array.isArray(d.invoices)).toBe(true);
    expect(await fails(`select admin_shop_detail('00000000-0000-0000-0000-0000000002ff')`)).toMatch(/مش موجود/);
  });
});

describe('payments review centre (20261212000336_admin_payments_center.sql)', () => {
  type Row = { id: string; status: string; ref: string; same_ref_other: boolean; reviewer: string | null };
  type Res = { counts: Record<string, number>; items: Row[] };

  it('only staff with «payments» can search', async () => {
    for (const who of [OWNER, C1]) {
      await as(who);
      expect(await fails(`select admin_payments_search()`)).toMatch(/مش مسموح/);
    }
    await as(ADMIN);
    expect(await fails(`select admin_payments_search('anything')`)).toMatch(/الحالة/);
  });

  it('filters by status and reference, counts per status, flags a reference used twice', async () => {
    await as(ADMIN);
    const paid = (await one<{ r: Res }>(`select admin_payments_search('paid', null, null, 'TX123') as r`))!.r;
    expect(paid.items.length).toBeGreaterThanOrEqual(1);
    expect(paid.items.every((x) => x.status === 'paid' && x.ref === 'TX123')).toBe(true);
    expect(paid.items[0]).toHaveProperty('reviewer');
    expect(paid.items[0].same_ref_other).toBe(false);
    expect(paid.counts.paid).toBeGreaterThanOrEqual(1);
    // a second order sent with the same transfer reference
    const dup = (await one<{ id: string }>(`insert into invoices (shop_id, plan, cycle, usd, egp_per_usd, rate_date, egp, provider, payer, payer_ref)
      select shop_id, plan, cycle, usd, egp_per_usd, rate_date, egp, provider, payer, 'tx123' from invoices where payer_ref = 'TX123' limit 1 returning id`))!.id;
    // sent means a transfer picture is stored (20261215174112_payment_proof_required.sql)
    await db.query(`insert into subscription_transfer_receipts (invoice_id, mime, image) values ($1, 'image/png', decode('89504e470d0a1a0a01', 'hex'))`, [dup]);
    await db.query(`update invoices set submitted_at = now() where id = $1`, [dup]);
    const both = (await one<{ r: Res }>(`select admin_payments_search(null, null, null, 'TX123') as r`))!.r;
    expect(both.items.find((x) => x.id === dup)).toMatchObject({ status: 'waiting', same_ref_other: true });
    const pend = (await one<{ p: { id: string; same_ref_other: boolean }[] }>(`select admin_pending_payments() as p`))!.p;
    expect(pend.find((x) => x.id === dup)?.same_ref_other).toBe(true);
    const future = (await one<{ r: Res }>(`select admin_payments_search(null, (current_date + 2), null, 'TX123') as r`))!.r;
    expect(future.items).toEqual([]);
    await db.query(`delete from invoices where id = $1`, [dup]);
  });
});

describe('plans page (20261212000338_admin_plans_page.sql)', () => {
  type P = { key: string; name: string; description: string | null; signup_hidden: boolean; sort: number };
  const plans = async () => (await one<{ p: P[] }>(`select admin_plans() as p`))!.p;

  it('only plan editors change details or order; prices stay as they were', async () => {
    await as(OWNER);
    expect(await fails(`select admin_set_plan_details('pro', 'x', null, false)`)).toMatch(/مش مسموح/);
    expect(await fails(`select admin_set_plan_order(array['pro'])`)).toMatch(/مش مسموح/);
    expect(await fails(`select admin_plan_changes()`)).toMatch(/مش مسموح/);
  });

  it('renames, describes and hides a plan from sign-up; the public list carries it; the last sign-up plan cannot hide', async () => {
    await as(ADMIN);
    const before = (await one<{ usd: number }>(`select usd from plans where key = 'pro'`))!.usd;
    const old = (await plans()).find((p) => p.key === 'pro')!;
    await db.query(`select admin_set_plan_details('pro', 'الاحترافي', 'للمحلات اللي فيها أكتر من كرسي', true)`);
    const pub = (await one<{ p: P[] }>(`select plans_public() as p`))!.p.find((p) => p.key === 'pro')!;
    expect(pub).toMatchObject({ description: 'للمحلات اللي فيها أكتر من كرسي', signup_hidden: true });
    expect((await one<{ usd: number }>(`select usd from plans where key = 'pro'`))!.usd).toBe(before);
    expect(await fails(`select admin_set_plan_details('pro', 'ب', null, false)`)).toMatch(/من 2 لـ 30/);
    // hide every other public plan → the last one must stay
    const shown = (await plans()).filter((p) => p.key !== 'pro').map((p) => p.key);
    const offered = (await db.query<{ key: string }>(`select key from plans where active and public_offer and not signup_hidden`)).rows.map((r) => r.key);
    for (const k of offered.slice(0, -1)) await db.query(`select admin_set_plan_details($1, name, null, true) from plans where key = $1`, [k]);
    expect(await fails(`select admin_set_plan_details($1, 'آخر باقة', null, true)`, [offered.at(-1)])).toMatch(/باقة واحدة على الأقل/);
    for (const k of offered.slice(0, -1)) await db.query(`select admin_set_plan_details($1, name, null, false) from plans where key = $1`, [k]);
    await db.query(`select admin_set_plan_details('pro', $1, null, false)`, [old.name]);
    expect(shown.length).toBeGreaterThan(0);
    const log = (await one<{ l: { plan: string; changes: Record<string, unknown> }[] }>(`select admin_plan_changes() as l`))!.l;
    expect(log.some((x) => x.plan === 'pro' && 'signup_hidden' in x.changes)).toBe(true);
    // a price change reads in pounds, at the plan_quote rate
    const egp = (await one<{ e: number }>(`select (plan_quote('pro', 'month') ->> 'egp')::int as e`))!.e;
    await db.query(`select admin_set_plan('pro', $1, monthly_tickets, discount_pct) from plans where key = 'pro'`, [egp + 50]);
    await db.query(`select admin_set_plan('pro', $1, monthly_tickets, discount_pct) from plans where key = 'pro'`, [egp]);
    const priced = (await one<{ l: { plan: string; changes: { egp?: number[] } }[] }>(`select admin_plan_changes() as l`))!.l.find((x) => x.changes.egp);
    expect(priced?.changes.egp).toEqual([egp + 50, egp]);
  });

  it('reorders only with every plan once', async () => {
    await as(ADMIN);
    const keys = (await plans()).map((p) => p.key);
    expect(await fails(`select admin_set_plan_order($1)`, [keys.slice(1)])).toMatch(/كل الباقات/);
    expect(await fails(`select admin_set_plan_order($1)`, [[keys[0], ...keys.slice(0, -1)]])).toMatch(/كل الباقات/);
    await db.query(`select admin_set_plan_order($1)`, [[...keys].reverse()]);
    expect((await plans()).map((p) => p.key)).toEqual([...keys].reverse());
    await db.query(`select admin_set_plan_order($1)`, [keys]);
    expect((await plans()).map((p) => p.key)).toEqual(keys);
  });
});

describe('decisions 13 and 23: add workers, services and products with the least data, finish later', () => {
  it('a worker by name only, a service by name and price, a product by name and price; the rest is filled in later', async () => {
    const owner = '00000000-0000-0000-0000-000000009850';
    await db.query('begin');
    try {
      await db.query('insert into auth.users (id) values ($1)', [owner]);
      await as(owner);
      const id = (await one<{ id: string }>(`select register_owner('منير','01098500000','صالون أقل بيانات','الدقي',30.03,31.21) as id`))!.id;
      await one(`select shop_choose_tier($1,'pro')`, [id]);
      // worker: the name is enough; role and commission later
      const chair = (await one<{ id: string }>(`select shop_team_add($1, 'حلاق جديد') as id`, [id]))!.id;
      expect(await one(`select barber_name, profile_id from chairs where id=$1`, [chair])).toEqual({ barber_name: 'حلاق جديد', profile_id: null });
      await db.query(`select shop_team_set($1, 'barber', 20)`, [chair]);
      expect(await one(`select commission_pct::int as c from chairs where id=$1`, [chair])).toEqual({ c: 20 });
      // service: name and price (the desk sends its default 30 minutes)
      const key = (await one<{ k: string }>(`select shop_service_add($1, 'تهذيب', 60, 30) as k`, [id]))!.k;
      const svc = (await one<{ l: { key: string; price: number; description: string }[] }>(`select shop_service_list($1) as l`, [id]))!.l.find((s) => s.key === key)!;
      expect(svc).toMatchObject({ price: 60, description: '' });
      // product: name and price; cost, category and stock later
      const item = (await one<{ i: { id: string; cost: number | null; category: string } }>(`select shop_item_save($1, null, 'product', 'كريم', 40) as i`, [id]))!.i;
      expect(item).toMatchObject({ cost: null, category: '' });
      await db.query(`select shop_item_save($1, $2, 'product', 'كريم', 45, p_cost => 25, p_category => 'شعر')`, [id, item.id]);
      expect((await one<{ l: { id: string; price: number; cost: number; category: string }[] }>(`select shop_item_list($1) as l`, [id]))!.l.find((x) => x.id === item.id))
        .toMatchObject({ price: 45, cost: 25, category: 'شعر' });
      // too little is refused with a plain message
      expect(await fails(`select shop_team_add($1, 'ح')`, [id])).toBeTruthy();
    } finally {
      await db.query('rollback');
    }
  });
});

describe('coupon targeting (20261212000339_coupon_targeting.sql)', () => {
  const T_OWNER = '00000000-0000-0000-0000-0000000002f6';
  const T_OTHER = '00000000-0000-0000-0000-0000000002f7';
  let fresh = '';
  let other = '';
  const until = `now() + interval '30 days'`;

  beforeAll(async () => {
    for (const id of [T_OWNER, T_OTHER]) await db.query('insert into auth.users values ($1)', [id]);
    await as(T_OWNER);
    fresh = (await one<{ id: string }>(
      `select register_owner('مالك الكوبون', '01066000021', 'صالون الكوبون', 'شبرا', 30.07, 31.24, '', array['مالك'], '{"hair":80}'::jsonb) as id`))!.id;
    await as(T_OTHER);
    other = (await one<{ id: string }>(
      `select register_owner('مالك تاني', '01066000022', 'صالون تاني للكوبون', 'شبرا', 30.07, 31.24, '', array['مالك'], '{"hair":80}'::jsonb) as id`))!.id;
  });

  it('a coupon kept to one shop works only there', async () => {
    await as(ADMIN);
    await db.query(`select admin_coupon_save('ONLYFRESH', 'pct', 20, ${until}, null, null, '', true, null, $1)`, [[fresh]]);
    const listed = (await one<{ c: { code: string; shops: { id: string }[] }[] }>(`select admin_coupons() as c`))!.c.find((x) => x.code === 'ONLYFRESH')!;
    expect(listed.shops.map((s) => s.id)).toEqual([fresh]);
    await as(T_OWNER);
    expect(await one(`select coupon_check($1, 'ONLYFRESH') ->> 'code' as code`, [fresh])).toEqual({ code: 'ONLYFRESH' });
    await as(T_OTHER);
    expect(await fails(`select coupon_check($1, 'ONLYFRESH')`, [other])).toMatch(/مش لمحلك/);
  });

  it('a coupon that starts later is refused until its day; start must be before the end', async () => {
    await as(ADMIN);
    expect(await fails(`select admin_coupon_save('LATER', 'pct', 10, now() + interval '1 day', null, null, '', true, now() + interval '2 days')`)).toMatch(/يوم البداية/);
    await db.query(`select admin_coupon_save('LATER', 'pct', 10, ${until}, null, null, '', true, now() + interval '3 days')`);
    await as(T_OWNER);
    expect(await fails(`select coupon_check($1, 'LATER')`, [fresh])).toMatch(/لسه ما بدأش/);
  });

  it('new subscribers only: a shop that paid before is refused', async () => {
    await as(ADMIN);
    await db.query(`select admin_coupon_save('NEWONLY', 'pct', 30, ${until}, null, null, '', true, null, null, true)`);
    await as(T_OWNER);
    expect(await one(`select coupon_check($1, 'NEWONLY') ->> 'code' as code`, [fresh])).toEqual({ code: 'NEWONLY' });
    await as(OWNER);
    expect(await fails(`select coupon_check($1, 'NEWONLY')`, [shop])).toMatch(/الجداد/);
    // the old call shape (8 arguments) still saves
    await as(ADMIN);
    await db.query(`select admin_coupon_save('OLDSHAPE', 'amount', 100, ${until}, null, null, 'note', true)`);
    expect(await one(`select new_only, shops from coupons where code = 'OLDSHAPE'`)).toEqual({ new_only: false, shops: null });
  });
});

describe('platform finance and audit filters (20261212000340_admin_finance_and_audit.sql)', () => {
  type B = { revenue_egp: number; refunds_egp: number; net_revenue_egp: number; expenses: number; profit_egp: number; mrr_egp: number; arr_egp: number;
    renewals_30d: { shops: number; egp: number }; previous: { revenue_egp: number; refunds_egp: number; expenses: number } };

  it('profit takes refunds and expenses off; ARR is 12 × MRR; the period before is there', async () => {
    await as(ADMIN);
    const b = (await one<{ b: B }>(`select admin_books(${CAIRO_TODAY} - 700, ${CAIRO_TODAY}) as b`))!.b;
    const refunds = (await one<{ n: number }>(`select coalesce(sum(egp), 0)::int as n from plan_refunds where created_at >= (${CAIRO_TODAY} - 700)::timestamp at time zone 'Africa/Cairo' and created_at < (${CAIRO_TODAY} + 1)::timestamp at time zone 'Africa/Cairo'`))!.n;
    expect(Number(b.refunds_egp)).toBe(refunds);
    expect(Number(b.net_revenue_egp)).toBe(Number(b.revenue_egp) - refunds);
    expect(Number(b.profit_egp)).toBe(Number(b.revenue_egp) - refunds - Number(b.expenses));
    expect(Number(b.arr_egp)).toBe(Number(b.mrr_egp) * 12);
    expect(b.renewals_30d).toHaveProperty('egp');
    expect(b.previous).toHaveProperty('revenue_egp');
  });

  it('the audit log filters by table, action, who and dates; staff without audit.read cannot read it', async () => {
    await as(OWNER);
    expect(await fails(`select admin_audit_log()`)).toMatch(/مش مسموح/);
    expect(await fails(`select admin_audit_actors()`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    const rows = (await one<{ l: { target_table: string; action: string; actor: string }[] }>(
      `select admin_audit_log(50, null, 'plans', $1, 'update') as l`, [ADMIN]))!.l;
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every((r) => r.target_table === 'plans' && r.action === 'update' && r.actor === ADMIN)).toBe(true);
    expect((await one<{ l: unknown[] }>(`select admin_audit_log(50, null, null, null, null, current_date + 2) as l`))!.l).toEqual([]);
    const actors = (await one<{ a: { id: string }[] }>(`select admin_audit_actors() as a`))!.a;
    expect(actors.map((a) => a.id)).toContain(ADMIN);
  });
});

describe('shop CRM (20261212000341_admin_crm.sql)', () => {
  const R_OWNER = '00000000-0000-0000-0000-0000000002f8';
  let crmShop = '';
  type Row = { id: string; stage: string; priority: string; next_follow_up: string | null; owner_staff: string | null; last_note: { body: string } | null };
  const list = async (args = 'null, null, false, null') => (await one<{ r: { counts: Record<string, number>; due: number; items: Row[] } }>(`select admin_crm(${args}) as r`))!.r;

  beforeAll(async () => {
    await db.query('insert into auth.users values ($1)', [R_OWNER]);
    await as(R_OWNER);
    crmShop = (await one<{ id: string }>(
      `select register_owner('مالك المتابعة', '01066000031', 'صالون المتابعة', 'الهرم', 29.99, 31.15, '', array['مالك'], '{"hair":80}'::jsonb) as id`))!.id;
  });

  it('only staff read or write the CRM; nobody can call the stage helper', async () => {
    await as(R_OWNER);
    expect(await fails(`select admin_crm()`)).toMatch(/مش مسموح/);
    expect(await fails(`select admin_crm_note_add($1, 'call', null, 'x')`, [crmShop])).toMatch(/مش مسموح/);
    expect(await fails(`select admin_crm_templates()`)).toMatch(/مش مسموح/);
    expect(await one(`select has_function_privilege('authenticated', 'crm_stage(uuid)', 'execute') as ok`)).toEqual({ ok: false });
  });

  it('a new shop that never took a booking is «trial, not used»; switched off it waits for review', async () => {
    await as(ADMIN);
    expect((await list()).items.find((x) => x.id === crmShop)?.stage).toBe('trial_unused');
    await db.query(`select admin_set_verified($1, false)`, [crmShop]);
    expect((await list()).items.find((x) => x.id === crmShop)?.stage).toBe('needs_review');
    await db.query(`select admin_set_verified($1, true)`, [crmShop]);
  });

  it('owner, priority, follow-up day and notes; due filter; notes cannot be changed', async () => {
    await as(ADMIN);
    expect(await fails(`select admin_crm_save($1, $2, 'normal', null, null)`, [crmShop, R_OWNER])).toMatch(/فريق الإدارة/);
    expect(await fails(`select admin_crm_save($1, null, 'urgent', null, null)`, [crmShop])).toMatch(/الأولوية/);
    await db.query(`select admin_crm_save($1, $2, 'high', (now() at time zone 'Africa/Cairo')::date, 'السعر عالي')`, [crmShop, ADMIN]);
    await db.query(`select admin_crm_note_add($1, 'call', 'interested', 'كلمته وعايز يجرب الأساسي')`, [crmShop]);
    expect(await fails(`select admin_crm_note_add($1, 'call', 'maybe', 'x')`, [crmShop])).toMatch(/النتيجة|نتيجة/);
    const due = await list('null, null, true, null');
    expect(due.items.find((x) => x.id === crmShop)).toMatchObject({ priority: 'high', owner_staff: ADMIN, last_note: { body: 'كلمته وعايز يجرب الأساسي' } });
    expect(due.due).toBeGreaterThanOrEqual(1);
    expect((await one<{ n: { by: string }[] }>(`select admin_crm_notes($1) as n`, [crmShop]))!.n).toHaveLength(1);
    expect(await one(`select has_table_privilege('authenticated', 'shop_crm_notes', 'update') as ok`)).toEqual({ ok: false });
  });

  it('one team member takes several shops at once; the rest of the follow-up stays', async () => {
    const run = `select admin_crm_assign($1::uuid[], $2) as n`;
    await as(R_OWNER);
    expect(await fails(run, [[crmShop], ADMIN])).toMatch(/مش مسموح/);
    await as(ADMIN);
    expect(await fails(run, [[crmShop], R_OWNER])).toMatch(/فريق الإدارة/);
    expect(await fails(run, [[], ADMIN])).toMatch(/اختار من محل/);
    // an overdue follow-up day must survive (admin_crm_save would refuse it)
    await db.query(`update shop_crm set owner_staff = null, next_follow_up = '2026-01-01' where shop_id = $1`, [crmShop]);
    expect(await one(run, [[crmShop, R_OWNER], ADMIN])).toEqual({ n: 1 });
    const row = `select owner_staff, priority, next_follow_up::text as next, lost_reason from shop_crm where shop_id = $1`;
    expect(await one(row, [crmShop])).toEqual({ owner_staff: ADMIN, priority: 'high', next: '2026-01-01', lost_reason: 'السعر عالي' });
    expect(await one(run, [[crmShop], null])).toEqual({ n: 1 });
    expect(await one(row, [crmShop])).toMatchObject({ owner_staff: null, priority: 'high' });
    expect(await one(`select has_function_privilege('anon', 'admin_crm_assign(uuid[],uuid)', 'execute') as anon,
      has_function_privilege('authenticated', 'admin_crm_assign(uuid[],uuid)', 'execute') as auth`)).toEqual({ anon: false, auth: true });
  });

  it('templates: defaults, then saved ones; bad ones refused', async () => {
    await as(ADMIN);
    const t = (await one<{ t: { key: string }[] }>(`select admin_crm_templates() as t`))!.t;
    expect(t.length).toBeGreaterThan(3);
    expect(await fails(`select admin_crm_templates_save('[{"key":"a","title":"x","text":"short"}]')`)).toMatch(/قالب/);
    await db.query(`select admin_crm_templates_save('[{"key":"a","title":"ترحيب","text":"أهلًا يا {name}"}]')`);
    expect((await one<{ t: { key: string }[] }>(`select admin_crm_templates() as t`))!.t).toEqual([{ key: 'a', title: 'ترحيب', text: 'أهلًا يا {name}' }]);
    await db.query(`delete from app_settings where key = 'crm_templates'`);
  });
});

describe('admin bookings centre (20261212000342_admin_bookings_center.sql)', () => {
  const ins = (status: string, extra = '') => one<{ id: string }>(`insert into tickets (shop_id, customer_id, no, name, phone, source, services, duration_min, price, status, queue_pos${extra ? ', scheduled_at' : ''})
    values ($1, $2, 9001, 'عمر محمد', '01011111111', 'app', array['hair'], 20, 80, $3, 9001${extra ? `, ${extra}` : ''}) returning id`, [shop, C1, status]);

  it('filters, details without the phone, admin cancel with a reason, report', async () => {
    let late = '';
    try {
      await as(ADMIN);
      late = (await ins('booked', `now() - interval '2 hours'`))!.id;
      const list = (await one<{ r: { items: { id: string; late: boolean }[] } }>(
        `select admin_bookings(null, null, null, null, null, 'app', ${CAIRO_TODAY} - 1, ${CAIRO_TODAY}, true) as r`))!.r;
      expect(list.items.find((x) => x.id === late)?.late).toBe(true);
      expect(JSON.stringify(list)).not.toContain('01011111111');

      const d = (await one<{ d: { customer: string; phone_last4: string; timeline: { step: string }[] } }>(`select admin_booking_detail($1) as d`, [late]))!.d;
      expect(d).toMatchObject({ customer: 'عمر', phone_last4: '1111' });
      expect(JSON.stringify(d)).not.toContain('01011111111');
      expect(d.timeline.map((x) => x.step)).toContain('created');

      expect(await fails(`select admin_booking_cancel($1, 'x')`, [late])).toMatch(/سبب/);
      expect((await one<{ n: number }>(`select admin_booking_cancel($1, 'المحل قفل النهارده') as n`, [late]))!.n).toBe(1);
      expect(await one(`select status, reject_reason from tickets where id = $1`, [late])).toEqual({ status: 'cancelled', reject_reason: 'إلغاء من إدارة احلقلي: المحل قفل النهارده' });
      expect(await fails(`select admin_booking_cancel($1, 'المحل قفل النهارده')`, [late])).toMatch(/اتلغى قبل كده/);
      const after = (await one<{ d: { admin_actions: { reason: string }[] } }>(`select admin_booking_detail($1) as d`, [late]))!.d;
      expect(after.admin_actions.map((a) => a.reason)).toContain('المحل قفل النهارده');
      expect(await one(`select count(*)::int as n from notifications where user_id = $1 and body like 'إدارة احلقلي لغت%'`, [C1])).toEqual({ n: 1 });

      const r = (await one<{ r: { total: number; by_status: Record<string, number> } }>(`select admin_booking_report(${CAIRO_TODAY} - 1, ${CAIRO_TODAY}) as r`))!.r;
      expect(r.total).toBeGreaterThanOrEqual(1);
      expect(r.by_status.cancelled).toBeGreaterThanOrEqual(1);

      await as(C1);
      expect(await fails(`select admin_booking_cancel($1, 'مش مسموح ليه')`, [late])).toMatch(/مش مسموح/);
      expect(await fails(`select admin_booking_detail($1)`, [late])).toMatch(/مش مسموح/);
    } finally {
      await as(null);
      await db.query(`delete from notifications where user_id = $1 and body like 'إدارة احلقلي لغت%'`, [C1]);
      if (late) await db.query(`delete from tickets where id = $1`, [late]);
    }
  });
});

describe('reviews moderation and account detail (20261212000343_admin_reviews_and_accounts.sql)', () => {
  it('search, filters, verified flag and the moderation trail; only moderators', async () => {
    await as(ADMIN);
    const all = (await one<{ r: { summary: { n: number }; items: { ticket_id: string; stars: number; verified: boolean }[] } }>(`select admin_reviews_search() as r`))!.r;
    expect(all.summary.n).toBe(all.items.length > 0 ? all.summary.n : 0);
    const visible = (await one<{ r: { items: { ticket_id: string; stars: number }[] } }>(`select admin_reviews_search(null, null, 'visible') as r`))!.r.items;
    if (visible.length) {
      const first = visible[0];
      const byStars = (await one<{ r: { items: { stars: number }[] } }>(`select admin_reviews_search(null, $1) as r`, [first.stars]))!.r;
      expect(byStars.items.every((x) => x.stars === first.stars)).toBe(true);
      await db.query(`select admin_review_hide($1, true, 'شتيمة في التعليق')`, [first.ticket_id]);
      const hidden = (await one<{ r: { items: { ticket_id: string }[] } }>(`select admin_reviews_search(null, null, 'hidden') as r`))!.r;
      expect(hidden.items.map((x) => x.ticket_id)).toContain(first.ticket_id);
      const trail = (await one<{ h: { hidden: boolean; reason: string }[] }>(`select admin_review_history($1) as h`, [first.ticket_id]))!.h;
      expect(trail[0]).toMatchObject({ hidden: true, reason: 'شتيمة في التعليق' });
      await db.query(`select admin_review_hide($1, false)`, [first.ticket_id]);
    }
    expect(await fails(`select admin_reviews_search(null, null, 'deleted')`)).toMatch(/الحالة/);
    await as(C1);
    expect(await fails(`select admin_reviews_search()`)).toMatch(/مش مسموح/);
  });

  it('account detail shows the last 4 digits only, bookings and shops', async () => {
    await as(ADMIN);
    const d = (await one<{ d: Record<string, unknown> }>(`select admin_account_detail($1) as d`, [OWNER]))!.d;
    expect(d.shops).toEqual(expect.arrayContaining([expect.objectContaining({ id: shop, as: 'owner' })]));
    const c = (await one<{ d: { phone_last4: string; bookings: Record<string, number> } }>(`select admin_account_detail($1) as d`, [C1]))!.d;
    expect(c.phone_last4).toBe('1111');
    expect(JSON.stringify(c)).not.toContain('01011111111');
    await as(C1);
    expect(await fails(`select admin_account_detail($1)`, [OWNER])).toMatch(/مش مسموح/);
  });
});

describe('account suspend and sign-out (20261212000344_account_suspend.sql)', () => {
  const SUS = '00000000-0000-0000-0000-0000000002fa';
  const SID = '00000000-0000-0000-0000-0000000002fb';
  beforeAll(async () => {
    await db.query('insert into auth.users values ($1)', [SUS]);
    await db.query(`insert into profiles (id, full_name, phone, role) values ($1, 'زبون موقوف', '01066000051', 'customer')`, [SUS]);
  });

  it('suspends with a reason, ends every sign-in, blocks the account, and reactivates', async () => {
    await db.query(`insert into auth.sessions (id, user_id) values ($1, $2)`, [SID, SUS]);
    await as(SUS);
    expect(await fails(`select admin_account_suspend($1, true, 'سبب كافي')`, [ADMIN])).toMatch(/مش مسموح/);
    await as(ADMIN);
    expect(await fails(`select admin_account_suspend($1, true, 'x')`, [SUS])).toMatch(/السبب/);
    expect(await fails(`select admin_account_suspend($1, true, 'سبب كافي')`, [ADMIN])).toMatch(/حسابك/);
    expect((await one<{ r: { sessions_ended: number } }>(`select admin_account_suspend($1, true, 'حجوزات وهمية كتير') as r`, [SUS]))!.r.sessions_ended).toBe(1);
    expect(await one(`select count(*)::int as n from auth.sessions where user_id = $1`, [SUS])).toEqual({ n: 0 });
    expect((await one<{ d: { suspended_at: string | null } }>(`select admin_account_detail($1) as d`, [SUS]))!.d.suspended_at).not.toBeNull();
    await as(SUS);
    expect(await fails(`select my_sessions()`)).toMatch(/متوقف/);
    await as(ADMIN);
    await db.query(`select admin_account_suspend($1, false, 'اتأكدنا إنه زبون حقيقي')`, [SUS]);
    await as(SUS);
    expect(await fails(`select my_sessions()`)).toBeNull();
    await as(ADMIN);
    const audit = await one<{ n: number }>(`select count(*)::int as n from platform_audit_log where target_table = 'profiles' and target_id = $1`, [SUS]);
    expect(audit!.n).toBeGreaterThanOrEqual(2);
  });

  it('signs an account out of every device without suspending it', async () => {
    await db.query(`insert into auth.sessions (id, user_id) values ($1, $2)`, [SID, SUS]);
    await as(ADMIN);
    expect((await one<{ n: number }>(`select admin_account_sign_out($1) as n`, [SUS]))!.n).toBe(1);
    expect((await one<{ d: { suspended_at: string | null } }>(`select admin_account_detail($1) as d`, [SUS]))!.d.suspended_at).toBeNull();
    await as(null);
  });
});

describe('geo dashboard (20261212000345_admin_geo_dashboard.sql)', () => {
  const G_OWNER = '00000000-0000-0000-0000-0000000002fc';
  let near = '';
  beforeAll(async () => {
    await db.query('insert into auth.users values ($1)', [G_OWNER]);
    await as(G_OWNER);
    // about 20 m from the main test shop (29.96, 31.25)
    near = (await one<{ id: string }>(`select register_owner('جار', '01066000061', 'صالون الجيران', 'المعادي', 29.96015, 31.25008, '', array['جار'], '{"hair":70}'::jsonb) as id`))!.id;
  });

  it('areas, filters, duplicates, and only shops staff', async () => {
    await as(G_OWNER);
    expect(await fails(`select admin_geo()`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    const g = (await one<{ g: { shops: { id: string; state: string }[]; by_area: { area: string; shops: number }[];
      duplicates: { a: { id: string }; b: { id: string }; m: number }[]; totals: { shops: number } } }>(`select admin_geo() as g`))!.g;
    expect(g.shops.map((s) => s.id)).toEqual(expect.arrayContaining([shop, near]));
    expect(g.by_area.find((a) => a.area === 'المعادي')!.shops).toBeGreaterThanOrEqual(2);
    const pair = g.duplicates.find((d) => [d.a.id, d.b.id].includes(near));
    expect(pair).toBeTruthy();
    expect(pair!.m).toBeLessThan(60);
    const area = (await one<{ g: { shops: { id: string }[] } }>(`select admin_geo(null, null, 'الدقي') as g`))!.g;
    expect(area.shops.map((s) => s.id)).not.toContain(near);
    expect(await fails(`select admin_geo(null, 'gone')`)).toMatch(/الحالة/);
  });
});

describe('referral overview (20261212000346_admin_referral_overview.sql)', () => {
  const R1 = '00000000-0000-0000-0000-0000000002fd';
  const R2 = '00000000-0000-0000-0000-0000000002fe';
  let x = '', y = '';
  beforeAll(async () => {
    await db.query('insert into auth.users values ($1), ($2)', [R1, R2]);
    await as(R1);
    x = (await one<{ id: string }>(`select register_owner('داعي', '01066000071', 'صالون الداعي', 'شبرا', 30.1, 31.24, '', array['داعي'], '{"hair":60}'::jsonb) as id`))!.id;
    await as(R2);
    y = (await one<{ id: string }>(`select register_owner('مدعو', '01066000072', 'صالون المدعو', 'شبرا', 30.11, 31.25, '', array['مدعو'], '{"hair":60}'::jsonb) as id`))!.id;
    await db.query(`update shops set referred_by = $1 where id = $2`, [x, y]);
  });

  it('shows an unpaid invitation as pending, by inviter; only coupon staff', async () => {
    await as(R1);
    expect(await fails(`select admin_referral_overview()`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    const o = (await one<{ o: { totals: { invites: number; pending: number }; invites: { id: string; by_id: string; state: string }[]; top: { id: string; invites: number }[] } }>(
      `select admin_referral_overview() as o`))!.o;
    expect(o.invites.find((i) => i.id === y)).toMatchObject({ by_id: x, state: 'pending' });
    expect(o.totals.pending).toBeGreaterThanOrEqual(1);
    expect(o.top.find((t) => t.id === x)?.invites).toBe(1);
    await db.query(`update subscriptions set plan = 'system' where shop_id = $1`, [x]);
    const s = (await one<{ o: { invites: { id: string; state: string }[] } }>(`select admin_referral_overview() as o`))!.o;
    expect(s.invites.find((i) => i.id === y)?.state).toBe('ineligible:system_plan');
    await db.query(`update shops set referred_by = null where id = $1`, [y]);
  });
});

describe('support desk (20261212000347_support_desk.sql)', () => {
  it('number, stage workflow, internal notes, first response, customer side unchanged', async () => {
    await as(C1);
    const id = (await one<{ id: string }>(`select support_ticket_create(gen_random_uuid(), 'مشكلة في الدفع', 'التحويل ما اتأكدش') as id`))!.id;
    expect(await fails(`select admin_tickets()`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    const list = (await one<{ r: { items: { id: string; no: number; stage: string }[] } }>(`select admin_tickets('مشكلة في الدفع') as r`))!.r;
    const row = list.items.find((x) => x.id === id)!;
    expect(row.stage).toBe('new');
    expect((await one<{ r: { items: { id: string }[] } }>(`select admin_tickets($1) as r`, [`#${row.no}`]))!.r.items.map((x) => x.id)).toContain(id);

    await db.query(`select support_ticket_reply($1, gen_random_uuid(), 'بنراجع التحويل')`, [id]);
    await db.query(`select admin_ticket_note_add($1, 'كلمت الحسابات')`, [id]);
    const d = (await one<{ d: { stage: string; first_response_at: string | null; notes: unknown[] } }>(`select admin_ticket_detail($1) as d`, [id]))!.d;
    expect(d).toMatchObject({ stage: 'reviewing' });
    expect(d.first_response_at).not.toBeNull();
    expect(d.notes).toHaveLength(1);

    await db.query(`select admin_ticket_update($1, 'waiting_customer', 'high', 'payment', $2)`, [id, ADMIN]);
    expect(await fails(`select admin_ticket_update($1, 'done', 'high', 'payment', null)`, [id])).toMatch(/مش مظبوطة/);
    expect(await fails(`select admin_ticket_update($1, 'new', 'high', 'payment', $2)`, [id, C1])).toMatch(/فريق الإدارة/);

    await as(C1);
    const mine = (await one<{ t: Record<string, unknown> }>(`select support_ticket_read($1) as t`, [id]))!.t;
    expect(mine.status).toBe('open');
    expect(JSON.stringify(mine)).not.toContain('كلمت الحسابات');
    await db.query(`select support_ticket_reply($1, gen_random_uuid(), 'لسه ما وصلش')`, [id]);
    await as(ADMIN);
    expect((await one<{ d: { stage: string } }>(`select admin_ticket_detail($1) as d`, [id]))!.d.stage).toBe('reviewing');
    await db.query(`select admin_ticket_update($1, 'resolved', 'high', 'payment', $2)`, [id, ADMIN]);
    expect(await one(`select status from support_tickets where id = $1`, [id])).toEqual({ status: 'resolved' });
    await as(C1);
    await db.query(`select support_ticket_set_status($1, 'open')`, [id]);
    expect(await one(`select stage from support_tickets where id = $1`, [id])).toEqual({ stage: 'reviewing' });
    await as(ADMIN);
    const r = (await one<{ r: { opened: number; first_response_min: number | null } }>(`select admin_support_report(${CAIRO_TODAY} - 1, ${CAIRO_TODAY}) as r`))!.r;
    expect(r.opened).toBeGreaterThanOrEqual(1);
    expect((await one<{ c: unknown[] }>(`select admin_support_canned() as c`))!.c.length).toBeGreaterThan(2);
    expect(await fails(`select admin_support_canned_save('[{"key":"a","title":"x","text":"short"}]')`)).toMatch(/كل رد/);
    await db.query(`select admin_support_canned_save('[{"key":"a","title":"ترحيب","text":"أهلًا بيك"}]')`);
    expect((await one<{ c: unknown[] }>(`select admin_support_canned() as c`))!.c).toEqual([{ key: 'a', title: 'ترحيب', text: 'أهلًا بيك' }]);
    await db.query(`delete from app_settings where key = 'support_canned'`);
  });
});

describe('shop support session controls (20261212000348_shop_support_session_controls.sql)', () => {
  it('chosen length, owner told and can end it, views audited, history', async () => {
    await as(ADMIN);
    expect(await fails(`select admin_shop_support_start($1, 'فحص', 90)`, [shop])).toMatch(/من 5 لـ 60/);
    const id = (await one<{ id: string }>(`select admin_shop_support_start($1, 'فحص المواعيد', 30) as id`, [shop]))!.id;
    expect(await one(`select minutes, round(extract(epoch from expires_at - started_at) / 60)::int as m from shop_support_sessions where id = $1`, [id])).toEqual({ minutes: 30, m: 30 });
    await db.query(`select admin_shop_support_view($1)`, [shop]);
    expect(await one(`select count(*)::int as n from platform_audit_log where action = 'support_view' and after->>'session' = $1`, [id])).toEqual({ n: 1 });
    await as(OWNER);
    expect(await one(`select count(*)::int as n from notifications where user_id = $1 and title like 'فريق احلقلي فتح جلسة دعم%'`, [OWNER])).toEqual({ n: 1 });
    expect((await one<{ a: { reason: string } | null }>(`select shop_support_active($1) as a`, [shop]))!.a?.reason).toBe('فحص المواعيد');
    await as(C1);
    expect(await fails(`select shop_support_end_mine($1)`, [shop])).toBeTruthy();
    await as(OWNER);
    expect(await one(`select shop_support_end_mine($1) as n`, [shop])).toEqual({ n: 1 });
    expect(await one(`select shop_support_active($1) as a`, [shop])).toEqual({ a: null });
    await as(ADMIN);
    const h = (await one<{ h: { id: string; ended_by: string; views: number }[] }>(`select admin_shop_support_history($1) as h`, [shop]))!.h;
    expect(h.find((x) => x.id === id)).toMatchObject({ ended_by: 'owner', views: 1 });
    await db.query(`delete from notifications where user_id = $1 and title like 'فريق احلقلي فتح جلسة دعم%'`, [OWNER]);
  });
});

describe('help bot admin (20261212000349_help_bot_admin.sql)', () => {
  it('counts opened questions, keeps unanswered ones without a person, on / off', async () => {
    await as(ADMIN);
    const f = (await one<{ f: { id: string } }>(`select admin_faq_save(null, 'support', 'all', null, 'سؤال تجربة البوت', 'إجابة تجربة البوت') as f`))!.f;
    await as(C1);
    await db.query(`select faq_hit($1)`, [f.id]);
    await db.query(`select faq_hit($1)`, [f.id]);
    expect(await fails(`select faq_miss('customer', 'support', 'x')`)).toMatch(/اكتب سؤالك/);
    await db.query(`select faq_miss('customer', 'support', 'إزاي أغيّر رقمي؟')`);
    expect(await fails(`select admin_help_bot()`)).toMatch(/مش مسموح/);
    expect(await one(`select count(*)::int as n from information_schema.columns where table_name = 'faq_misses' and column_name in ('user_id', 'actor', 'requester')`)).toEqual({ n: 0 });
    await as(ADMIN);
    const b = (await one<{ b: { enabled: boolean; top: { id: string; n: number }[]; misses: { id: string; body: string }[] } }>(`select admin_help_bot() as b`))!.b;
    expect(b.enabled).toBe(true);
    expect(b.top.find((x) => x.id === f.id)?.n).toBe(2);
    const miss = b.misses.find((x) => x.body === 'إزاي أغيّر رقمي؟')!;
    await db.query(`select admin_faq_miss_handle($1)`, [miss.id]);
    expect((await one<{ b: { misses: { id: string }[] } }>(`select admin_help_bot() as b`))!.b.misses.map((x) => x.id)).not.toContain(miss.id);
    await db.query(`select admin_help_bot_set(false)`);
    expect(await one(`select help_bot_enabled() as e`)).toEqual({ e: false });
    await db.query(`select admin_help_bot_set(true)`);
    await db.query(`select admin_faq_delete($1)`, [f.id]);
    await db.query(`delete from faq_misses where id = $1`, [miss.id]);
  });
});

describe('customer area suggestions (20261212000353_areas_live.sql)', () => {
  it('lists only areas with live shops a customer can find; System, unverified and hidden shops make none', async () => {
    const L_OWNER = '00000000-0000-0000-0000-0000000003b7';
    type Area = { name: string; lat: number; lng: number; shops: number };
    const live = async () => (await one<{ l: Area[] }>(`select areas_live() as l`))!.l;
    await db.query('begin');
    try {
      await db.query('insert into auth.users values ($1)', [L_OWNER]);
      await as(L_OWNER);
      const s = (await one<{ id: string }>(`select register_owner('صاحب نصر', '01066000371', 'صالون نصر', '  مدينة   نصر ', 30.06, 31.34, '', array['صاحب نصر'], '{"hair":70}'::jsonb) as id`))!.id;
      await as(null);
      // #310: areas are cities (the nearest city to a legacy shop's pin), never the free address text
      const names = (await live()).map((a) => a.name);
      expect(names).not.toContain('  مدينة   نصر ');
      expect(await one(`select count(distinct name)::int as n from eg_cities where name = any($1)`, [names])).toEqual({ n: new Set(names).size });
      // a new shop (approved on sign-up) adds to its city, with the governorate for the customer's first choice
      expect((await live()).find((a) => a.name === 'مدينة نصر')).toEqual(expect.objectContaining({ governorate: 'cairo', gov_name: 'القاهرة',
        shops: expect.any(Number) }));
      // a shop waiting for review does not
      await db.query(`update shops set is_verified = false where id = $1`, [s]);
      expect((await live()).map((a) => a.name)).not.toContain('مدينة نصر');
      await db.query(`update shops set is_verified = true where id = $1`, [s]);
      // the internal System plan is hidden from customers, so its area is too
      await db.query(`update subscriptions set plan = 'system' where shop_id = $1`, [s]);
      expect((await live()).map((a) => a.name)).not.toContain('مدينة نصر');
      await db.query(`update subscriptions set plan = 'start' where shop_id = $1`, [s]);
      await db.query(`update shops set admin_hidden = true where id = $1`, [s]);
      expect((await live()).map((a) => a.name)).not.toContain('مدينة نصر');
      // guests can read it
      expect(await one(`select has_function_privilege('anon', 'areas_live()', 'execute') as a`)).toEqual({ a: true });
    } finally {
      await db.query('rollback');
    }
  });
});

describe('admin team sessions (20261212000350_admin_staff_sessions.sql)', () => {
  it('lists devices, last sign-in and activity per team member; signs one device out, audited', async () => {
    const SID = '00000000-0000-0000-0000-000000000300';
    await db.query(`insert into auth.sessions (id, user_id, user_agent) values ($1, $2, 'Mozilla/5.0 test')`, [SID, ADMIN]);
    await as(C1);
    expect(await fails(`select admin_staff_session_end($1)`, [SID])).toMatch(/مش مسموح/);
    await as(ADMIN);
    const me = (await one<{ l: { user_id: string; sessions: { id: string; device: string }[]; actions_30d: number }[] }>(`select admin_staff_list() as l`))!.l
      .find((s) => s.user_id === ADMIN)!;
    expect(me.sessions.find((s) => s.id === SID)?.device).toBe('Mozilla/5.0 test');
    expect(me.actions_30d).toBeGreaterThan(0);
    expect(await fails(`select admin_staff_session_end(gen_random_uuid())`)).toMatch(/مش موجود/);
    await db.query(`select admin_staff_session_end($1)`, [SID]);
    expect(await one(`select count(*)::int as n from auth.sessions where id = $1`, [SID])).toEqual({ n: 0 });
    expect(await one(`select count(*)::int as n from platform_audit_log where target_table = 'auth.sessions' and after->>'session' = $1`, [SID])).toEqual({ n: 1 });
  });
});

describe('remote config history (20261212000351_remote_config_history.sql)', () => {
  it('rolls a switch out to part of the people, closes shop sign-up, shows history and rolls back', async () => {
    const U1 = '00000000-0000-0000-0000-000000000301';
    await db.query('insert into auth.users values ($1)', [U1]);
    await as(ADMIN);
    await db.query(`select admin_set_flag('rollout_test', true)`);
    await db.query(`select admin_set_flag_rollout('rollout_test', 0)`);
    expect(await fails(`select admin_set_flag_rollout('maintenance', 50)`)).toMatch(/للكل أو لا حد/);
    await as(C1);
    expect(await one(`select (app_flags()->'rollout_test'->>'on')::boolean as on`)).toEqual({ on: false });
    await as(ADMIN);
    await db.query(`select admin_set_flag_rollout('rollout_test', 100)`);
    await as(C1);
    expect(await one(`select (app_flags()->'rollout_test'->>'on')::boolean as on`)).toEqual({ on: true });

    await as(ADMIN);
    await db.query(`select admin_set_flag('shops_signup_closed', true)`);
    await as(U1);
    expect(await fails(`select register_owner('مقفول', '01066000081', 'صالون مقفول', 'شبرا', 30.1, 31.24, '', array['مقفول'], '{"hair":60}'::jsonb)`)).toMatch(/تسجيل المحلات الجديدة مقفول/);

    await as(C1);
    expect(await fails(`select admin_config_history()`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    const h = (await one<{ h: { id: number; key: string; can_undo: boolean; before: { enabled: boolean } }[] }>(`select admin_config_history() as h`))!.h;
    const change = h.find((x) => x.key === 'shops_signup_closed' && x.can_undo)!;
    expect(change.before.enabled).toBe(false);
    await db.query(`select admin_config_rollback($1)`, [change.id]);
    expect(await one(`select enabled from feature_flags where key = 'shops_signup_closed'`)).toEqual({ enabled: false });
    await db.query(`delete from feature_flags where key = 'rollout_test'`);
  });
});

describe('guest booking needs a WhatsApp code; a proven number merges the guest (guest_code_and_merge)', () => {
  const OWNER = '00000000-0000-0000-0000-00000000c351', GUEST = '00000000-0000-0000-0000-00000000c352';
  const REAL = '00000000-0000-0000-0000-00000000c353', OTHER = '00000000-0000-0000-0000-00000000c354';
  const asAnon = async (uid: string) => { await as(uid); await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: uid, is_anonymous: true })]); };
  const asReal = async (uid: string) => { await as(uid); await db.query(`select set_config('request.jwt.claims', '', false)`); };
  let shopId = '';
  beforeAll(async () => {
    await db.query(`insert into auth.users (id, is_anonymous) values ($1, false), ($2, true), ($3, false), ($4, false)`, [OWNER, GUEST, REAL, OTHER]);
    await asReal(OWNER);
    shopId = (await one<{ id: string }>(`select register_owner('كريم', '01035100000', 'صالون الكود', 'الدقي', 30.03, 31.21) as id`))!.id;
    await one(`select shop_service_configure($1, 'hair', 'قصة', 80, true, '', null, 30)`, [shopId]);
    await asReal(ADMIN);
    await one(`select admin_set_verified($1, true)`, [shopId]);
    await db.query(`update shops set is_open = true where id = $1`, [shopId]);
  });
  afterAll(async () => { await asReal(ADMIN); });

  it('a guest without a confirmed number is asked for the code; the admin switch lets it through', async () => {
    await asAnon(GUEST);
    await one(`select ensure_profile('زبون جديد', '01035200000')`);
    expect(await fails(`select book($1, '[["hair"]]'::jsonb)`, [shopId])).toMatch(/كود على واتساب/);
    await db.query(`update feature_flags set enabled = true where key = 'guest_booking_code_off'`);
    const r = (await one<{ r: { ticket_ids: string[] } }>(`select book($1, '[["hair"]]'::jsonb) as r`, [shopId]))!.r;
    await one(`select cancel($1)`, [r.ticket_ids[0]]);
    await db.query(`update feature_flags set enabled = false where key = 'guest_booking_code_off'`);
    await db.query('update profiles set phone_verified = true where id = $1', [GUEST]);   // the code was typed
    expect(await one(`select book($1, '[["hair"]]'::jsonb)->>'status' as s`, [shopId])).toBeTruthy();
  });

  it('a real account never needs the guest code', async () => {
    await asReal(OTHER);
    await one(`select ensure_profile('حساب كامل', '01035400000')`);
    const r = (await one<{ r: { ticket_ids: string[] } }>(`select book($1, '[["hair"]]'::jsonb) as r`, [shopId]))!.r;
    await one(`select cancel($1)`, [r.ticket_ids[0]]);
  });

  it('merge_guest_account moves the guest\'s bookings, favourites and notifications to the account', async () => {
    await asReal(REAL);
    await one(`select ensure_profile('نفس الزبون', '01035300000')`);
    await one(`select favorite_set($1)`, [shopId]);
    await asAnon(GUEST);
    await one(`select favorite_set($1)`, [shopId]);                     // the same favourite on both: kept once
    await asReal(ADMIN);
    await one(`select notify_user($1, $2, 'bell', 'تجربة', 'تجربة')`, [GUEST, shopId]);
    await db.query(`update profiles set points = 3 where id = $1`, [GUEST]);
    const before = (await one<{ n: number }>(`select count(*)::int as n from tickets where customer_id = $1`, [GUEST]))!.n;
    expect(before).toBeGreaterThan(0);
    const res = (await one<{ r: { tickets: number } }>(`select merge_guest_account($1, $2) as r`, [GUEST, REAL]))!.r;
    expect(res.tickets).toBe(before);
    expect(await one(`select count(*)::int as n from tickets where customer_id = $1`, [GUEST])).toEqual({ n: 0 });
    expect(await one(`select count(*)::int as n from favorites where customer_id = $1`, [REAL])).toEqual({ n: 1 });
    expect(await one(`select count(*)::int as n from favorites where customer_id = $1`, [GUEST])).toEqual({ n: 0 });
    expect(await one(`select count(*)::int as n from notifications where user_id = $1`, [GUEST])).toEqual({ n: 0 });
    expect(await one(`select phone, phone_verified from profiles where id = $1`, [GUEST])).toEqual({ phone: null, phone_verified: false });
    expect((await one<{ p: number }>(`select points as p from profiles where id = $1`, [REAL]))!.p).toBeGreaterThanOrEqual(3);
    // nothing is left that would stop the server from deleting the guest's sign-in
    await db.query(`delete from profiles where id = $1`, [GUEST]);
    for (const t of await db.query<{ id: string }>(`select id from tickets where customer_id = $1 and status in ('requested','booked','queued')`, [REAL]).then((r) => r.rows)) {
      await asReal(REAL); await one(`select cancel($1)`, [t.id]);
    }
    await asReal(ADMIN);
  });

  it('only a guest can be merged, and never into itself', async () => {
    expect(await fails(`select merge_guest_account($1, $2)`, [OTHER, REAL])).toMatch(/not a guest/);
    expect(await fails(`select merge_guest_account($1, $1)`, [REAL])).toMatch(/bad ids/);
  });
});

describe('shop place: governorate, city, address and a checked pin (20261212000354_shop_place_city.sql)', () => {
  const OWNER = '00000000-0000-0000-0000-00000000d351', OTHER = '00000000-0000-0000-0000-00000000d352';
  const asReal = async (uid: string) => { await as(uid); await db.query(`select set_config('request.jwt.claims', '', false)`); };
  const city = async (gov: string, name: string) => (await one<{ id: number }>(
    `select id from eg_cities where governorate = $1 and name = $2`, [gov, name]))!.id;
  const place = (shopId: string, cityId: number, lat: number, lng: number, confirm = false) => one<{ s: string }>(
    `select shop_set_place($1, $2, 'شارع الجيش أمام البنك', $3, $4, 'map', null, $5) as s`, [shopId, cityId, lat, lng, confirm]);
  let shopId = '';
  beforeAll(async () => {
    await db.query(`insert into auth.users (id) values ($1), ($2)`, [OWNER, OTHER]);
    await asReal(OWNER);
    shopId = (await one<{ id: string }>(`select register_owner('حسام', '01035500000', 'صالون السويس', 'السويس', 29.9668, 32.5498) as id`))!.id;
  });
  afterAll(async () => { await asReal(ADMIN); });

  it('has every governorate, and each city sits inside its governorate', async () => {
    expect(await one(`select count(*)::int as n from eg_governorates`)).toEqual({ n: 27 });
    expect(await one(`select count(*)::int as n from eg_cities c join eg_governorates g on g.code = c.governorate
      where c.lat not between g.min_lat and g.max_lat or c.lng not between g.min_lng and g.max_lng`)).toEqual({ n: 0 });
  });

  it('saves a pin inside the chosen governorate (Suez, Cairo, Giza, Alexandria) as ok', async () => {
    await asReal(OWNER);
    expect((await place(shopId, await city('suez', 'السويس'), 29.9701, 32.5262))!.s).toBe('ok');
    expect(await one(`select governorate, area, location_status, location_source from shops where id = $1`, [shopId]))
      .toEqual({ governorate: 'suez', area: 'شارع الجيش أمام البنك', location_status: 'ok', location_source: 'map' });
    expect((await place(shopId, await city('cairo', 'مدينة نصر'), 30.0566, 31.3301))!.s).toBe('ok');
    expect((await place(shopId, await city('giza', 'الدقي'), 30.0380, 31.2110))!.s).toBe('ok');
    expect((await place(shopId, await city('alex', 'سموحة'), 31.2150, 29.9450))!.s).toBe('ok');
  });

  it('refuses the map start point and a pin outside Egypt', async () => {
    await asReal(OWNER);
    expect(await fails(`select shop_set_place($1, $2, 'شارع الجيش', 30.0444, 31.2357, 'map')`, [shopId, await city('cairo', 'وسط البلد')]))
      .toMatch(/بالظبط/);
    expect(await fails(`select shop_set_place($1, $2, 'شارع الجيش', 40.0, 31.0, 'gps')`, [shopId, await city('suez', 'السويس')])).toMatch(/جوه مصر/);
  });

  it('a Suez shop pinned in downtown Cairo needs the barber to confirm, then goes to review', async () => {
    await asReal(OWNER);
    const suez = await city('suez', 'السويس');
    expect(await fails(`select shop_set_place($1, $2, 'شارع الجيش', 30.0478, 31.2400, 'map')`, [shopId, suez])).toMatch(/مش في محافظة السويس/);
    expect((await place(shopId, suez, 30.0478, 31.2400, true))!.s).toBe('review');
    expect((await place(shopId, suez, 29.9701, 32.5262))!.s).toBe('ok');   // fixed
  });

  it('only the owner sets the place; the contact number no longer moves the pin', async () => {
    await asReal(OTHER);
    expect(await fails(`select shop_set_place($1, $2, 'شارع', 29.97, 32.52, 'map')`, [shopId, await city('suez', 'السويس')])).toBeTruthy();
    await asReal(OWNER);
    const { lat, lng } = (await one<{ lat: number; lng: number }>(`select lat, lng from shops where id = $1`, [shopId]))!;
    await one(`select shop_set_contact_location($1, '01035500001', $2, $3)`, [shopId, lat, lng]);
    expect(await fails(`select shop_set_contact_location($1, '01035500001', 30.0444, 31.2357)`, [shopId])).toMatch(/مكان المحل/);
  });

  it('place_issue tells the screen before the shop is opened', async () => {
    const suez = await city('suez', 'السويس');
    expect(await one(`select place_issue($1, 29.9701, 32.5262) as i`, [suez])).toEqual({ i: null });
    expect(await one(`select place_issue($1, 30.0444, 31.2357) as i`, [suez])).toEqual({ i: 'default' });
    expect(await one(`select place_issue($1, 30.0478, 31.2400) as i`, [suez])).toEqual({ i: 'far' });
  });
});

describe('shop place review and city areas (20261212000355_shop_place_review.sql)', () => {
  const OWNER = '00000000-0000-0000-0000-00000000d361', OTHER = '00000000-0000-0000-0000-00000000d362';
  let shopId = '';
  beforeAll(async () => {
    await db.query(`insert into auth.users (id) values ($1), ($2)`, [OWNER, OTHER]);
    await as(OWNER);
    // Aswan, far from every other test shop; a legacy place (saved without a city)
    shopId = (await one<{ id: string }>(`select register_owner('عادل', '01035600000', 'صالون أسوان', 'كورنيش النيل', 24.0889, 32.8998) as id`))!.id;
  });
  afterAll(async () => { await as(ADMIN); });

  it('a shop saved without a city is legacy, and its owner can read that to see the update notice', async () => {
    await as(OWNER);
    expect(await one(`select location_status from shops where id = $1`, [shopId])).toEqual({ location_status: 'legacy' });
    expect(await one(`select has_column_privilege('anon', 'shops', 'location_status', 'select') as a`)).toEqual({ a: false });
  });

  it('only the admin sees the location review and asks an owner to update, at most once a day', async () => {
    await as(OTHER);
    expect(await fails(`select admin_shop_locations()`)).toMatch(/مش مسموح/);
    expect(await fails(`select admin_ask_location_update($1)`, [shopId])).toMatch(/مش مسموح/);
    await as(ADMIN);
    const list = (await one<{ l: { id: string; status: string }[] }>(`select admin_shop_locations() as l`))!.l;
    expect(list.find((x) => x.id === shopId)).toEqual(expect.objectContaining({ status: 'legacy' }));
    await one(`select admin_ask_location_update($1)`, [shopId]);
    expect(await one(`select count(*)::int as n from notifications where user_id = $1 and title = 'محتاجين نأكد موقع محلك 📍'`, [OWNER])).toEqual({ n: 1 });
    expect(await fails(`select admin_ask_location_update($1)`, [shopId])).toMatch(/استنى لبكرة/);
  });

  it('after the owner saves the place it is ok and the city is the area customers see', async () => {
    await as(OWNER);
    const aswan = (await one<{ id: number }>(`select id from eg_cities where governorate = 'aswan' and name = 'أسوان'`))!.id;
    await one(`select shop_set_place($1, $2, 'كورنيش النيل أمام الفندق', 24.0901, 32.8990, 'gps', 12)`, [shopId, aswan]);
    expect(await one(`select location_status from shops where id = $1`, [shopId])).toEqual({ location_status: 'ok' });
    await as(null);
    const areas = (await one<{ l: { name: string; governorate: string; gov_name: string }[] }>(`select areas_live() as l`))!.l;
    expect(areas.find((a) => a.name === 'أسوان')).toEqual(expect.objectContaining({ governorate: 'aswan', gov_name: 'أسوان' }));
    expect(areas.map((a) => a.name)).not.toContain('كورنيش النيل أمام الفندق');
  });

  it('the nearby search is a circle: a shop ~6 km away on the diagonal is out of a 5 km search', async () => {
    await as(null);
    const at = (lat: number, lng: number, r: number) => one<{ n: number }>(
      `select count(*)::int as n from nearby_shops($1, $2, $3) where id = $4`, [lat, lng, r, shopId]);
    // 0.04° north and 0.04° east of the shop: about 4.4 km + 4.0 km, so ~6 km, inside the old 5 km box
    expect(await at(24.0501, 32.8590, 5)).toEqual({ n: 0 });
    expect(await at(24.0501, 32.8590, 15)).toEqual({ n: 1 });
    expect(await at(24.0890, 32.8980, 5)).toEqual({ n: 1 });
  });
});

describe('booking reminders, live chat and customer arrival', () => {
  const owner = '00000000-0000-0000-0000-0000000098a1';
  const cust = '00000000-0000-0000-0000-0000000098a2';
  const worker = '00000000-0000-0000-0000-0000000098a3';
  const stranger = '00000000-0000-0000-0000-0000000098a4';
  const others = ['00000000-0000-0000-0000-0000000098a5', '00000000-0000-0000-0000-0000000098a6', '00000000-0000-0000-0000-0000000098a7'];
  let shopId = '';
  let chairA = '';
  let chairB = '';

  beforeAll(async () => {
    for (const [uid, name, phone] of [[owner, 'حسام', '01098000001'], [cust, 'سامح علي', '01098000002'], [worker, 'وليد', '01098000003'], [stranger, 'غريب', '01098000004'],
      [others[0], 'تامر', '01098000005'], [others[1], 'هاني', '01098000006'], [others[2], 'ماجد', '01098000007']]) {
      await db.query('insert into auth.users (id) values ($1)', [uid]);
      await as(uid); await one(`select ensure_profile($1, $2)`, [name, phone]);
    }
    await as(owner);
    shopId = (await one<{ id: string }>(`select register_owner('حسام','01098000001','صالون التذكير','الدقي',30.03,31.21, '10 ص – 12', array['حسام','وليد'], '{"hair":80}'::jsonb) as id`))!.id;
    await one(`select shop_service_configure($1, 'hair', 'قصة', 80, true, '', null, 30)`, [shopId]);
    [chairA, chairB] = (await db.query<{ id: string }>(`select id from chairs where shop_id = $1 order by position`, [shopId])).rows.map((r) => r.id);
  });

  /** A booking accepted by the shop, then moved to a confirmed appointment p_minutes from now. */
  const appointment = async (minutes: number, chair: string | null = null, who = cust) => {
    await as(who);
    const r = (await one<{ r: { request_id: string } }>(`select book($1, '[["hair"]]', $2) as r`, [shopId, chair]))!.r;
    await as(owner); await one(`select shop_respond($1, true)`, [r.request_id]);
    await db.query(`update tickets set status = 'booked', scheduled_at = now() + make_interval(mins => $2) where group_id = $1`, [r.request_id, minutes]);
    return r.request_id;
  };
  const reminders = (group: string, status = 'scheduled') => db.query<{ audience: string; offset_min: number }>(
    `select audience, offset_min from booking_reminders where group_id = $1 and status = $2 order by offset_min desc, audience`, [group, status]).then((r) => r.rows);
  const due = (group: string, offset: number) => db.query(
    `update booking_reminders set due_at = now() - interval '1 minute' where group_id = $1 and offset_min = $2 and status = 'scheduled'`, [group, offset]);
  const notes = (user: string, title: string) => one<{ n: number; body: string | null; url: string | null }>(
    `select count(*)::int as n, max(body) as body, max(url) as url from notifications where user_id = $1 and title = $2`, [user, title]);
  /** fails() inside the test's transaction: a savepoint keeps the transaction usable. */
  const bad = async (sql: string, params: unknown[] = []) => {
    await db.query('savepoint bad');
    const e = await fails(sql, params);
    await db.query(e ? 'rollback to savepoint bad' : 'release savepoint bad');
    return e;
  };
  const inTx = async (fn: () => Promise<void>) => {
    await db.query('begin');
    try { await fn(); } finally { await db.query('rollback'); }
  };

  it('schedules 30 and 15 minute reminders for both sides, sends each once with the owner texts', () => inTx(async () => {
    const g = await appointment(120);
    expect(await reminders(g)).toEqual([
      { audience: 'customer', offset_min: 30 }, { audience: 'staff', offset_min: 30 },
      { audience: 'customer', offset_min: 15 }, { audience: 'staff', offset_min: 15 }]);
    expect(await one(`select count(*)::int as n from booking_reminders where group_id = $1 and due_at <> slot_at - make_interval(mins => offset_min)`, [g])).toEqual({ n: 0 });
    await due(g, 30);
    expect(await one(`select booking_reminders_tick() as n`)).toEqual({ n: 2 });
    expect(await notes(cust, 'معاد حلاقتك قرب 💈')).toEqual({ n: 1, body: 'فاضل نص ساعة على معاد حلاقتك في محل صالون التذكير، جهز نفسك!', url: `/r/${g}` });
    expect(await notes(owner, 'عندك حجز قريب 💈')).toMatchObject({ n: 1, body: 'الزبون سامح معاد حجزه بعد نص ساعة، جهز نفسك لاستقباله.' });
    // on the way: one push to the shop however many taps, and the 15-minute text changes
    await as(cust);
    expect(await one(`select booking_arrival($1, 'on_way') as s`, [g])).toEqual({ s: 'on_way' });
    expect(await one(`select booking_arrival($1, 'on_way') as s`, [g])).toEqual({ s: 'on_way' });
    expect((await notes(owner, 'زبونك في الطريق 🚶'))!.n).toBe(1);
    await due(g, 15);
    expect(await one(`select booking_reminders_tick() as n`)).toEqual({ n: 2 });
    expect(await notes(cust, 'جاهز للحلاقة؟ ✂️')).toMatchObject({ n: 1, body: 'فاضل ربع ساعة على معادك، اتحرك دلوقتي ومتنساش توصل في الوقت المحدد.' });
    expect((await notes(owner, 'استعد لاستقبال زبونك ✂️'))!.body).toMatch(/^فاضل ربع ساعة على معاد سامح، حجز رقم \d+\. الزبون اتحرك وفي الطريق ليك$/);
    // no duplicates: ticking again, resyncing, or re-running sends nothing more
    expect(await one(`select booking_reminders_tick() as n`)).toEqual({ n: 0 });
    await one(`select booking_reminders_sync($1)`, [g]);
    expect(await reminders(g)).toEqual([]);
    expect((await notes(cust, 'معاد حلاقتك قرب 💈'))!.n).toBe(1);
    expect(await one(`select count(*)::int as n from booking_messages where group_id = $1 and event like 'reminder:%'`, [g])).toEqual({ n: 2 });
    await as(cust);
    expect(await one(`select booking_arrival($1, 'arrived') as s`, [g])).toEqual({ s: 'arrived' });
    expect(await one(`select booking_arrival($1, 'on_way') as s`, [g])).toEqual({ s: 'arrived' });
    expect((await notes(owner, 'زبونك وصل 📍'))!.n).toBe(1);
    expect(await one(`select status from tickets where group_id = $1`, [g])).toEqual({ status: 'booked' });   // the queue is not touched
  }));

  it('reschedules, cancels, and skips reminders already past for a booking made late', () => inTx(async () => {
    const g = await appointment(120);
    await db.query(`update tickets set scheduled_at = scheduled_at + interval '1 hour' where group_id = $1`, [g]);
    expect((await reminders(g, 'cancelled')).length).toBe(4);
    expect((await reminders(g)).length).toBe(4);
    expect(await one(`select count(*)::int as n from booking_messages where group_id = $1 and event like 'rescheduled:%'`, [g])).toEqual({ n: 1 });
    await due(g, 30);
    // the old (cancelled) rows never send even when their time comes
    await db.query(`update booking_reminders set due_at = now() - interval '1 minute' where group_id = $1 and status = 'cancelled'`, [g]);
    expect(await one(`select booking_reminders_tick() as n`)).toEqual({ n: 2 });
    await as(cust);
    const t = (await one<{ id: string }>(`select id from tickets where group_id = $1`, [g]))!.id;
    await one(`select cancel($1)`, [t]);
    expect(await reminders(g)).toEqual([]);
    expect(await one(`select count(*)::int as n from booking_reminders where group_id = $1 and status = 'cancelled' and reason = 'cancelled'`, [g])).toEqual({ n: 2 });
    expect(await bad(`select booking_chat_send($1, 'لسه هنا؟')`, [g])).toMatch(/اتقفلت/);
    expect(await one(`select count(*)::int as n from jsonb_array_elements(booking_chat_list($1)) m where m->>'body' like '%اتلغى%'`, [g])).toEqual({ n: 1 });

    const soon = await appointment(20, null, others[0]);
    expect(await reminders(soon)).toEqual([{ audience: 'customer', offset_min: 15 }, { audience: 'staff', offset_min: 15 }]);
    const now = await appointment(10, null, others[1]);
    expect(await reminders(now)).toEqual([]);
  }));

  it('opens the chat only on a confirmed booking, only to its two sides, and never shows phone numbers', () => inTx(async () => {
    await as(cust);
    const r = (await one<{ r: { request_id: string } }>(`select book($1, '[["hair"]]') as r`, [shopId]))!.r;
    expect(await bad(`select booking_chat_send($1, 'أهلًا')`, [r.request_id])).toMatch(/مش مسموح/);   // still a request
    await as(owner); await one(`select shop_respond($1, true)`, [r.request_id]);
    await as(cust);
    const id = (await one<{ id: number }>(`select booking_chat_send($1, 'أهلًا', 'aaaaaaaa-0000-4000-8000-000000000001') as id`, [r.request_id]))!.id;
    // a retry with the same client id gives the same message back
    expect(await one(`select booking_chat_send($1, 'أهلًا', 'aaaaaaaa-0000-4000-8000-000000000001') as id`, [r.request_id])).toEqual({ id });
    expect(await bad(`select booking_chat_send($1, 'أهلًا')`, [r.request_id])).toMatch(/لسه متبعتة/);
    expect(await bad(`select booking_chat_send($1, null, null, 'location')`, [r.request_id])).toMatch(/المحل بس/);
    expect(await bad(`select booking_chat_send($1, null, null, 'image', 'x/y.jpg')`, [r.request_id])).toMatch(/الصورة/);
    const head = (await one<{ h: Record<string, unknown> }>(`select booking_chat_head($1) as h`, [r.request_id]))!.h;
    expect(head).toMatchObject({ shop: 'صالون التذكير', staff: false, open: true, can_act: true });
    expect(JSON.stringify(head)).not.toMatch(/0109800/);
    await as(stranger);
    for (const sql of [`select booking_chat_send($1, 'هاي')`, `select booking_chat_list($1)`, `select booking_chat_head($1)`,
      `select booking_chat_seen($1, true)`, `select booking_chat_images($1, array[1]::bigint[])`, `select booking_arrival($1, 'on_way')`]) {
      expect(await bad(sql, [r.request_id])).toBeTruthy();
    }
    expect(await one(`select booking_chat_member($1) as m`, [r.request_id])).toEqual({ m: false });
    expect(await one(`select has_table_privilege('authenticated','booking_reminders','select') as r,
      has_function_privilege('authenticated','booking_reminders_tick()','execute') as t,
      has_function_privilege('authenticated','booking_notify(uuid,uuid,text,text,text,text,text,uuid,boolean)','execute') as n`)).toEqual({ r: false, t: false, n: false });
    // the shop sends its stored location as a directions link; the customer is viewing, so no push
    await as(cust); await one(`select booking_chat_seen($1, true)`, [r.request_id]);
    await as(owner);
    await one(`select booking_chat_send($1, null, null, 'location')`, [r.request_id]);
    expect(await one(`select body from booking_messages where group_id = $1 and kind = 'location'`, [r.request_id]))
      .toEqual({ body: 'https://www.google.com/maps/dir/?api=1&destination=30.03,31.21' });
    expect(await one(`select count(*)::int as n from notifications where user_id = $1 and title like 'رسالة جديدة من%'`, [cust])).toEqual({ n: 0 });
    await as(cust); await one(`select booking_chat_seen($1, false)`, [r.request_id]);
    await as(owner); await one(`select booking_chat_send($1, 'منور')`, [r.request_id]);
    expect(await notes(cust, 'رسالة جديدة من صالون التذكير 💈')).toMatchObject({ n: 1, body: 'منور', url: `/r/${r.request_id}` });
    // read receipts: the customer's message reads «read» once the shop opened the chat
    expect(await one(`select m->>'state' as s from jsonb_array_elements(booking_chat_list($1)) m where (m->>'id')::bigint = $2`, [r.request_id, id])).toEqual({ s: null });
    await as(cust);
    expect(await one(`select m->>'state' as s from jsonb_array_elements(booking_chat_list($1)) m where (m->>'id')::bigint = $2`, [r.request_id, id])).toEqual({ s: 'read' });
    // the shop's late notice goes to the customer and never moves the time
    await as(owner);
    const at = await one(`select scheduled_at from tickets where group_id = $1`, [r.request_id]);
    expect(await one(`select booking_late($1, 25) as n`, [r.request_id])).toEqual({ n: 2 });
    expect((await notes(cust, 'المحل هيتأخر شوية'))!.n).toBe(1);
    expect(await one(`select scheduled_at from tickets where group_id = $1`, [r.request_id])).toEqual(at);
  }));

  it('keeps a plain barber to the bookings of their own chair, and roles without the queue out', () => inTx(async () => {
    await db.query(`update chairs set profile_id = $1, role = 'barber' where id = $2`, [worker, chairB]);
    const mine = await appointment(120, chairB);
    const other = await appointment(120, chairA, others[0]);
    const open = await appointment(120, null, others[1]);
    await as(worker);
    expect(await one(`select booking_chat_send($1, 'أهلًا')`, [mine])).toBeTruthy();
    expect(await one(`select booking_chat_send($1, 'أهلًا')`, [open])).toBeTruthy();
    expect(await bad(`select booking_chat_send($1, 'أهلًا')`, [other])).toMatch(/مش مسموح/);
    expect(await bad(`select booking_late($1, 10)`, [other])).toMatch(/مش متاح/);
    await due(other, 30); await due(mine, 30);
    await one(`select booking_reminders_tick()`);
    expect(await one(`select count(*)::int as n from notifications where user_id = $1 and title = 'عندك حجز قريب 💈'`, [worker])).toEqual({ n: 1 });
    await db.query(`update chairs set role = 'accountant' where id = $1`, [chairB]);
    await as(worker);
    expect(await bad(`select booking_chat_send($1, 'تاني')`, [mine])).toMatch(/مش مسموح/);
  }));

  it('gives the System plan no chat and no reminders', () => inTx(async () => {
    const g = await appointment(120);
    await db.query(`insert into subscriptions (shop_id, plan, status, period_end) values ($1, 'system', 'active', now() + interval '30 days')
      on conflict (shop_id) do update set plan = 'system', status = 'active', period_end = now() + interval '30 days'`, [shopId]);
    expect(await one(`select (shop_plan($1)).key as k`, [shopId])).toEqual({ k: 'system' });
    await one(`select booking_reminders_sync($1)`, [g]);
    expect(await reminders(g)).toEqual([]);
    await as(cust);
    expect(await bad(`select booking_chat_send($1, 'أهلًا')`, [g])).toMatch(/اتقفلت/);
    expect(await bad(`select booking_arrival($1, 'on_way')`, [g])).toMatch(/مش متاح/);
  }));

  it('closes sending on time after the booking is done, keeps the history, and lets the admin change the window', () => inTx(async () => {
    await db.query(`update tickets set status = 'queued', scheduled_at = null where shop_id = $1 and status = 'booked'`, [shopId]);
    const g = await appointment(120);
    await as(cust); await one(`select booking_chat_send($1, 'شكرًا')`, [g]);
    await db.query(`update tickets set status = 'done', finished_at = now() where group_id = $1`, [g]);
    expect(await one(`select count(*)::int as n from booking_messages where group_id = $1 and event in ('confirmed', 'done')`, [g])).toEqual({ n: 2 });
    await as(cust);
    expect(await one(`select booking_chat_send($1, 'تسلم') > 0 as ok`, [g])).toEqual({ ok: true });
    await db.query(`update tickets set chat_closed_at = now() - interval '25 hours', finished_at = now() - interval '25 hours' where group_id = $1`, [g]);
    expect(await bad(`select booking_chat_send($1, 'لسه؟')`, [g])).toMatch(/اتقفلت/);
    expect(await one(`select count(*)::int as n from jsonb_array_elements(booking_chat_list($1)) m where m->>'kind' = 'text'`, [g])).toEqual({ n: 2 });
    expect(await bad(`select admin_booking_comms_set('{"chat_hours":48}'::jsonb)`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    expect(await bad(`select admin_booking_comms_set('{"offsets":[15,15]}'::jsonb)`)).toMatch(/مواعيد التذكير/);
    expect(await bad(`select admin_booking_comms_set('{"texts":{"unknown":"x"}}'::jsonb)`)).toMatch(/نص الإشعار/);
    await one(`select admin_booking_comms_set('{"chat_hours":48,"offsets":[60,10],"texts":{"c1_title":"قرّب ميعادك"}}'::jsonb)`);
    expect(await one(`select booking_comms()->'texts'->>'c1_title' as t, booking_comms()->'texts'->>'c2_title' as u`)).toEqual({ t: 'قرّب ميعادك', u: 'جاهز للحلاقة؟ ✂️' });
    const g2 = await appointment(120, null, others[0]);
    expect((await reminders(g2)).map((r) => r.offset_min)).toEqual([60, 60, 10, 10]);
    await as(cust);
    expect(await one(`select booking_chat_send($1, 'رجعت') > 0 as ok`, [g])).toEqual({ ok: true });
    // admin: stats, the log, and a retry only when it is still safe
    await as(ADMIN);
    await db.query(`update booking_reminders set status = 'failed', reason = 'test' where group_id = $1 and offset_min = 60`, [g2]);
    const failed = (await one<{ l: { id: number }[] }>(`select admin_booking_reminders('failed') as l`))!.l;
    expect(failed.length).toBe(2);
    await one(`select admin_booking_reminder_retry($1)`, [failed[0].id]);
    expect(await bad(`select admin_booking_reminder_retry($1)`, [failed[0].id])).toMatch(/مش فاشل/);
    expect(await one(`select (admin_booking_comms_stats(7)->>'messages')::int > 0 as ok`)).toEqual({ ok: true });
    const views = () => one<{ n: number }>(`select count(*)::int as n from platform_audit_log where action = 'view' and target_table = 'safety_reports'`);
    const before = (await views())!.n;
    await one(`select admin_safety_reports()`);
    expect((await views())!.n).toBe(before + 1);   // every look at reported content is logged
  }));
});

describe('Location System 2.0 (20261212000358_location_system_v2.sql)', () => {
  const OWNER = '00000000-0000-0000-0000-00000000d371', OTHER = '00000000-0000-0000-0000-00000000d372';
  const city = async (gov: string, name: string) => (await one<{ id: number }>(
    `select id from eg_cities where governorate = $1 and name = $2`, [gov, name]))!.id;
  const mk = async (name: string, area: string, lat: number, lng: number) => {
    await as(OWNER);
    const id = (await one<{ id: string }>(`select register_owner('سامح', '01037100000', $1, $2, $3, $4) as id`, [name, area, lat, lng]))!.id;
    await db.query(`update subscriptions set trial_ends_at = now() + interval '7 days' where shop_id = $1`, [id]);   // one owner, many shops: only the first has a free period
    return id;
  };
  const issue = async (id: string) => (await one<{ i: string | null }>(`select location_issue($1) as i`, [id]))!.i;
  const status = async (id: string) => (await one<{ s: string }>(`select location_status as s from shops where id = $1`, [id]))!.s;
  const inSearch = async (id: string, args = 'p_lat => 29.97, p_lng => 32.53, p_radius_km => 20') => {
    await as(null);
    const r = (await one<{ r: { shops: { id: string }[] } }>(`select shops_search(${args}, p_limit => 50) as r`))!.r;
    return r.shops.some((s) => s.id === id);
  };
  beforeAll(async () => { await db.query(`insert into auth.users (id) values ($1), ($2)`, [OWNER, OTHER]); });
  afterAll(async () => { await as(ADMIN); });

  it('finds what is wrong with a point, never a fix', async () => {
    // a Suez address with a Cairo pin (the bug the owner saw), a Hurghada address in Giza, the downtown default
    expect(await issue(await mk('لوك سويس', 'السويس/ الجناين سكه البنا', 30.0076, 31.2240))).toBe('text_mismatch');
    expect(await issue(await mk('لوك غردقة', 'الغردقه شارع الباشا', 29.8470, 30.9101))).toBe('text_mismatch');
    expect(await issue(await mk('لوك وسط', '', 30.0443, 31.2358))).toBe('default');
    expect(await issue(await mk('لوك معادي', '', 29.9602, 31.2569))).toBe('default');
    // swapped lat/lng, zero, outside Egypt (shops.lat/lng are not null, so «missing» only comes from a branch)
    expect(await issue(await mk('لوك مقلوب', '', 32.5498, 29.9668))).toBe('swapped');
    expect(await issue(await mk('لوك صفر', '', 0, 0))).toBe('invalid_coords');
    expect(await issue(await mk('لوك برا', '', 40.0, 10.0))).toBe('outside_egypt');
    // a right one: Suez address, Suez pin; Alexandria and Giza too
    expect(await issue(await mk('لوك سويس صح', 'السويس شارع الجيش', 29.9713, 32.5281))).toBeNull();
    expect(await issue(await mk('لوك اسكندرية', 'الإسكندرية سموحة', 31.2163, 29.9471))).toBeNull();
    expect(await issue(await mk('لوك جيزة', 'الجيزة الدقي', 30.0395, 31.2127))).toBeNull();
  });

  it('the dry run changes nothing; applying hides bad places, logs them and tells each owner once', async () => {
    const bad = await mk('لوك مراجعة', 'السويس الأربعين', 30.0590, 31.2500);
    await as(OTHER);
    expect(await fails(`select admin_location_audit(true, $1)`, [bad])).toMatch(/مش مسموح/);
    await as(ADMIN);
    const dry = (await one<{ r: { applied: boolean; changes: { id: string; to: string; issue: string }[] } }>(
      `select admin_location_audit(false, $1) as r`, [bad]))!.r;
    expect(dry.applied).toBe(false);
    expect(dry.changes).toEqual([expect.objectContaining({ id: bad, to: 'mismatch', issue: 'text_mismatch' })]);
    expect(await status(bad)).toBe('legacy');
    expect(await inSearch(bad, 'p_lat => 30.0590, p_lng => 31.2500, p_radius_km => 1')).toBe(true);
    await as(ADMIN);
    await one(`select admin_location_audit(true, $1)`, [bad]);
    expect(await status(bad)).toBe('mismatch');
    expect(await inSearch(bad, 'p_lat => 30.0590, p_lng => 31.2500, p_radius_km => 1')).toBe(false);
    expect(await one(`select count(*)::int as n from nearby_shops(30.0590, 31.2500, 1) where id = $1`, [bad])).toEqual({ n: 0 });
    expect(await one(`select count(*)::int as n from shop_location_log where shop_id = $1 and action = 'audit' and to_status = 'mismatch'`, [bad])).toEqual({ n: 1 });
    await as(ADMIN);
    await one(`select admin_location_audit(true, $1)`, [bad]);   // again: no second notice
    expect(await one(`select count(*)::int as n from notifications n join shops s on s.id = n.shop_id
      where s.id = $1 and n.title = 'محتاجين نأكد موقع محلك 📍'`, [bad])).toEqual({ n: 1 });
    expect(await one(`select admin_location_notify(array[$1]::uuid[]) as n`, [bad])).toEqual({ n: 0 });
    // a hidden place refuses new online bookings; the desk check is not involved
    expect(await fails(`select enforce_guest_booking_limits($1, '01000000000', null)`, [bad])).toMatch(/بيأكد مكانه/);
  });

  it('the owner fixing the place brings the shop back', async () => {
    const id = await mk('لوك يتصلح', 'السويس الأربعين', 30.0590, 31.2600);
    await as(ADMIN); await one(`select admin_location_audit(true, $1)`, [id]);
    expect(await status(id)).toBe('mismatch');
    await as(OWNER);
    await one(`select shop_set_place($1, $2, 'الأربعين شارع الجيش', 29.9720, 32.5300, 'gps', 8)`, [id, await city('suez', 'السويس')]);
    expect(await status(id)).toBe('ok');
    expect(await inSearch(id)).toBe(true);
    expect(await one(`select action from shop_location_log where shop_id = $1 order by id desc limit 1`, [id])).toEqual({ action: 'owner' });
  });

  it('register_shop checks the place before the shop exists (Suez, Cairo, Giza, Alexandria; far needs the OK)', async () => {
    await as(OWNER);
    const reg = (cityId: number, lat: number, lng: number, confirm = false, name = 'لوك تسجيل') => one<{ r: { shop: string; status: string } }>(
      `select register_shop('سامح', '01037100000', $1, $2, 'شارع رئيسي 5', $3, $4, 'map', null, $5) as r`, [name, cityId, lat, lng, confirm]);
    const suez = (await reg(await city('suez', 'السويس'), 29.9690, 32.5400, false, 'لوك ت سويس'))!.r;
    expect(suez.status).toBe('ok');
    // 359: one log line for the sign-up, not «create → legacy» then «owner → ok»
    expect(await db.query(`select action, to_status from shop_location_log where shop_id = $1`, [suez.shop]).then((r) => r.rows))
      .toEqual([{ action: 'create', to_status: 'ok' }]);
    expect((await reg(await city('cairo', 'مدينة نصر'), 30.0600, 31.3400, false, 'لوك ت قاهرة'))!.r.status).toBe('ok');
    expect((await reg(await city('giza', 'الدقي'), 30.0390, 31.2100, false, 'لوك ت جيزة'))!.r.status).toBe('ok');
    expect((await reg(await city('alex', 'سموحة'), 31.2160, 29.9460, false, 'لوك ت اسكندرية'))!.r.status).toBe('ok');
    const n = (await one<{ n: number }>(`select count(*)::int as n from shops where owner_id = $1`, [OWNER]))!.n;
    expect(await fails(`select register_shop('سامح', '01037100000', 'لوك ت بعيد', $1, 'شارع', 30.0478, 31.2400, 'map')`,
      [await city('suez', 'السويس')])).toMatch(/مش في المحافظة/);
    expect(await fails(`select register_shop('سامح', '01037100000', 'لوك ت افتراضي', $1, 'شارع', 30.0444, 31.2357, 'map')`,
      [await city('cairo', 'وسط البلد')])).toMatch(/بالظبط/);
    expect(await one(`select count(*)::int as n from shops where owner_id = $1`, [OWNER])).toEqual({ n });   // nothing made
    const far = (await reg(await city('suez', 'السويس'), 30.0478, 31.2410, true, 'لوك ت مراجعة'))!.r;
    expect(far.status).toBe('review');
    expect(await inSearch(far.shop, 'p_lat => 30.0478, p_lng => 31.2410, p_radius_km => 1')).toBe(false);
  });

  it('a new branch on the main shop\'s pin is hidden until it gets its own place', async () => {
    const main = await mk('لوك رئيسي', 'السويس', 29.9750, 32.5350);
    const br = await mk('لوك فرع', 'السويس', 29.9750, 32.5350);
    await db.query(`update shops set main_shop_id = $1 where id = $2`, [main, br]);
    expect(await status(br)).toBe('missing');
    expect(await issue(br)).toBe('branch_copy');
    expect(await inSearch(br)).toBe(false);
  });

  it('the admin confirms, rejects with a reason (owner told) and edits the pin; all logged', async () => {
    const id = await mk('لوك أدمن', 'السويس', 29.9812, 32.5433);
    await as(OTHER);
    expect(await fails(`select admin_location_set($1, 'confirm')`, [id])).toMatch(/مش مسموح/);
    await as(ADMIN);
    expect(await one(`select admin_location_set($1, 'confirm') as s`, [id])).toEqual({ s: 'verified' });
    expect(await fails(`select admin_location_set($1, 'reject', '')`, [id])).toMatch(/سبب/);
    expect(await one(`select admin_location_set($1, 'reject', 'الـ pin في البحر') as s`, [id])).toEqual({ s: 'invalid' });
    expect(await one(`select location_note from shops where id = $1`, [id])).toEqual({ location_note: 'الـ pin في البحر' });
    expect(await fails(`select admin_location_set($1, 'edit', null, $2, 30.0444, 31.2357)`, [id, await city('cairo', 'وسط البلد')])).toMatch(/مينفعش/);
    expect(await one(`select admin_location_set($1, 'edit', 'من صورة الواجهة', $2, 29.9810, 32.5410) as s`, [id, await city('suez', 'السويس')]))
      .toEqual({ s: 'verified' });
    const log = (await one<{ l: { action: string }[] }>(`select admin_location_log($1) as l`, [id]))!.l;
    expect(log.filter((x) => x.action === 'admin')).toHaveLength(3);
    const ov = (await one<{ o: { shops: number; by_status: Record<string, number> } }>(`select admin_location_overview() as o`))!.o;
    expect(ov.by_status.verified).toBeGreaterThan(0);
  });

  it('the search: radius steps, no distance without a location, filters and pages', async () => {
    await as(null);
    const at = (await one<{ r: { located: boolean; radius: number; shops: { distance_km: number | null }[] } }>(
      `select shops_search(29.97, 32.53, 7) as r`))!.r;
    expect(at).toEqual(expect.objectContaining({ located: true, radius: 5 }));
    expect(at.shops.every((s) => s.distance_km !== null && s.distance_km <= 5)).toBe(true);
    const off = (await one<{ r: { located: boolean; radius: number | null; total: number; shops: { distance_km: number | null; governorate: string }[] } }>(
      `select shops_search(p_governorate => 'suez', p_limit => 2) as r`))!.r;
    expect(off.located).toBe(false);
    expect(off.radius).toBeNull();
    expect(off.shops).toHaveLength(2);
    expect(off.total).toBeGreaterThan(2);
    expect(off.shops.every((s) => s.distance_km === null && s.governorate === 'suez')).toBe(true);
    const page2 = (await one<{ r: { shops: { id: string }[] } }>(`select shops_search(p_governorate => 'suez', p_limit => 2, p_offset => 2) as r`))!.r;
    expect(page2.shops.length).toBeGreaterThan(0);
    const byName = (await one<{ r: { shops: { name: string }[] } }>(`select shops_search(p_q => 'سويس صح') as r`))!.r;
    expect(byName.shops.map((s) => s.name)).toContain('لوك سويس صح');
    const byGov = (await one<{ r: { total: number } }>(`select shops_search(p_q => 'السويس') as r`))!.r;
    expect(byGov.total).toBeGreaterThan(0);
    // the English names find the same shops, in any case (L05-03)
    expect(await one(`select count(*)::int as n from eg_cities where name_en is null`)).toEqual({ n: 0 });
    expect((await one<{ r: { total: number } }>(`select shops_search(p_q => 'sUEZ') as r`))!.r.total).toBe(off.total);
    const areas = (await one<{ l: { name: string; name_en: string }[] }>(`select areas_live() as l`))!.l;
    expect(areas).toContainEqual(expect.objectContaining({ name: 'السويس', name_en: 'Suez' }));
  });

  it('a search by service finds exactly the shops that offer it (same rule as svc_offered)', async () => {
    const id = await mk('لوك خدمات', 'السويس', 29.9671, 32.5461);
    const [a, b] = (await db.query<{ key: string; name: string }>(`select key, name from service_catalog where shop_id is null order by sort limit 2`)).rows;
    const check = async (want: boolean[]) => {
      await as(null);
      for (const [i, s] of [a, b].entries()) {
        expect(await one(`select svc_offered($1, $2) as o`, [id, s.key])).toEqual({ o: want[i] });
        const r = (await one<{ r: { shops: { id: string }[] } }>(`select shops_search(p_q => $1, p_city => $2, p_limit => 50) as r`, [s.name, await city('suez', 'السويس')]))!.r;
        expect(r.shops.some((x) => x.id === id)).toBe(want[i]);
      }
    };
    await db.query(`delete from shop_services where shop_id = $1`, [id]);
    await db.query(`update shops set explicit_services = false where id = $1`, [id]);
    await check([true, true]);     // nothing chosen yet: the standard list
    await db.query(`update shops set explicit_services = true where id = $1`, [id]);
    await check([false, false]);   // chose its own list, still empty
    await db.query(`insert into shop_services (shop_id, key, price, active) values ($1, $2, 50, true), ($1, $3, 50, false)`, [id, a.key, b.key]);
    await check([true, false]);    // a stopped service does not count
    await db.query(`update shops set explicit_services = false where id = $1`, [id]);
    await check([true, false]);    // having any choice of its own also ends the standard list
    await db.query(`insert into service_catalog (key, name, duration_min, base_price, sort, shop_id) values ('look_own_svc', 'حمام كافيار', 30, 50, 99, $1)`, [id]);
    await db.query(`insert into shop_services (shop_id, key, price, active) values ($1, 'look_own_svc', 50, true)`, [id]);
    const own = (await one<{ r: { shops: { id: string }[] } }>(`select shops_search(p_q => 'حمام كافيار') as r`))!.r;
    expect(own.shops.map((x) => x.id)).toEqual([id]);   // another shop's own service is not theirs
  });

  it('the System plan never shows to customers', async () => {
    const id = await mk('لوك سيستم', 'السويس', 29.9660, 32.5450);
    expect(await inSearch(id)).toBe(true);
    await db.query(`update subscriptions set plan = 'system', status = 'active', period_end = now() + interval '1 month' where shop_id = $1`, [id]);
    expect(await inSearch(id)).toBe(false);
  });

  it('a map place next to a registered shop waits for the admin, and is never merged on the name alone', async () => {
    const shopId = await mk('صالون النخبة', 'السويس', 29.9600, 32.5500);
    await db.query(`insert into listings (source, source_id, name, lat, lng) values
      ('osm', 'node/9371001', 'حلاق قريب', 29.9605, 32.5503),
      ('osm', 'node/9371002', 'صالون النخبة', 30.5000, 31.0000)`);
    expect(await one(`select listings_find_matches() as n`)).toEqual({ n: 1 });
    expect(await one(`select count(*)::int as n from listing_matches m join listings l on l.id = m.listing_id where l.source_id = 'node/9371002'`)).toEqual({ n: 0 });
    await as(null);
    expect(await one(`select count(*)::int as n from nearby_listings(29.9600, 32.5500, 1) where name = 'حلاق قريب'`)).toEqual({ n: 0 });
    await as(ADMIN);
    const m = (await one<{ l: { id: number; shop: { id: string } }[] }>(`select admin_listing_matches() as l`))!.l;
    expect(m.find((x) => x.shop.id === shopId)).toBeTruthy();
    await one(`select admin_listing_match_decide($1, false)`, [m.find((x) => x.shop.id === shopId)!.id]);
    await as(null);
    expect(await one(`select count(*)::int as n from nearby_listings(29.9600, 32.5500, 1) where name = 'حلاق قريب'`)).toEqual({ n: 1 });
  });
});

// Every function the anon role (a visitor with no sign-in) can run. A new function that opens to visitors fails here:
// if it really is public, add it to this list in the same PR (refactor plan PR 1).
describe('A3.5: the admin adds a shop in the barber\'s name; the barber links it after proving the phone (20261215001651)', () => {
  const BARBER = '00000000-0000-0000-0000-0000000e3a51', STRANGER = '00000000-0000-0000-0000-0000000e3a52', LATE = '00000000-0000-0000-0000-0000000e3a53';
  const asReal = async (uid: string) => { await as(uid); await db.query(`select set_config('request.jwt.claims', '', false)`); };
  const create = (phone: string, plan: string | null = 'pro') => one<{ id: string }>(
    `select admin_shop_draft_create('عم سيد', $1, 'صالون سيد', (select id from eg_cities where governorate = 'cairo' and name = 'وسط البلد'), 'شارع شبرا قدام المحطة', 30.07, 31.24, $2, 'اتكلمنا معاه', 'call', true) as id`, [phone, plan]);
  beforeAll(async () => {
    await db.query(`insert into auth.users (id) values ($1), ($2), ($3)`, [BARBER, STRANGER, LATE]);
    await db.query(`insert into profiles (id, full_name, phone, phone_verified) values
      ($1, 'سيد الحلاق', '01035511111', true), ($2, 'غريب', '01035522222', true), ($3, 'متأخر', '01035533333', false)`, [BARBER, STRANGER, LATE]);
  });
  afterAll(async () => { await as(ADMIN); });

  it('only the admin team creates and lists drafts; a draft is not a shop', async () => {
    await asReal(BARBER);
    expect(await fails(`select admin_shop_draft_create('x y', '01035511111', 'صالون', (select id from eg_cities where governorate = 'cairo' and name = 'وسط البلد'), 'شارع', 30.07, 31.24, null, '')`)).toMatch(/مش مسموح/);
    expect(await fails(`select admin_shop_drafts()`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    const shops = (await one<{ n: number }>(`select count(*)::int as n from shops`))!.n;
    const id = (await create('01035511111'))!.id;
    expect(await one(`select owner_phone, plan from shop_drafts where id = $1`, [id])).toEqual({ owner_phone: '+201035511111', plan: 'pro' });
    expect((await one<{ n: number }>(`select count(*)::int as n from shops`))!.n).toBe(shops);
    expect(await fails(`select admin_shop_draft_create('عم سيد', '+201035511111', 'تاني', (select id from eg_cities where governorate = 'cairo' and name = 'وسط البلد'), 'شارع تاني', 30.07, 31.24, null, '', 'call')`)).toMatch(/بالفعل/);
    expect(await fails(`select admin_shop_draft_create('عم سيد', '123', 'تاني', (select id from eg_cities where governorate = 'cairo' and name = 'وسط البلد'), 'شارع تاني', 30.07, 31.24, null, '')`)).toMatch(/مش مظبوط/);
    expect(await fails(`select admin_shop_draft_create('عم سيد', '01035599999', 'تاني', (select id from eg_cities where governorate = 'cairo' and name = 'وسط البلد'), 'شارع تاني', 30.07, 31.24, 'nope', '')`)).toMatch(/مش موجودة/);
    // The map's untouched default pin and a pin outside Egypt are refused, like a barber opening his own shop.
    expect(await fails(`select admin_shop_draft_create('عم سيد', '01035599999', 'تاني', (select id from eg_cities where governorate = 'cairo' and name = 'وسط البلد'), 'شارع تاني', 30.0444, 31.2357, null, '')`)).toMatch(/بالظبط/);
    expect(await fails(`select admin_shop_draft_create('عم سيد', '01035599999', 'تاني', (select id from eg_cities where governorate = 'cairo' and name = 'وسط البلد'), 'شارع تاني', 48.8, 2.3, null, '')`)).toMatch(/جوه مصر/);
    expect(await fails(`select admin_shop_draft_create('عم سيد', '01035599999', 'تاني', null, 'شارع تاني', 30.07, 31.24, null, '')`)).toMatch(/المحافظة/);
    const list = (await one<{ l: { id: string; state: string }[] }>(`select admin_shop_drafts() as l`))!.l;
    expect(list.find((d) => d.id === id)?.state).toBe('open');
    expect((await one<{ n: number }>(`select count(*)::int as n from platform_audit_log where target_table = 'shop_drafts' and target_id = $1`, [id]))!.n).toBe(1);
  });

  it('only the account with that verified phone sees and claims it; the plan follows; a second tap is safe', async () => {
    const id = (await one<{ id: string }>(`select id from shop_drafts where owner_phone = '+201035511111' and claimed_at is null`))!.id;
    await asReal(STRANGER);
    expect((await one<{ l: unknown[] }>(`select my_shop_drafts() as l`))!.l).toEqual([]);
    expect(await fails(`select claim_shop_draft($1)`, [id])).toMatch(/مفيش محل مستنيك/);
    // Same number but not verified yet: nothing shows and nothing links.
    await db.query(`update profiles set phone = '01035511111' where id = $1`, [LATE]);
    await asReal(LATE);
    expect((await one<{ l: unknown[] }>(`select my_shop_drafts() as l`))!.l).toEqual([]);
    expect(await fails(`select claim_shop_draft($1)`, [id])).toMatch(/أكد رقم موبايلك/);
    await db.query(`update profiles set phone = '01035533333' where id = $1`, [LATE]);
    await asReal(BARBER);
    const mine = (await one<{ l: { id: string; shop_name: string }[] }>(`select my_shop_drafts() as l`))!.l;
    expect(mine.map((d) => [d.id, d.shop_name])).toEqual([[id, 'صالون سيد']]);
    const sid = (await one<{ s: string }>(`select claim_shop_draft($1) as s`, [id]))!.s;
    expect(await one(`select owner_id, name, contact_phone, governorate, area, location_status from shops where id = $1`, [sid]))
      .toEqual({ owner_id: BARBER, name: 'صالون سيد', contact_phone: '+201035511111', governorate: 'cairo', area: 'شارع شبرا قدام المحطة', location_status: 'ok' });
    expect(await one(`select plan from subscriptions where shop_id = $1`, [sid])).toEqual({ plan: 'pro' });
    expect(await one(`select full_name, role from profiles where id = $1`, [BARBER])).toEqual({ full_name: 'سيد الحلاق', role: 'barber' });
    expect(await one(`select kind, to_plan, reason from shop_plan_admin_changes where shop_id = $1`, [sid]))
      .toEqual({ kind: 'plan', to_plan: 'pro', reason: 'محل أضافه فريق احلقلي' });
    expect((await one<{ s: string }>(`select claim_shop_draft($1) as s`, [id]))!.s).toBe(sid);
    expect((await one<{ l: unknown[] }>(`select my_shop_drafts() as l`))!.l).toEqual([]);
    await as(ADMIN);
    expect(await fails(`select admin_shop_draft_cancel($1)`, [id])).toMatch(/بالفعل/);
  });

  it('a cancelled draft can no longer be claimed', async () => {
    await as(ADMIN);
    const id = (await create('01035522222', null))!.id;
    await db.query(`select admin_shop_draft_cancel($1)`, [id]);
    await asReal(STRANGER);
    expect((await one<{ l: unknown[] }>(`select my_shop_drafts() as l`))!.l).toEqual([]);
    expect(await fails(`select claim_shop_draft($1)`, [id])).toMatch(/مفيش محل مستنيك/);
    for (const fn of ['admin_shop_draft_create(text,text,text,int,text,double precision,double precision,text,text,text,boolean)', 'admin_shop_drafts()',
      'admin_shop_draft_cancel(uuid)', 'my_shop_drafts()', 'claim_shop_draft(uuid)']) {
      expect(await one(`select has_function_privilege('anon', $1, 'execute') as a, has_function_privilege('authenticated', $1, 'execute') as b`, [fn]))
        .toEqual({ a: false, b: true });
    }
    for (const fn of ['phone_e164(text)', 'my_verified_phone()']) {
      expect(await one(`select has_function_privilege('authenticated', $1, 'execute') as b`, [fn])).toEqual({ b: false });
    }
  });
});

const ANON_FUNCTIONS = [
  'promotion_slot(double precision,double precision)',
  'acc_account_save(uuid,uuid,text,text,boolean,numeric)',
  'acc_category_save(uuid,text,text,boolean)',
  'acc_consolidated(date,date)',
  'acc_expense_add(uuid,text,numeric,uuid,text,date)',
  'acc_ledger_list(uuid,date,date,uuid)',
  'acc_overview(uuid)',
  'acc_purchase_add(uuid,jsonb,numeric,uuid,text,date)',
  'acc_purchase_void(uuid)',
  'acc_recurring_save(uuid,uuid,text,integer,integer,uuid,text,boolean)',
  'acc_report(uuid,date,date)',
  'acc_settings_get(uuid)',
  'acc_settings_set(uuid,numeric,numeric,integer,text,text[])',
  'acc_shift_close(uuid,numeric,text)',
  'acc_shift_open(uuid,numeric)',
  'acc_shift_report(uuid)',
  'acc_shifts_list(uuid,integer)',
  'acc_staff_list(uuid,text)',
  'acc_staff_move(uuid,text,numeric,text,uuid,text)',
  'acc_staff_move_void(uuid)',
  'acc_staff_set(uuid,numeric,jsonb)',
  'acc_staff_statement(uuid,text)',
  'acc_supplier_pay(uuid,numeric,uuid,text)',
  'acc_supplier_save(uuid,uuid,text,text,text,boolean)',
  'acc_suppliers_list(uuid)',
  'acc_transfer(uuid,uuid,uuid,numeric,text)',
  'acc_void(uuid,text)',
  'add_period(timestamp with time zone,text)',
  'app_flags()',
  'appt_minutes(integer)',
  'appt_start(timestamp with time zone)',
  'areas_live()',
  'areas_public()',
  'banners_now()',
  'barber_profile_get(uuid)',
  'barber_profile_update(uuid,jsonb)',
  'barber_public(uuid)',
  'book(uuid,jsonb,uuid,text,integer,text,timestamp with time zone)',
  'booking_share_view(text)',
  'cairo_dow(timestamp with time zone)',
  'can_edit_barber(uuid)',
  'can_edit_custom(text)',
  'cancel(uuid)',
  'check_in(uuid)',
  'coupon_norm(text)',
  'custom_service_add(uuid,text,integer,integer,boolean)',
  'custom_service_delete(text)',
  'custom_service_update(text,integer,integer)',
  'customer_auto_tag(bigint)',
  'delete_my_account()',
  'ensure_profile(text,text)',
  'faq_hit(uuid)',
  'faq_list(text,text)',
  'faq_miss(text,text,text)',
  'favorite_set(uuid,uuid,boolean)',
  'help_bot_enabled()',
  'help_videos()',
  'home_chat_allowed(uuid)',
  'hour_words(time without time zone)',
  'is_admin()',
  'is_anonymous()',
  'is_shop_owner(uuid)',
  'is_shop_staff(uuid)',
  'join_qr(uuid,text,text,text)',
  'km_between(double precision,double precision,double precision,double precision)',
  'late(uuid)',
  'landing_proof()',
  'marketing_offers_public()',
  'listing_request(uuid,text,text,text,text)',
  'month_key(timestamp with time zone)',
  'my_bookings()',
  'my_favorite_ids()',
  'my_favorites()',
  'my_loyalty()',
  'my_owned_shop_ids()',
  'my_recovery_email()',
  'my_staff_shop_ids()',
  'my_unrated()',
  'nearby_listings(double precision,double precision,double precision,integer)',
  'nearby_shops(double precision,double precision,double precision)',
  'nearby_shops_ranked(double precision,double precision,double precision)',
  'pay(uuid,text,integer,integer,text[],text)',
  'pay_targets()',
  'plan_cancel_trial(uuid)',
  'plan_checkout(uuid,text,text,boolean,boolean,text)',
  'plan_feature_keys()',
  'plan_quote(text,text)',
  'plan_set_auto_renew(uuid,boolean,boolean)',
  'plan_status(uuid)',
  'plans_public(uuid)',
  'platform_custom_permissions()',
  'pos_void(uuid,text)',
  'push_subscribe(text,text,text)',
  'push_unsubscribe(text)',
  'recovery_email_remove()',
  'require_owner(uuid)',
  'require_staff(uuid)',
  'require_user()',
  'set_request_style(uuid,jsonb)',
  'shop_accepted(uuid)',
  'shop_add_walk_in(uuid,text[],uuid,text)',
  'shop_arrived(uuid)',
  'shop_barber_report(uuid,date,date)',
  'shop_barbers(uuid)',
  'shop_billing(uuid)',
  'shop_book_window(uuid)',
  'shop_bookable(uuid)',
  'shop_breaks_get(uuid)',
  'shop_choose_tier(uuid,text)',
  'shop_close_ticket(uuid,text)',
  'shop_confirm_payment(uuid,text,integer)',
  'shop_custom_get(uuid)',
  'shop_custom_permissions()',
  'shop_invite_open(text)',
  'shop_custom_services(uuid)',
  'shop_custom_set(uuid,text[],text)',
  'shop_customer_save(uuid,uuid,text,text,text)',
  'shop_customer_slots(uuid,date,integer[],uuid[])',
  'shop_desk_book(uuid,text,text,text[],timestamp with time zone,uuid)',
  'shop_desk_info(uuid)',
  'shop_edit(uuid,text,text,text,text,jsonb)',
  'shop_entitlements(uuid)',
  'shop_expense_add(uuid,text,integer,text,date)',
  'shop_expense_delete(uuid)',
  'shop_expenses_list(uuid,date,date)',
  'shop_extras(uuid)',
  'shop_finish(uuid)',
  'shop_home_cards_order_set(uuid,text[])',
  'shop_hours_get(uuid)',
  'shop_hours_set(uuid,jsonb)',
  'shop_invite_code(uuid)',
  'shop_invite_reset(uuid)',
  'shop_invoice(uuid)',
  'shop_invoices(uuid,date,date,text)',
  'shop_item_list(uuid,text)',
  'shop_item_moves(uuid)',
  'shop_item_save(uuid,uuid,text,text,integer,integer,text,text,text,boolean,integer,boolean,integer)',
  'shop_item_stock(uuid,integer,text,text)',
  'shop_listed(uuid)',
  'shop_loyalty(uuid)',
  'shop_mode(uuid)',
  'shop_no_show(uuid)',
  'shop_offer_audience(uuid)',
  'shop_offer_send(uuid,text,text)',
  'shop_offers(uuid)',
  'shop_open_at(uuid,timestamp with time zone)',
  'shop_page_boot(uuid)',
  'shop_public(text)',
  'shop_queue_state(uuid)',
  'shop_receipt_create(uuid,jsonb,text,text,text,integer,text,text,text,uuid)',
  'shop_receipt_delete(uuid)',
  'shop_receipts(uuid,date)',
  'shop_referral_code(uuid)',
  'shop_remove(uuid)',
  'shop_report(uuid,date,date)',
  'shop_requests(uuid)',
  'shop_respond(uuid,boolean,text)',
  'shop_review_list(uuid)',
  'shop_reviews(uuid,integer,text)',
  'shop_sales_report(uuid,date,date)',
  'shop_service_add(uuid,text,integer,integer)',
  'shop_service_list(uuid)',
  'shop_service_save(uuid,text,integer,boolean,text,text,integer)',
  'shop_set_auto_accept(uuid,boolean)',
  'shop_set_loyalty(uuid,boolean)',
  'shop_set_pay(uuid,text,text,boolean)',
  'shop_set_photos(uuid,text[])',
  'shop_set_place(uuid,text)',
  'shop_slots(uuid,date,integer)',
  'shop_special_days_get(uuid)',
  'shop_start_next(uuid)',
  'shop_state(uuid)',
  'shop_team(uuid)',
  'shop_team_add(uuid,text)',
  'shop_team_unlink(uuid)',
  'shop_tier(uuid)',
  'shop_toggle_break(uuid)',
  'shop_update(uuid,boolean,boolean,integer,text[],text)',
  'shop_visible(uuid)',
  'shop_worker_prices(uuid)',
  'shops_search(double precision,double precision,double precision,text,text,integer,text,integer,integer)',
  'slot_of(timestamp with time zone)',
  'staff_check(uuid,boolean)',
  'staff_me(uuid)',
  'support_contacts()',
  'svc_offered(uuid,text)',
  'svc_price(shops,text)',
  'terms_required()',
  'whoami()',
];

describe('function grants (refactor PR 1)', () => {
  it('visitors can run only the functions on the allow-list', async () => {
    const rows = (await db.query<{ sig: string }>(`select p.oid::regprocedure::text as sig from pg_proc p
      join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute') order by 1`)).rows.map((r) => r.sig);
    expect(rows).toEqual([...ANON_FUNCTIONS].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)));
  });

  it('the old 9-argument register_owner is closed; the checked 6-argument one stays open', async () => {
    const can = (role: string, sig: string) => one<{ ok: boolean }>(`select has_function_privilege($1, $2, 'execute') as ok`, [role, sig]);
    const old = 'register_owner(text,text,text,text,double precision,double precision,text,text[],jsonb)';
    expect(await can('anon', old)).toEqual({ ok: false });
    expect(await can('authenticated', old)).toEqual({ ok: false });
    expect(await can('authenticated', 'register_owner(text,text,text,text,double precision,double precision)')).toEqual({ ok: true });
  });

  it("a shop's plan state, quota and load are closed to the browser", async () => {
    for (const sig of ['sub_state(uuid,timestamptz)', 'ticket_limit(uuid,timestamptz)', 'plan_quote_for(uuid,text,text)', 'slot_taken(uuid,timestamptz)']) {
      expect(await one(`select has_function_privilege('anon', $1, 'execute') as a, has_function_privilege('authenticated', $1, 'execute') as b`, [sig]))
        .toEqual({ a: false, b: false });
    }
  });

  it('a new function starts closed to the browser', async () => {
    await db.query('begin');
    try {
      await db.query(`create function zz_new_fn() returns int language sql as 'select 1'`);
      expect(await one(`select has_function_privilege('anon', 'zz_new_fn()', 'execute') as a,
        has_function_privilege('authenticated', 'zz_new_fn()', 'execute') as b`)).toEqual({ a: false, b: false });
    } finally { await db.query('rollback'); }
  });

  it('faq_miss takes at most 10 questions an hour from one person', async () => {
    await db.query('begin');
    try {
      await as(C2);
      const before = (await one<{ n: number }>(`select count(*)::int as n from faq_misses`))!.n;
      for (let i = 0; i < 12; i++) await db.query(`select faq_miss('customer', 'support', $1)`, [`سؤال رقم ${i}`]);
      expect(await one(`select count(*)::int - $1 as n from faq_misses`, [before])).toEqual({ n: 10 });
      await as(C3);
      await db.query(`select faq_miss('customer', 'support', 'سؤال من حد تاني')`);
      expect(await one(`select count(*)::int - $1 as n from faq_misses`, [before])).toEqual({ n: 11 });
    } finally { await db.query('rollback'); }
  });
});

describe('duplicate reminders and race fixes (refactor PR 2)', () => {
  it('the old «ميعادك قرّب» job is gone', async () => {
    expect(await one(`select to_regprocedure('reminders_tick()') is null as gone`)).toEqual({ gone: true });
  });

  it('requests_tick says «المحل ما ردش» only when it really expired the request', async () => {
    await db.query('begin');
    try {
      await clearQueue();
      await as(OWNER); await db.query(`select shop_set_auto_accept($1, false)`, [shop]);
      await as(C2);
      const r = (await one<{ r: { request_id: string } }>(`select book($1, '[["hair"]]'::jsonb) as r`, [shop]))!.r;
      await db.query(`update tickets set requested_at = now() - interval '11 minutes' where group_id = $1`, [r.request_id]);
      const told = async () => (await one<{ n: number }>(
        `select count(*)::int as n from notifications where user_id = $1 and title = 'المحل ما ردش على طلبك'`, [C2]))!.n;
      const before = await told();
      // the shop accepts in the same moment: the expiry update finds nothing to change
      await db.exec(`create function pg_temp.skip_expire() returns trigger language plpgsql as $$ begin return null; end $$;
        create trigger zz_skip_expire before update on tickets for each row when (new.status = 'expired') execute function pg_temp.skip_expire();`);
      await db.query(`select requests_tick()`);
      expect(await told()).toBe(before);
      await db.exec(`drop trigger zz_skip_expire on tickets`);
      await db.query(`select requests_tick()`);
      expect(await told()).toBe(before + 1);
    } finally { await db.query('rollback'); }
  });

  it('auto-accept turns into a request only on a business refusal, not on a real error', async () => {
    await db.query('begin');
    try {
      await clearQueue(); await setUsed(0);
      await as(OWNER); await db.query(`select shop_set_auto_accept($1, true)`, [shop]);
      await db.exec(`create or replace function accept_request(p_request uuid) returns int[] language plpgsql as $$ begin perform 1 / 0; return null; end $$`);
      await as(C2);
      expect(await fails(`select book($1, '[["hair"]]'::jsonb)`, [shop])).toMatch(/division by zero/);
    } finally { await db.query('rollback'); }
  });

  it('chair limits lock the shop row before counting', async () => {
    for (const f of ['chairs_plan_limits()', 'shop_team_add(uuid,text)']) {
      expect((await one<{ d: string }>(`select pg_get_functiondef(to_regprocedure($1)) as d`, [f]))!.d).toMatch(/from shops where id = \S+ for update/);
    }
  });

  it("a hidden shop's chairs are not readable by strangers", async () => {
    await db.query('begin');
    try {
      await as(ADMIN); await db.query(`select admin_shop_set_control($1, 'hide')`, [shop]);
      const seen = async (uid: string | null) => {
        await as(uid);
        await db.exec('set role anon');
        try { return (await db.query(`select id from chairs where shop_id = $1`, [shop])).rows.length; }
        finally { await db.exec('reset role'); }
      };
      expect(await seen(null)).toBe(0);
      expect(await seen(C1)).toBe(0);
      expect(await seen(OWNER)).toBeGreaterThan(0);
      await as(ADMIN); await db.query(`select admin_shop_set_control($1, 'show')`, [shop]);
      expect(await seen(null)).toBeGreaterThan(0);
    } finally { await db.query('rollback'); }
  });
});

describe('indexes and RLS speed (refactor PR 3)', () => {
  it('the new indexes exist', async () => {
    const want = ['tickets_customer', 'chairs_ticket_id', 'chairs_shop_custom_role', 'subscriptions_next_plan_invoice',
      'subscriptions_temp_invoice', 'invoices_coupon', 'shops_city_id', 'shops_governorate', 'listings_city_id'];
    const got = (await db.query<{ n: string }>(`select indexname as n from pg_indexes where schemaname = 'public' and indexname = any($1)`, [want])).rows.map((r) => r.n);
    expect(got.sort()).toEqual([...want].sort());
  });

  it('the policies still show each person the same rows', async () => {
    const STRANGER = '00000000-0000-0000-0000-0000000003f1';
    await db.query('begin');
    try {
      await db.query('insert into auth.users values ($1)', [STRANGER]);
      await db.exec(`
        do $$ begin if not exists (select 1 from pg_roles where rolname = 'app_user') then create role app_user; end if; end $$;
        grant usage on schema public, auth to app_user;
        grant select on all tables in schema public to app_user;
        grant execute on function auth.uid() to app_user;
      `);
      await clearQueue(); await setUsed(0);
      await as(WORKER); await one(`select ensure_profile('كريم الحلاق', '01066666666')`);
      await db.query(`update chairs set profile_id = null where profile_id = $1`, [WORKER]);
      await db.query(`update chairs set profile_id = $1 where id = $2`, [WORKER, chair0]);
      await as(OWNER); await db.query(`select shop_set_auto_accept($1, true)`, [shop]);
      await as(C1); await one(`select book($1, '[["hair"]]'::jsonb)`, [shop]);
      const seen = async (uid: string, table: string) => {
        await as(uid);
        await db.exec('set role app_user');
        try { return (await db.query(`select 1 from ${table} where shop_id = $1`, [shop])).rows.length; }
        finally { await db.exec('reset role'); }
      };
      for (const t of ['tickets', 'subscriptions', 'shop_usage']) {
        expect(await seen(OWNER, t)).toBeGreaterThan(0);
        expect(await seen(WORKER, t)).toBeGreaterThan(0);
        expect(await seen(ADMIN, t)).toBeGreaterThan(0);
        expect(await seen(STRANGER, t)).toBe(0);
      }
      expect(await seen(C1, 'tickets')).toBeGreaterThan(0);
      expect(await seen(C1, 'subscriptions')).toBe(0);
      // every person sees exactly the rows the old per-row policies allowed
      const old: Record<string, string> = {
        tickets: 'customer_id = auth.uid() or is_shop_staff(shop_id) or is_admin()',
        invoices: 'is_shop_owner(shop_id)',
        subscriptions: 'is_shop_owner(shop_id) or is_shop_staff(shop_id)',
        shop_usage: 'is_shop_owner(shop_id) or is_shop_staff(shop_id)',
      };
      for (const uid of [OWNER, WORKER, ADMIN, C1, C2, C3, STRANGER]) {
        for (const [t, rule] of Object.entries(old)) {
          await as(uid);
          const want = (await one<{ n: number }>(`select count(*)::int as n from ${t} where ${rule}`))!.n;
          await db.exec('set role app_user');
          try { expect([uid, t, (await one<{ n: number }>(`select count(*)::int as n from ${t}`))!.n]).toEqual([uid, t, want]); }
          finally { await db.exec('reset role'); }
        }
      }
    } finally { await db.query('rollback'); }
  });

  it('nearby_shops and shops_search still find shops by distance and «everywhere» shops from anywhere', async () => {
    await as(null);
    const near = (await db.query<{ id: string }>(`select id from nearby_shops(29.96, 31.25, 5)`)).rows.map((r) => r.id);
    expect(near).toContain(shop);
    const far = (await db.query<{ id: string }>(`select id from nearby_shops(24.09, 32.9, 5)`)).rows.map((r) => r.id);
    expect(far).not.toContain(shop);
    await db.query('begin');
    try {
      await db.query(`update shops set everywhere = true where id = $1`, [shop]);
      expect((await db.query<{ id: string }>(`select id from nearby_shops(24.09, 32.9, 5)`)).rows.map((r) => r.id)).toContain(shop);
      const s = (await one<{ r: { shops: { id: string }[] } }>(`select shops_search(24.09, 32.9, 5) as r`))!.r;
      expect(s.shops.map((x) => x.id)).toContain(shop);
    } finally { await db.query('rollback'); }
    const s = (await one<{ r: { shops: { id: string }[] } }>(`select shops_search(29.96, 31.25, 5) as r`))!.r;
    expect(s.shops.map((x) => x.id)).toContain(shop);
  });
});

describe('push delivery retries (refactor PR 4)', () => {
  it('sends the scheduler request only to the configured deployment with its Vault secret', async () => {
    await db.query('begin');
    try {
      await db.exec(`
        create schema vault;
        create schema net;
        create table vault.decrypted_secrets (name text primary key, decrypted_secret text);
        create table push_schedule_fixture (target text, payload jsonb);
        create function net.http_post(url text, body jsonb, timeout_milliseconds int, headers jsonb) returns bigint
        language sql as $$ insert into push_schedule_fixture values (url, headers) returning 1::bigint $$;
        insert into vault.decrypted_secrets values ('cron_secret', 'fixture-value');
      `);
      await db.query('select public.push_flush_call()');
      await db.query("insert into vault.decrypted_secrets values ('push_flush_url', 'https://example.test/api/push/flush')");
      await db.query('select public.push_flush_call()');
      expect(await one('select count(*)::int as requests from push_schedule_fixture')).toEqual({ requests: 0 });
      const stagingUrl = 'https://ehlaqly-staging-staging.up.railway.app/api/push/flush';
      await db.query("update vault.decrypted_secrets set decrypted_secret = $1 where name = 'push_flush_url'", [stagingUrl]);
      await db.query('select public.push_flush_call()');
      await db.query("delete from vault.decrypted_secrets where name = 'cron_secret'");
      await db.query('select public.push_flush_call()');
      expect((await db.query("select target, payload->>'x-cron-secret' as secret from push_schedule_fixture")).rows)
        .toEqual([{ target: stagingUrl, secret: 'fixture-value' }]);
      // only the cron job's own call is marked, so the stopped-cron alert can't be hidden by notifications (R27.9)
      await db.exec(`insert into vault.decrypted_secrets values ('cron_secret', 'fixture-value');
        select set_config('ehlaqly.push_source', 'cron', true);
        select public.push_flush_call();`);
      expect((await db.query("select payload->>'x-push-source' as source, payload->>'x-cron-secret' as secret from push_schedule_fixture")).rows)
        .toEqual([{ source: null, secret: 'fixture-value' }, { source: 'cron', secret: 'fixture-value' }]);
    } finally { await db.query('rollback'); }
  });

  it('a claimed push stays unsent until delivered, retries, and gives up after 5 tries; old rows are skipped', async () => {
    await db.query('begin');
    try {
      await db.query(`update notifications set sent_at = now() where sent_at is null`);
      const id = (await one<{ id: number }>(`insert into notifications (user_id, kind, title, body) values ($1, 'bell', 't', 'b') returning id`, [C1]))!.id;
      const old = (await one<{ id: number }>(`insert into notifications (user_id, kind, title, body, created_at)
        values ($1, 'bell', 't', 'b', now() - interval '31 minutes') returning id`, [C1]))!.id;
      const claim = async () => (await db.query<{ id: number }>(`select id from push_claim(200)`)).rows.map((r) => Number(r.id));
      expect(await claim()).toEqual([Number(id)]);
      expect(await claim()).toEqual([]);                       // claimed: a second run in the same minute skips it
      expect(await one(`select failed_at is not null as f from notifications where id = $1`, [old])).toEqual({ f: true });
      await db.query(`select push_finish('{}', array[$1]::bigint[])`, [id]);
      expect(await one(`select sent_at is null as waiting, failed_at is null as alive from notifications where id = $1`, [id]))
        .toEqual({ waiting: true, alive: true });
      for (let i = 2; i <= 5; i++) {
        await db.query(`update notifications set claimed_at = now() - interval '1 minute' where id = $1`, [id]);
        expect(await claim()).toEqual([Number(id)]);
        await db.query(`select push_finish('{}', array[$1]::bigint[])`, [id]);
      }
      expect(await one(`select attempts, sent_at is null as unsent, failed_at is not null as gave_up from notifications where id = $1`, [id]))
        .toEqual({ attempts: 5, unsent: true, gave_up: true });
      const ok = (await one<{ id: number }>(`insert into notifications (user_id, kind, title, body) values ($1, 'bell', 't', 'b') returning id`, [C1]))!.id;
      expect(await claim()).toEqual([Number(ok)]);
      await db.query(`select push_finish(array[$1]::bigint[], '{}')`, [ok]);
      expect(await one(`select sent_at is not null as sent from notifications where id = $1`, [ok])).toEqual({ sent: true });
      expect(await one(`select has_function_privilege('authenticated', 'push_claim(int)', 'execute') as a,
        has_function_privilege('anon', 'push_finish(bigint[],bigint[])', 'execute') as b`)).toEqual({ a: false, b: false });
    } finally { await db.query('rollback'); }
  });
});


describe('deleted account startup and token isolation (#356)', () => {
  it('denies tombstoned RPCs and direct RLS reads/writes, preserves retries and new accounts', async () => {
    const retired = 'eac20261-2120-4000-8000-000000000451';
    const active = 'eac20261-2120-4000-8000-000000000452';
    const fresh = 'eac20261-2120-4000-8000-000000000453';
    await db.query('begin');
    try {
      await db.exec('grant usage on schema public, auth to authenticated');
      await db.query(`insert into auth.users(id) values ($1),($2),($3)`, [retired, active, fresh]);
      await db.query(`insert into profiles(id, full_name, deleted_at) values
        ($1,'Synthetic tombstone',now()),($2,'Synthetic active',null)
        on conflict(id) do update set full_name=excluded.full_name, deleted_at=excluded.deleted_at`, [retired, active]);
      await db.query(`insert into push_tokens(token,user_id) values
        ('synthetic-retired-356',$1),('synthetic-active-356',$2)`, [retired, active]);
      await db.query(`select set_config('request.jwt.claims', '', true)`);
      await as(retired);
      await db.exec('set local role authenticated');
      expect(await one('select session_alive() as alive')).toEqual({ alive: false });
      expect(await one('select count(*)::int as n from profiles where id = $1', [retired])).toEqual({ n: 0 });
      expect(await one('select count(*)::int as n from push_tokens where user_id = $1', [retired])).toEqual({ n: 0 });
      await db.query('savepoint rpc_rejected');
      expect(await fails(`select ensure_profile('Synthetic changed',null)`)).toMatch(/الحساب ده اتمسح/);
      await db.query('rollback to savepoint rpc_rejected');
      await db.query('savepoint startup_rejected');
      expect(await fails('select whoami()')).toMatch(/الحساب ده اتمسح/);
      await db.query('rollback to savepoint startup_rejected');
      await db.query('savepoint push_rejected');
      expect(await fails(`insert into push_tokens(token,user_id) values ('synthetic-denied-356',$1)`, [retired])).not.toBeNull();
      await db.query('rollback to savepoint push_rejected');
      await db.query('select delete_my_account()');
      await db.query('select delete_my_account()');
      await as(active);
      expect(await one('select session_alive() as alive')).toEqual({ alive: true });
      expect(await one('select count(*)::int as n from profiles where id = $1', [active])).toEqual({ n: 1 });
      expect(await one('select count(*)::int as n from push_tokens where user_id = $1', [active])).toEqual({ n: 1 });
      expect(await one(`select (ensure_profile('Synthetic updated',null)).full_name as name`)).toEqual({ name: 'Synthetic updated' });
      await as(fresh);
      expect(await one(`select whoami()->>'id' as id`)).toEqual({ id: fresh });
      expect(await one(`select (ensure_profile('Synthetic new',null)).full_name as name`)).toEqual({ name: 'Synthetic new' });
      await db.exec('reset role');
      expect(await one('select full_name from profiles where id = $1', [retired])).toEqual({ full_name: 'Synthetic tombstone' });
    } finally {
      await db.query('rollback');
      await as(null);
    }
  });

  it('closes platform_role, is_shop_staff, is_shop_owner, booking_chat_badges and shop_state for suspended/deleted callers', async () => {
    await db.query('begin');
    try {
      await db.query(`select set_config('request.jwt.claims', '', true)`);
      // Suspended admin loses platform_role and is_admin()
      await db.query(`update profiles set suspended_at = now() where id = $1`, [ADMIN]);
      await as(ADMIN);
      expect(await one(`select platform_role($1) as r, is_admin() as a`, [ADMIN])).toEqual({ r: null, a: false });

      // Suspended shop owner loses is_shop_staff, is_shop_owner, booking_chat_badges, and staff fields in shop_state
      await db.query(`update profiles set suspended_at = now() where id = $1`, [OWNER]);
      await as(OWNER);
      expect(await one(`select is_shop_staff($1) as s, is_shop_owner($1) as o`, [shop])).toEqual({ s: false, o: false });
      await db.query('savepoint badges_rejected');
      expect(await fails(`select booking_chat_badges(array[$1]::uuid[])`, [shop])).toMatch(/الحساب ده متوقف/);
      await db.query('rollback to savepoint badges_rejected');
      const st = (await one<{ s: { queue: { source: string | null }[] } }>(`select shop_state($1) as s`, [shop]))!.s;
      expect(st.queue.every((q) => q.source === null)).toBe(true);
    } finally {
      await db.query('rollback');
      await as(null);
    }
  });
});

describe('deleted account guard gaps (#356)', () => {
  it('blocks my_has_gmail, my_sign_in_ways and phone_unlink for a tombstoned profile', async () => {
    const dead = 'eac20261-2120-4000-8000-000000000461';
    const alive = 'eac20261-2120-4000-8000-000000000462';
    await db.query('begin');
    try {
      await db.exec('grant usage on schema public, auth to authenticated');
      await db.query(`insert into auth.users(id) values ($1),($2)`, [dead, alive]);
      await db.query(`insert into profiles(id, full_name, phone, deleted_at) values
        ($1,'Dead 356','01500000061',now()),($2,'Alive 356','01500000062',null)`, [dead, alive]);
      await db.query(`select set_config('request.jwt.claims', '', true)`);

      await as(dead);
      await db.exec('set local role authenticated');
      await db.query('savepoint g1');
      expect(await fails('select my_has_gmail()')).toMatch(/الحساب ده اتمسح/);
      await db.query('rollback to savepoint g1');
      await db.query('savepoint g2');
      expect(await fails('select my_sign_in_ways()')).toMatch(/الحساب ده اتمسح/);
      await db.query('rollback to savepoint g2');
      await db.query('savepoint g3');
      expect(await fails('select phone_unlink()')).toMatch(/الحساب ده اتمسح/);
      await db.query('rollback to savepoint g3');

      await as(alive);
      expect(await one('select my_has_gmail() as g')).toHaveProperty('g');
      const ways = await one<{ w: { login: string } }>('select my_sign_in_ways() as w');
      expect(ways).toHaveProperty('w.login');
    } finally {
      await db.query('rollback');
      await as(null);
    }
  });
});

describe('shop_page_boot (B-02)', () => {
  it('gives every public shop part in one call, each equal to its own call, for a visitor and a customer', async () => {
    const single: Record<string, string> = {
      barbers: 'shop_barbers', book_window: 'shop_book_window', custom_services: 'shop_custom_services', extras: 'shop_extras',
      hours: 'shop_hours_get', loyalty: 'shop_loyalty', queue: 'shop_queue_state', worker_prices: 'shop_worker_prices',
    };
    for (const who of [null, C3]) {
      await as(who);
      const boot = (await one<{ b: Record<string, unknown> }>(`select shop_page_boot($1) as b`, [shop]))!.b;
      expect(Object.keys(boot).sort()).toEqual(Object.keys(single).sort());
      for (const [k, fn] of Object.entries(single)) {
        const own = (await one<{ v: unknown }>(`select ${fn}($1) as v`, [shop]))!.v;
        expect([k, boot[k]]).toEqual([k, own]);
      }
    }
    const grants = await one<{ anon: boolean; auth: boolean }>(
      `select has_function_privilege('anon', 'shop_page_boot(uuid)', 'execute') as anon, has_function_privilege('authenticated', 'shop_page_boot(uuid)', 'execute') as auth`);
    expect(grants).toEqual({ anon: true, auth: true });
  });
});

describe('desk_boot and batch saves (refactor part 9)', () => {
  it('desk_boot gives the owner every part, each equal to its own call', async () => {
    await as(OWNER);
    const boot = (await one<{ b: Record<string, unknown> }>(`select desk_boot($1) as b`, [shop]))!.b;
    expect(Object.keys(boot).sort()).toEqual(['acc', 'access', 'entitlements', 'favorites', 'home', 'identity', 'setup']);
    const single: Record<string, string> = {
      acc: 'acc_settings_get($1)', access: 'shop_my_access($1)', entitlements: 'shop_entitlements($1)',
      favorites: 'to_jsonb(desk_favorites_get($1))', home: 'shop_home_status($1)', identity: 'shop_approval_info($1)', setup: 'shop_setup_get($1)',
    };
    for (const [k, fn] of Object.entries(single)) {
      if (boot[k] === null) continue;   // a part that failed is read on its own by the app
      const own = (await one<{ v: unknown }>(`select ${fn}::jsonb as v`, [shop]))!.v;
      expect([k, boot[k]]).toEqual([k, own]);
    }
    expect(boot.access).not.toBeNull();
    expect(boot.favorites).not.toBeNull();
  });

  it('desk_boot refuses someone who is not on the shop, and anon cannot call it', async () => {
    await as(C3);
    expect(await fails(`select desk_boot($1)`, [shop])).toBeTruthy();
    const grants = await one<{ anon: boolean; auth: boolean }>(
      `select has_function_privilege('anon', 'desk_boot(uuid)', 'execute') as anon, has_function_privilege('authenticated', 'desk_boot(uuid)', 'execute') as auth`);
    expect(grants).toEqual({ anon: false, auth: true });
  });

  it('shop_service_minutes_batch saves every row or none', async () => {
    await as(OWNER);
    const before = (await db.query<{ key: string; duration_min: number | null }>(
      `select key, duration_min from shop_services where shop_id = $1 and key in ('hair', 'beard') order by key`, [shop])).rows;
    await db.query(`select shop_service_minutes_batch($1, '[{"key":"hair","minutes":35},{"key":"beard","minutes":20}]'::jsonb)`, [shop]);
    const mins = async () => Object.fromEntries((await db.query<{ key: string; duration_min: number }>(
      `select key, duration_min from shop_services where shop_id = $1 and key in ('hair', 'beard')`, [shop])).rows.map((r) => [r.key, r.duration_min]));
    expect(await mins()).toEqual({ hair: 35, beard: 20 });
    expect(await fails(`select shop_service_minutes_batch($1, '[{"key":"hair","minutes":40},{"key":"beard","minutes":999}]'::jsonb)`, [shop])).toBeTruthy();
    expect(await mins()).toEqual({ hair: 35, beard: 20 });   // the good row rolled back with the bad one
    expect(await fails(`select shop_service_minutes_batch($1, '{"key":"hair"}'::jsonb)`, [shop])).toBeTruthy();
    await as(C3);
    expect(await fails(`select shop_service_minutes_batch($1, '[{"key":"hair","minutes":30}]'::jsonb)`, [shop])).toBeTruthy();
    await as(OWNER);
    for (const r of before) await db.query(`update shop_services set duration_min = $3 where shop_id = $1 and key = $2`, [shop, r.key, r.duration_min]);
  });

  it('shop_services_configure_batch saves every service or none', async () => {
    await as(OWNER);
    const before = (await db.query<{ key: string; price: number; active: boolean; duration_min: number | null; description: string; photo_url: string | null; display_name: string | null }>(
      `select key, price, active, duration_min, description, photo_url, display_name from shop_services where shop_id = $1 and key in ('hair', 'beard') order by key`, [shop])).rows;
    const names = Object.fromEntries((await db.query<{ key: string; name: string }>(
      `select key, name from service_catalog where key in ('hair', 'beard')`)).rows.map((r) => [r.key, r.name]));
    const item = (key: string, price: number, duration: number) => ({ key, name: names[key], price, active: true, description: null, photo: null, duration });
    await db.query(`select shop_services_configure_batch($1, $2::jsonb)`, [shop, JSON.stringify([item('hair', 90, 30), item('beard', 45, 15)])]);
    const prices = async () => Object.fromEntries((await db.query<{ key: string; price: number }>(
      `select key, price from shop_services where shop_id = $1 and key in ('hair', 'beard')`, [shop])).rows.map((r) => [r.key, r.price]));
    expect(await prices()).toEqual({ hair: 90, beard: 45 });
    expect(await fails(`select shop_services_configure_batch($1, $2::jsonb)`, [shop, JSON.stringify([item('hair', 95, 30), item('beard', 50, 999)])])).toBeTruthy();
    expect(await prices()).toEqual({ hair: 90, beard: 45 });
    for (const r of before) await db.query(`update shop_services set price = $3, active = $4, duration_min = $5, description = $6, photo_url = $7, display_name = $8 where shop_id = $1 and key = $2`,
      [shop, r.key, r.price, r.active, r.duration_min, r.description, r.photo_url, r.display_name]);
  });
  it('shop_dashboard upcoming includes assigned staff, arrival and chat flags and stays staff-only', async () => {
    await as(OWNER);
    const chairId = (await db.query<{ id: string }>(`select id from chairs where shop_id = $1 order by position limit 1`, [shop])).rows[0].id;
    const grp = '00000000-0000-0000-0000-00000000d001';
    const tk = (await db.query<{ id: string }>(
      `insert into tickets (shop_id, customer_id, group_id, name, services, price, duration_min, status, source, chair_id, scheduled_at)
       values ($1, $2, $3, 'زبون تايملاين', array['hair'], 80, 30, 'booked', 'app', $4,
         ((now() at time zone 'Africa/Cairo')::date + time '12:00') at time zone 'Africa/Cairo') returning id`,
      [shop, C1, grp, chairId])).rows[0].id;
    try {
      const dash = (await db.query<{ d: { upcoming: { id: string; chair_id: string | null; barber: string | null; group_id: string | null; can_chat: boolean }[] } }>(
        `select shop_dashboard($1) as d`, [shop])).rows[0].d;
      const row = dash.upcoming.find((u) => u.id === tk);
      expect(row).toBeDefined();
      expect(row?.chair_id).toBe(chairId);
      expect(row?.barber).toBeTruthy();
      expect(row?.group_id).toBe(grp);
      expect(typeof row?.can_chat).toBe('boolean');
      // Unauthorized user and anon cannot call shop_dashboard
      await as(C2);
      expect(await fails(`select shop_dashboard($1)`, [shop])).toBeTruthy();
      await as(null);
      expect(await fails(`select shop_dashboard($1)`, [shop])).toBeTruthy();
    } finally {
      await as(OWNER);
      await db.query(`delete from tickets where id = $1`, [tk]);
    }
  });
});

describe('public shop code from 1000 (Admin 3.0 A3.3, 20261214041803_shop_public_code.sql)', () => {
  const C_OWNER1 = '00000000-0000-0000-0000-0000000004a1';
  const C_OWNER2 = '00000000-0000-0000-0000-0000000004a2';
  const C_OWNER3 = '00000000-0000-0000-0000-0000000004a3';
  const code = async (id: string) => (await one<{ c: number }>(`select shop_code as c from shops where id = $1`, [id]))!.c;
  const open = async (owner: string, phone: string, name: string) => {
    await as(owner);
    return (await one<{ id: string }>(
      `select register_owner('مالك', $1, $2, 'المعادي', 29.96, 31.25, '', array['مالك'], '{"hair":80}'::jsonb) as id`, [phone, name]))!.id;
  };

  beforeAll(async () => {
    for (const id of [C_OWNER1, C_OWNER2, C_OWNER3]) await db.query('insert into auth.users values ($1)', [id]);
  });

  it('every shop has a unique code from 1000, old ones numbered by creation order', async () => {
    const r = (await one<{ n: number; nulls: number; low: number; dup: number; unordered: number }>(`
      select count(*)::int as n, count(*) filter (where shop_code is null)::int as nulls,
             coalesce(min(shop_code), 1000)::int as low, (count(*) - count(distinct shop_code))::int as dup,
             (select count(*)::int from (select shop_code, created_at,
                 lag(shop_code) over (order by created_at, shop_code) as prev, lag(created_at) over (order by created_at, shop_code) as prev_at
               from shops) x where x.prev_at < x.created_at and x.prev > x.shop_code) as unordered
      from shops`))!;
    expect(r.n).toBeGreaterThan(0);
    expect(r).toMatchObject({ nulls: 0, dup: 0, unordered: 0 });
    expect(r.low).toBeGreaterThanOrEqual(1000);
  });

  it('a new shop gets the next code; a code chosen by hand is ignored', async () => {
    const before = (await one<{ m: number }>(`select max(shop_code)::int as m from shops`))!.m;
    const a = await open(C_OWNER1, '01066100001', 'صالون الكود الأول');
    expect(await code(a)).toBeGreaterThan(before);
    await db.query(`insert into shops (owner_id, name, slug, lat, lng, invite_code, shop_code)
      values ($1, 'صالون يدوي', 'code-hand-pick', 29.9, 31.2, 'code-hand-pick', 1000)`, [C_OWNER1]);
    const hand = (await one<{ c: number }>(`select shop_code as c from shops where slug = 'code-hand-pick'`))!.c;
    expect(hand).toBeGreaterThan(await code(a));
    await db.query(`delete from shops where slug = 'code-hand-pick'`);
  });

  it('the code never changes', async () => {
    const a = await open(C_OWNER2, '01066100002', 'صالون الكود الثابت');
    const c = await code(a);
    expect(await fails(`update shops set shop_code = shop_code + 1 where id = $1`, [a])).toMatch(/ثابت/);
    await db.query(`update shops set name = 'صالون الكود الثابت ٢', shop_code = shop_code where id = $1`, [a]);
    expect(await code(a)).toBe(c);
  });

  it('a purged shop code is never handed out again', async () => {
    const a = await open(C_OWNER3, '01066100003', 'صالون الكود الممسوح');
    const c = await code(a);
    await as(ADMIN);
    await one(`select admin_purge_shop($1) as r`, [a]);
    expect(await one(`select 1 from shops where id = $1`, [a])).toBeUndefined();
    const b = await open(C_OWNER3, '01066100004', 'صالون بعد المسح');
    expect(await code(b)).toBeGreaterThan(c);
  });

  it('the browser cannot read or use the code sequence yet (A3.4 decides where it shows)', async () => {
    const r = (await one<{ anon: boolean; auth: boolean; seq: boolean }>(`
      select has_column_privilege('anon', 'public.shops', 'shop_code', 'select') as anon,
             has_column_privilege('authenticated', 'public.shops', 'shop_code', 'select') as auth,
             has_sequence_privilege('authenticated', 'public.shop_code_seq', 'usage') as seq`))!;
    expect(r).toEqual({ anon: false, auth: false, seq: false });
  });
});

describe('shop code shown and searched (Admin 3.0 A3.4, 20261214043512_shop_code_show_and_search.sql)', () => {
  const K_OWNER = '00000000-0000-0000-0000-0000000004b1';
  const K_STRANGER = '00000000-0000-0000-0000-0000000004b2';
  const ar = (n: number) => String(n).replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
  let shopId = '';
  let code = 0;
  const listed = async (name: string, phone: string) => {
    await as(K_OWNER);
    const id = (await one<{ id: string }>(`select register_owner('كود', $1, $2, 'السويس شارع الجيش', 29.9713, 32.5281) as id`, [phone, name]))!.id;
    await as(ADMIN);
    await db.query(`select admin_set_verified($1, true)`, [id]);
    await db.query(`select admin_location_set($1, 'confirm')`, [id]);
    return id;
  };
  const found = async (q: string, where = '') => {
    await as(null);
    const r = (await one<{ r: { shops: { id: string; shop_code: number }[] } }>(`select shops_search(p_q => $1${where}, p_limit => 50) as r`, [q]))!.r;
    return r.shops;
  };

  beforeAll(async () => {
    await db.query(`insert into auth.users (id) values ($1), ($2)`, [K_OWNER, K_STRANGER]);
    shopId = await listed('صالون الكود المعروض', '01066200001');
    code = (await one<{ c: number }>(`select shop_code as c from shops where id = $1`, [shopId]))!.c;
  });
  afterAll(async () => { await as(ADMIN); });

  it('the shop page and search cards show the code', async () => {
    await as(null);
    const slug = (await one<{ s: string }>(`select slug as s from shops where id = $1`, [shopId]))!.s;
    expect((await one<{ p: { shop_code: number } }>(`select shop_public($1) as p`, [slug]))!.p.shop_code).toBe(code);
    expect((await found('صالون الكود المعروض')).find((s) => s.id === shopId)?.shop_code).toBe(code);
  });

  it('a code in English or Arabic digits finds the shop, even far from the searcher', async () => {
    for (const q of [String(code), ar(code), ` ${ar(code)} `]) expect((await found(q)).map((s) => s.id)).toContain(shopId);
    // a searcher in Alexandria with a 1 km radius still finds the Suez shop by its code, not by its name
    const far = ", p_lat => 31.2163, p_lng => 29.9471, p_radius_km => 1";
    expect((await found(ar(code), far)).map((s) => s.id)).toContain(shopId);
    expect((await found('صالون الكود المعروض', far)).map((s) => s.id)).not.toContain(shopId);
  });

  it('a hidden, suspended or System Only shop is not found by its code', async () => {
    await as(ADMIN);
    for (const [set, undo] of [
      ['update shops set admin_hidden = true where id = $1', 'update shops set admin_hidden = false where id = $1'],
      ['update shops set admin_suspended = true where id = $1', 'update shops set admin_suspended = false where id = $1'],
      [`update subscriptions set plan = 'system' where shop_id = $1`, `update subscriptions set plan = 'start' where shop_id = $1`],
    ]) {
      const plan = (await one<{ p: string }>(`select plan as p from subscriptions where shop_id = $1`, [shopId]))!.p;
      await db.query(set, [shopId]);
      expect((await found(String(code))).map((s) => s.id)).not.toContain(shopId);
      await db.query(undo, [shopId]);
      await db.query(`update subscriptions set plan = $2 where shop_id = $1`, [shopId, plan]);
    }
    expect((await found(String(code))).map((s) => s.id)).toContain(shopId);
  });

  it('the admin finds it by code in Ctrl+K and the shops list; others cannot', async () => {
    await as(ADMIN);
    const s = (await one<{ r: { shops: { id: string; shop_code: number }[] } }>(`select admin_search($1) as r`, [ar(code)]))!.r.shops;
    expect(s.find((x) => x.id === shopId)?.shop_code).toBe(code);
    const list = (await one<{ r: { id: string; shop_code: number }[] }>(`select admin_shops($1) as r`, [String(code)]))!.r;
    expect(list.map((x) => x.id)).toEqual([shopId]);
    await as(K_STRANGER);
    expect(await fails(`select admin_search($1)`, [String(code)])).toMatch(/مش مسموح/);
  });

  it('digits_norm stays internal', async () => {
    expect(await one(`select digits_norm('٠١٢٣ ۴۵') as d`)).toEqual({ d: '0123 45' });
    expect((await one<{ x: boolean }>(`select has_function_privilege('anon', 'digits_norm(text)', 'execute') or has_function_privilege('authenticated', 'digits_norm(text)', 'execute') as x`))!.x).toBe(false);
  });
});

describe('shop code on bookings, receipts, share and support (Admin 3.0 A3.4 part 2)', () => {
  it('every view of a booking, a receipt, the desk and the admin views carry the shop code', async () => {
    await clearQueue(); await setUsed(0);
    const code = (await one<{ c: number }>(`select shop_code as c from shops where id = $1`, [shop]))!.c;
    expect(code).toBeGreaterThanOrEqual(1000);
    const r = await request(C1, '[["hair"]]', 'shop-code-part2-01');
    try {
      if (r.status === 'requested') await respond(r.request_id, true);
      await as(C1);
      const mine = (await one<{ b: { request_id: string; shop_code: number }[] }>(`select my_bookings() as b`))!.b;
      expect(mine.find((b) => b.request_id === r.request_id)?.shop_code).toBe(code);
      expect((await one<{ i: { shop_code: number } }>(`select booking_ticket_info($1) as i`, [r.request_id]))!.i.shop_code).toBe(code);
      const tok = (await one<{ s: { token: string } }>(`select booking_share_create($1) as s`, [r.request_id]))!.s.token;
      await as(null);
      expect((await one<{ v: { shop_code: number } }>(`select booking_share_view($1) as v`, [tok]))!.v.shop_code).toBe(code);
      await as(OWNER);
      const rc = (await one<{ r: { id: string } }>(`select shop_receipt_create($1, '[{"key":"hair"}]'::jsonb, 'street') as r`, [shop]))!.r;
      expect((await one<{ i: { shop_code: number } }>(`select shop_invoice($1) as i`, [rc.id]))!.i.shop_code).toBe(code);
      expect((await one<{ d: { shop_code: number } }>(`select shop_desk_info($1) as d`, [shop]))!.d.shop_code).toBe(code);
      await as(ADMIN);
      expect((await one<{ d: { shop_code: number } }>(`select admin_booking_detail($1) as d`, [r.ticket_ids[0]]))!.d.shop_code).toBe(code);
      expect((await one<{ d: { shop_code: number } }>(`select admin_shop_detail($1) as d`, [shop]))!.d.shop_code).toBe(code);
      expect((await one<{ d: { shop_code: number } }>(`select support_requester_shop($1) as d`, [OWNER]))!.d.shop_code).toBe(code);
    } finally {
      await clearQueue();
    }
  });
});

describe('generated types match the migrations (refactor part 8)', () => {
  // The CI check that database.types.ts is not stale: every function the migrations leave in public (trigger
  // functions aside) is in the generated file with the same argument names per overload, and nothing else is.
  // A migration that adds, drops or renames a function or an argument without refreshing the file fails here.
  it('has every public function with the same argument names', async () => {
    const typed = schemaFunctions();
    const rows = (await db.query<{ name: string; args: string[] }>(`
      select p.proname as name,
        case when p.proargnames is null then '{}'::text[] else array(select a.n from unnest(p.proargnames, coalesce(p.proargmodes, array_fill('i'::"char", array[cardinality(p.proargnames)]))) as a(n, m)
                       where a.m in ('i', 'b', 'v') and a.n <> '' order by 1) end as args
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.prorettype <> 'trigger'::regtype`)).rows;
    const sig = (keys: Iterable<string>) => [...keys].sort().join(',');
    const live = new Map<string, string[]>();
    for (const r of rows) live.set(r.name, [...(live.get(r.name) ?? []), sig(r.args)].sort());
    const gen = new Map([...typed].map(([name, sigs]) => [name, sigs.map((x) => sig(x.keys)).sort()]));
    const stale = [...new Set([...live.keys(), ...gen.keys()])].sort()
      .filter((name) => JSON.stringify(live.get(name)) !== JSON.stringify(gen.get(name)))
      .map((name) => `${name}: migrations ${JSON.stringify(live.get(name) ?? null)}, database.types.ts ${JSON.stringify(gen.get(name) ?? null)}`);
    expect(stale).toEqual([]);
  });
});

describe('shop 360 activity (20261214211626_admin_shop_activity.sql)', () => {
  const A_OWNER = '00000000-0000-0000-0000-0000000004c1';
  const A_MKT = '00000000-0000-0000-0000-0000000004c2';
  let aShop = '';
  type Activity = { bookings: { status: string }[] | null; reviews: unknown[] | null; notes: { body: string }[]; audit: { target_table: string }[] | null };
  const activity = async () => (await one<{ a: Activity }>(`select admin_shop_activity($1) as a`, [aShop]))!.a;

  beforeAll(async () => {
    for (const id of [A_OWNER, A_MKT]) await db.query('insert into auth.users values ($1)', [id]);
    await as(A_OWNER);
    aShop = (await one<{ id: string }>(
      `select register_owner('مالك النشاط', '01066000041', 'صالون النشاط', 'الدقي', 30.04, 31.21, '', array['مالك'], '{"hair":80}'::jsonb) as id`))!.id;
    await as(A_MKT); await one(`select ensure_profile('تسويق النشاط', '01066000042')`);
    await db.query(`update profiles set role = 'admin' where id = $1`, [A_MKT]);
    await db.query(`insert into platform_roles (user_id, role) values ($1, 'marketing')`, [A_MKT]);
  });

  it('only the admin team reads it; a shop that does not exist is refused', async () => {
    await as(A_OWNER);
    expect(await fails(`select admin_shop_activity($1)`, [aShop])).toMatch(/مش مسموح/);
    await as(ADMIN);
    expect(await fails(`select admin_shop_activity(gen_random_uuid())`)).toMatch(/مش موجود/);
    expect(await one(`select has_function_privilege('anon', 'admin_shop_activity(uuid)', 'execute') as ok`)).toEqual({ ok: false });
  });

  it('shows the shop own bookings, notes and audit rows to a full admin', async () => {
    await as(ADMIN);
    await db.query(`select admin_set_verified($1, false)`, [aShop]);
    await db.query(`select admin_set_verified($1, true)`, [aShop]);
    await db.query(`select admin_crm_note_add($1, 'note', null, 'ملاحظة النشاط')`, [aShop]);
    await db.query(`insert into tickets (shop_id, customer_id, no, name, phone, source, services, duration_min, price, status, queue_pos)
      values ($1, $2, 1, 'زبون', '01066000043', 'app', '{}', 30, 80, 'requested', 0)`, [aShop, C1]);
    const a = await activity();
    expect(a.bookings).toHaveLength(1);
    expect(a.bookings![0].status).toBe('requested');
    expect(a.reviews).toEqual([]);
    expect(a.notes.map((n) => n.body)).toEqual(['ملاحظة النشاط']);
    expect(a.audit!.some((r) => r.target_table === 'shops')).toBe(true);
    await db.query(`delete from tickets where shop_id = $1`, [aShop]);
  });

  it('a role without bookings, moderation or audit rights gets those parts empty (null), notes only', async () => {
    await as(A_MKT);
    const a = await activity();
    expect(a.bookings).toBeNull();
    expect(a.reviews).toBeNull();
    expect(a.audit).toBeNull();
    expect(a.notes).toHaveLength(1);
  });
});

describe('free days, a shop\'s own discount, and stopping a refunded plan (20261215171232_admin_free_days_shop_discount.sql)', () => {
  const D_OWNER = '00000000-0000-0000-0000-0000000004d1';
  const D_ADMIN = '00000000-0000-0000-0000-0000000004d2';
  let dShop = '';
  let refNo = 0;
  const tx = (name: string, run: () => Promise<void>) => it(name, async () => {
    await db.query('begin');
    try { await run(); } finally { await db.query('rollback'); }
  });
  // a refused statement aborts the surrounding transaction, so each one runs inside its own savepoint
  const refused = async (sql: string, args: unknown[] = []) => {
    await db.query('savepoint refused');
    const message = await fails(sql, args);
    await db.query('rollback to savepoint refused');
    return message;
  };
  const sub = async () => (await one<{ status: string; plan: string; left_: number; state: string; days: number }>(
    `select status, plan, deal_months_left as left_, sub_state(shop_id) as state,
       round(extract(epoch from (coalesce(trial_ends_at, period_end) - now())) / 86400)::int as days from subscriptions where shop_id = $1`, [dShop]))!;
  const running = (days: number) => db.query(
    `update subscriptions set plan = 'pro', status = 'active', cycle = 'month', trial_ends_at = null, period_end = now() + make_interval(days => $2) where shop_id = $1`, [dShop, days]);
  type Order = { id: string; egp: number; discount_pct: number; coupon: string | null; shop_pct: number | null };
  const order = async (plan = 'pro', cycle = 'month', coupon: string | null = null) => {
    await as(D_OWNER);
    return (await one<{ o: Order }>(`select plan_order($1, $2, $3, 'instapay', $4) as o`, [dShop, plan, cycle, coupon]))!.o;
  };
  const pay = async (o: Order) => {
    refNo += 1;
    await as(D_OWNER);
    await db.query(`select submit_subscription_transfer($1, '01011113333', $2, 'image/png', $3)`, [o.id, `DEAL-${refNo}`, `iVBORw0KGgoAAB${String(refNo).padStart(2, 'A')}`]);
    await as(D_ADMIN);
    await db.query('select admin_confirm_payment($1, true)', [o.id]);
  };
  const full = async () => (await one<{ e: number }>(`select (plan_quote('pro', 'month')->>'egp_full')::int as e`))!.e;

  beforeAll(async () => {
    for (const id of [D_OWNER, D_ADMIN]) await db.query('insert into auth.users (id) values ($1)', [id]);
    await as(D_OWNER);
    dShop = (await one<{ id: string }>(
      `select register_owner('مالك الخصم', '01066000051', 'صالون الخصم', 'الدقي', 30.04, 31.21, '', array['مالك'], '{"hair":80}'::jsonb) as id`))!.id;
    await as(D_ADMIN); await one(`select ensure_profile('أدمن الخصم', '01066000052')`);
    await db.query(`update profiles set role = 'admin' where id = $1`, [D_ADMIN]);
    await db.query(`insert into platform_roles (user_id, role) values ($1, 'admin')`, [D_ADMIN]);
    await db.query(`insert into subscriptions (shop_id, plan, status, trial_ends_at) values ($1, 'pro', 'trial', now() + interval '5 days')
      on conflict (shop_id) do update set plan = 'pro', status = 'trial', trial_ends_at = now() + interval '5 days'`, [dShop]);
    await as(ADMIN);
    await db.query("select admin_set_pay_targets('01012345678', 'ehlaqly@instapay')");
  });

  tx('only a payments admin may do it, with a reason, and the helper is closed', async () => {
    await as(D_OWNER);
    expect(await refused(`select admin_shop_free_days($1, 5, 'سبب كافي')`, [dShop])).toMatch(/مش مسموح/);
    expect(await refused(`select admin_shop_set_deal($1, 20, 3, 'سبب كافي')`, [dShop])).toMatch(/مش مسموح/);
    await as(D_ADMIN);
    expect(await refused(`select admin_shop_free_days($1, 5, ' ')`, [dShop])).toMatch(/سبب/);
    expect(await one(`select has_function_privilege('anon','admin_shop_free_days(uuid,int,text)','execute') as a,
      has_function_privilege('anon','admin_shop_set_deal(uuid,int,int,text)','execute') as b,
      has_function_privilege('anon','admin_refund_payment(uuid,int,text,text,text,boolean)','execute') as c,
      has_function_privilege('authenticated','admin_money_shop(uuid,text)','execute') as d,
      has_function_privilege('authenticated','admin_refund_payment(uuid,int,text,text,text,boolean)','execute') as e`))
      .toEqual({ a: false, b: false, c: false, d: false, e: true });
  });

  tx('free days extend a trial or a paid plan, reopen an ended one, make no invoice, and over 30 needs the super admin', async () => {
    await as(D_ADMIN);
    const days = (n: number) => db.query(`select admin_shop_free_days($1, $2, 'تعويض عن عطل')`, [dShop, n]);
    await days(10);
    expect(await sub()).toMatchObject({ status: 'trial', days: 15 });
    await running(4);
    await days(30);
    expect(await sub()).toMatchObject({ status: 'active', days: 34 });
    await running(-40);
    expect((await sub()).state).toBe('ended');
    await days(7);
    expect(await sub()).toMatchObject({ state: 'active', days: 7 });
    expect(await refused(`select admin_shop_free_days($1, 31, 'تعويض عن عطل')`, [dShop])).toMatch(/للسوبر أدمن/);
    await as(ADMIN);
    await days(31);
    expect(await sub()).toMatchObject({ days: 38 });
    expect(await one('select count(*)::int as n from invoices where shop_id = $1', [dShop])).toEqual({ n: 0 });
    expect(await one(`select count(*)::int as n, sum(days)::int as d from shop_plan_admin_changes where shop_id = $1 and kind = 'free_days'`, [dShop])).toEqual({ n: 4, d: 78 });
  });

  tx('free days wait while an upgrade priced to the current end date is under review', async () => {
    await running(20);
    await db.query(`insert into invoices (shop_id, plan, cycle, usd, egp, egp_per_usd, rate_date, idempotency_key, plan_change, change_from_plan, change_from_end)
      select $1, 'chain', 'month', 5, 250, 50, now(), 'deal-upgrade', 'upgrade', 'pro', period_end from subscriptions where shop_id = $1`, [dShop]);
    await db.query(`insert into subscription_transfer_receipts (invoice_id, mime, image) select id, 'image/png', decode('89504e470d0a1a0a', 'hex') from invoices where idempotency_key = 'deal-upgrade'`);
    await db.query(`update invoices set submitted_at = now() where idempotency_key = 'deal-upgrade'`);
    await as(D_ADMIN);
    expect(await refused(`select admin_shop_free_days($1, 5, 'تعويض عن عطل')`, [dShop])).toMatch(/بتتراجع/);
  });

  tx('the discount counts on monthly payments only, for the agreed number of payments', async () => {
    await running(3);
    // an earlier paid month, so the launch first-month price is out of the way
    await pay(await order());
    const price = await full();
    await as(D_ADMIN);
    expect(await refused(`select admin_shop_set_deal($1, 95, 2, 'اتفاق خاص')`, [dShop])).toMatch(/٩٠/);
    expect(await refused(`select admin_shop_set_deal($1, 20, 13, 'اتفاق خاص')`, [dShop])).toMatch(/١٢/);
    await db.query(`select admin_shop_set_deal($1, 20, 2, 'اتفاق خاص')`, [dShop]);
    const listed = (await one<{ l: { id: string; deal_pct: number | null; deal_months_left: number }[] }>('select admin_shops() as l'))!.l.find((s) => s.id === dShop);
    expect(listed).toMatchObject({ deal_pct: 20, deal_months_left: 2 });
    expect((await order('pro', 'year')).shop_pct).toBeNull();
    const first = await order();
    expect(first).toMatchObject({ egp: Math.round(price * 0.8), discount_pct: 20, shop_pct: 20 });
    expect((await sub()).left_).toBe(2);   // an order alone uses nothing
    await pay(first);
    expect((await sub()).left_).toBe(1);
    await pay(await order());
    expect((await sub()).left_).toBe(0);
    expect(await order()).toMatchObject({ egp: price, shop_pct: null });
    await as(D_ADMIN);
    await db.query(`select admin_shop_set_deal($1, 30, 5, 'اتفاق تاني')`, [dShop]);
    await db.query(`select admin_shop_set_deal($1, null, null, 'اتلغى الاتفاق')`, [dShop]);
    expect(await order()).toMatchObject({ egp: price, shop_pct: null });
  });

  tx('the bigger discount counts alone: launch price, coupon or the shop\'s own', async () => {
    const price = await full();
    await as(D_ADMIN);
    await db.query(`select admin_shop_set_deal($1, 20, 3, 'اتفاق خاص')`, [dShop]);
    const intro = await order();   // the 50% first month beats 20%
    expect(intro.shop_pct).toBeNull();
    expect(intro.egp).toBeLessThan(Math.round(price * 0.8));
    await running(3);
    await pay(intro);
    expect((await sub()).left_).toBe(3);
    await as(ADMIN);
    const until = `(now() + interval '30 days')`;
    await db.query(`insert into coupons (code, kind, pct, expires_at) values ('DEALSMALL', 'pct', 10, ${until}), ('DEALBIG', 'pct', 40, ${until})`);
    const small = await order('pro', 'month', 'DEALSMALL');
    expect(small).toMatchObject({ egp: Math.round(price * 0.8), coupon: null, shop_pct: 20 });   // the code stays unused
    const big = await order('pro', 'month', 'DEALBIG');
    expect(big).toMatchObject({ egp: Math.round(price * 0.6), coupon: 'DEALBIG', shop_pct: null, discount_pct: 0 });
    await pay(big);
    expect((await sub()).left_).toBe(3);
  });

  tx('an upgrade pays the plain difference, without the shop\'s discount', async () => {
    await running(20);
    await as(D_OWNER);
    const quote = async () => (await one<{ q: Record<string, unknown> }>(`select plan_change_quote($1, 'chain', 'month') as q`, [dShop]))!.q;
    const before = await quote();
    await as(D_ADMIN);
    await db.query(`select admin_shop_set_deal($1, 60, 3, 'اتفاق خاص')`, [dShop]);
    await as(D_OWNER);
    const after = await quote();
    expect(after).toMatchObject({ kind: 'upgrade', egp: before.egp });
    expect(after).not.toHaveProperty('base_egp');
    expect(after).not.toHaveProperty('shop_pct');
  });

  const refund = (id: string, egp: number, stop: boolean) =>
    [`select admin_refund_payment($1, $2, 'instapay', '', 'طلب صاحب المحل', $3)`, [id, egp, stop]] as [string, unknown[]];

  tx('a full refund keeps the plan or stops it now without the grace week', async () => {
    await running(-20);
    const o = await order();
    await pay(o);
    expect(await refused(...refund(o.id, o.egp - 1, true))).toMatch(/المبلغ كله/);
    await db.query('savepoint keep');
    await db.query(...refund(o.id, o.egp, false));
    expect((await sub()).state).toBe('active');
    await db.query('rollback to savepoint keep');
    await db.query(...refund(o.id, o.egp, true));
    expect(await sub()).toMatchObject({ status: 'canceled', state: 'ended' });
    // the shop can pay again and is open again
    await pay(await order());
    expect((await sub()).state).toBe('active');
  });

  tx('stopping one of two paid months leaves the other', async () => {
    await running(-20);
    const now_ = await order(); await pay(now_);
    const later = await order(); await pay(later);
    const two = (await sub()).days;
    expect(two).toBeGreaterThan(55);
    for (const o of [now_, later]) {
      await db.query('savepoint one');
      await db.query(...refund(o.id, o.egp, true));
      const s = await sub();
      expect(s.state).toBe('active');
      expect(s.days).toBeGreaterThanOrEqual(28);
      expect(s.days).toBeLessThanOrEqual(31);
      await db.query('rollback to savepoint one');
    }
  });

  // A3.6: a payment that reached the team outside the app
  type Quoted = { plan_name: string; month: number; year: number };
  const outsideQuote = async () => (await one<{ q: Quoted }>('select admin_outside_payment_quote($1) as q', [dShop]))!.q;
  const outside = (egp: number, key: string, { cycle = 'month', method = 'cash', ref = '' } = {}) =>
    [`select admin_record_outside_payment($1, $2, $3, $4, $5, 'استلمتها بإيدي', $6) as r`, [dShop, cycle, method, egp, ref, key]] as [string, unknown[]];
  const KEY = (n: number) => `00000000-0000-4000-8000-00000000a3${String(n).padStart(2, '0')}`;

  tx('an outside payment renews the plan once: one invoice, one ledger entry, audited, with a receipt e-mail', async () => {
    await running(10);
    await order();   // opened and never paid: it must not ask for the same money again
    await as(D_ADMIN);
    const price = (await outsideQuote()).month;
    const first = (await one<{ r: { id: string; number: number } }>(...outside(price, KEY(1))))!.r;
    const again = (await one<{ r: { id: string; number: number } }>(...outside(price, KEY(1))))!.r;
    expect(again).toEqual(first);
    const s = await sub();
    expect(s.state).toBe('active');
    expect(s.days).toBeGreaterThanOrEqual(38);
    expect(s.days).toBeLessThanOrEqual(41);
    expect(await one(`select count(*) filter (where status = 'paid')::int as paid, count(*) filter (where status = 'pending')::int as open from invoices where shop_id = $1`, [dShop]))
      .toEqual({ paid: 1, open: 0 });
    expect(await one(`select count(*)::int as n, sum(l.amount)::int as total, max(l.amount)::int as cash from platform_journal j join platform_journal_lines l on l.journal_id = j.id
      where j.source_type = 'invoice' and j.source_id = $1`, [first.id])).toEqual({ n: 2, total: 0, cash: price * 100 });
    expect(await one(`select count(*)::int as n from subscription_payment_emails where invoice_id = $1 and event = 'receipt'`, [first.id])).toEqual({ n: 1 });
    expect(await one(`select count(*)::int as n from platform_audit_log where target_table = 'invoices' and target_id = $1 and actor = $2`, [first.id, D_ADMIN]))
      .not.toEqual({ n: 0 });
    const listed = (await one<{ r: { items: { id: string; method: string }[] } }>('select admin_payments_search() as r'))!.r.items.find((i) => i.id === first.id);
    expect(listed).toMatchObject({ method: 'cash' });
    expect(await refused(...outside(price, KEY(1), { method: 'bank', ref: 'B-1' }))).toMatch(/ببيانات تانية/);
  });

  tx('an outside payment needs the full price, a new transfer number and no payment already waiting', async () => {
    await running(-20);
    await as(D_ADMIN);
    const price = (await outsideQuote()).month;
    expect(await refused(...outside(price - 1, KEY(2)))).toMatch(/مفيش دفع جزئي/);
    expect(await refused(...outside(price, KEY(2), { method: 'bank' }))).toMatch(/رقم العملية/);
    expect(await refused(...outside(price, KEY(2), { method: 'card' }))).toMatch(/وصلت إزاي/);
    await db.query(...outside(price, KEY(2), { method: 'bank', ref: 'BNK-77' }));
    expect((await sub()).state).toBe('active');
    const next = (await outsideQuote()).month;
    expect(await refused(...outside(next, KEY(3), { method: 'instapay', ref: 'bnk-77' }))).toMatch(/دفعة تانية/);
    const o = await order();
    await db.query(`select submit_subscription_transfer($1, '01011113333', 'DEAL-WAIT', 'image/png', 'iVBORw0KGgoAAA36')`, [o.id]);
    await as(D_ADMIN);
    expect(await refused(...outside(next, KEY(3)))).toMatch(/بتتراجع/);
  });

  tx('only a payments admin records an outside payment', async () => {
    await as(D_OWNER);
    expect(await refused('select admin_outside_payment_quote($1)', [dShop])).toMatch(/مش مسموح/);
    expect(await refused(...outside(100, KEY(4)))).toMatch(/مش مسموح/);
    expect(await one(`select has_function_privilege('anon','admin_outside_payment_quote(uuid)','execute') as a,
      has_function_privilege('anon','admin_record_outside_payment(uuid,text,text,int,text,text,uuid)','execute') as b`)).toEqual({ a: false, b: false });
  });
});

describe('marketing orders (20261215212633_marketing_orders.sql, commercial V2 phase 6)', () => {
  const M_OWNER = '00000000-0000-0000-0000-0000000005e1';
  const M_OTHER = '00000000-0000-0000-0000-0000000005e2';
  const M_MKT = '00000000-0000-0000-0000-0000000005e3';
  let mShop = '';
  const tx = (name: string, run: () => Promise<void>) => it(name, async () => {
    await db.query('begin');
    try { await run(); } finally { await db.query('rollback'); }
  });
  const refused = async (sql: string, args: unknown[] = []) => {
    await db.query('savepoint refused');
    const message = await fails(sql, args);
    await db.query('rollback to savepoint refused');
    return message;
  };
  type O = { id: string; ref: string; price_egp: number; status: string; payment_status: string; duration_days: number };
  const create = async (key: string, offer = 'bundle:PRO') => (await one<{ o: O }>(
    `select marketing_order_create($1, $2::uuid, $3, 'ملاحظة') as o`, [mShop, key, offer]))!.o;
  const K1 = 'aaaaaaaa-0000-0000-0000-0000000005e1';

  beforeAll(async () => {
    for (const id of [M_OWNER, M_OTHER, M_MKT]) await db.query('insert into auth.users (id) values ($1)', [id]);
    await as(M_OWNER);
    mShop = (await one<{ id: string }>(
      `select register_owner('مالك التسويق', '01066000091', 'صالون التسويق', 'الهرم', 30.0, 31.2, '', array['مالك'], '{"hair":80}'::jsonb) as id`))!.id;
    await as(M_OTHER); await one(`select ensure_profile('غريب', '01066000092')`);
    await as(M_MKT); await one(`select ensure_profile('فريق التسويق', '01066000093')`);
    await db.query(`update profiles set role = 'admin' where id = $1`, [M_MKT]);
    await db.query(`insert into platform_roles (user_id, role) values ($1, 'marketing')`, [M_MKT]);
  });

  it('seeds the owner-approved final prices and keeps the tables closed to the browser', async () => {
    await as(M_OWNER);
    const offers = (await one<{ l: { key: string; price_egp: number; duration_days: number }[] }>('select marketing_offers_list() as l'))!.l;
    expect(offers.map((o) => [o.key, o.price_egp, o.duration_days])).toEqual([
      ['social:START', 1500, 30], ['social:GROWTH', 3000, 30], ['social:PRO', 5000, 30],
      ['bundle:START', 3000, 30], ['bundle:GROWTH', 6000, 30], ['bundle:PRO', 15000, 30]]);
    expect(await one(`select has_table_privilege('authenticated', 'marketing_orders', 'select') as a,
      has_table_privilege('anon', 'marketing_offers', 'select') as b,
      has_function_privilege('anon', 'marketing_order_create(uuid,uuid,text,text)', 'execute') as c,
      has_function_privilege('authenticated', 'marketing_order_json(marketing_orders)', 'execute') as d,
      has_function_privilege('authenticated', 'marketing_order_create(uuid,uuid,text,text)', 'execute') as e`))
      .toEqual({ a: false, b: false, c: false, d: false, e: true });
  });

  tx('only the owner orders, at the server price, once per request key', async () => {
    await as(M_OTHER);
    expect(await refused(`select marketing_order_create($1, $2::uuid, 'bundle:PRO')`, [mShop, K1])).toMatch(/صاحب المحل/);
    await as(M_OWNER);
    expect(await refused(`select marketing_order_create($1, $2::uuid, 'meta:x')`, [mShop, K1])).toMatch(/مش متاحة/);
    const a = await create(K1);
    expect(a).toMatchObject({ price_egp: 15000, duration_days: 30, status: 'new', payment_status: 'unpaid' });
    expect(a.ref).toMatch(/^MZ-\d+$/);
    expect((await create(K1)).id).toBe(a.id);
    expect(await one('select count(*)::int as n from marketing_orders where shop_id = $1', [mShop])).toEqual({ n: 1 });
    expect((await one<{ l: O[] }>('select my_marketing_orders($1) as l', [mShop]))!.l.map((x) => x.id)).toEqual([a.id]);
    await as(M_OTHER);
    expect(await refused('select my_marketing_orders($1)', [mShop])).toMatch(/صاحب المحل/);
  });

  tx('a price edit applies to new orders only, and a hidden package cannot be ordered', async () => {
    await as(M_OWNER);
    const old = await create(K1, 'social:START');
    expect(await refused(`select admin_set_marketing_offer('social:START', 1800, true)`)).toMatch(/مش مسموح/);
    await as(M_MKT);
    expect(await refused(`select admin_set_marketing_offer('social:START', 1800, true)`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    await db.query(`select admin_set_marketing_offer('social:START', 1800, true)`);
    await as(M_OWNER);
    expect((await create('aaaaaaaa-0000-0000-0000-0000000005e2', 'social:START')).price_egp).toBe(1800);
    expect((await one<{ p: number }>('select price_egp as p from marketing_orders where id = $1', [old.id]))!.p).toBe(1500);
    await as(ADMIN);
    await db.query(`select admin_set_marketing_offer('social:START', 1800, false)`);
    await as(M_OWNER);
    expect(await refused(`select marketing_order_create($1, 'aaaaaaaa-0000-0000-0000-0000000005e3'::uuid, 'social:START')`, [mShop])).toMatch(/مش متاحة/);
  });

  tx('the team records payment before work starts, the owner hears about it, and the owner cancels only an unpaid new order', async () => {
    await as(M_OWNER);
    const o = await create(K1);
    await as(M_OTHER);
    expect(await refused(`select admin_marketing_orders()`)).toMatch(/مش مسموح/);
    await as(M_MKT);
    expect((await one<{ l: { id: string; shop_name: string }[] }>(`select admin_marketing_orders('new') as l`))!.l.find((x) => x.id === o.id))
      .toMatchObject({ shop_name: 'صالون التسويق' });
    expect(await refused(`select admin_marketing_order_update($1, 'in_progress', 'unpaid')`, [o.id])).toMatch(/الدفع الأول/);
    await db.query(`select admin_marketing_order_update($1, 'in_progress', 'paid', 'تم التحويل', current_date, current_date + 30)`, [o.id]);
    expect(await one(`select count(*)::int as n from notifications where user_id = $1 and title like 'تحديث طلب التسويق%'`, [M_OWNER])).toEqual({ n: 1 });
    await as(M_OWNER);
    expect(await refused('select marketing_order_cancel($1)', [o.id])).toMatch(/مينفعش يتلغي/);
    const b = await create('aaaaaaaa-0000-0000-0000-0000000005e4', 'social:PRO');
    expect((await one<{ o: O }>('select marketing_order_cancel($1) as o', [b.id]))!.o.status).toBe('cancelled');
    await as(M_MKT);
    expect(await refused(`select admin_marketing_order_update($1, 'new', 'unpaid')`, [b.id])).toMatch(/اتقفل/);
    expect(await one(`select count(*)::int as n from platform_audit_log where target_table = 'marketing_orders' and target_id = $1`, [o.id])).toEqual({ n: 2 });
  });

  tx('paid marketing orders require documented external refund and cannot be reopened', async () => {
    await as(M_OWNER);
    const {id} = await create('aaaaaaaa-0000-0000-0000-0000000005e9');
    await as(M_MKT);
    const change = 'select admin_marketing_order_update($1,$2,$3,$4)';
    await db.query(change,[id,'in_progress','paid',null]);
    expect(await refused(change,[id,'cancelled','paid',null])).toMatch(/رد المبلغ/);
    expect(await refused(change,[id,'new','unpaid',null])).toMatch(/تمسح/);
    expect(await refused(change,[id,'cancelled','refunded',' '])).toMatch(/تفاصيل/);
    await db.query(change,[id,'cancelled','refunded','تم الرد خارج التطبيق']);
    expect(await refused(change,[id,'cancelled','paid',null])).toMatch(/اتقفل/);
    expect(await one('select status,payment_status from marketing_orders where id=$1',[id])).toEqual({status:'cancelled',payment_status:'refunded'});
  });

  tx('a shop keeps at most five open orders', async () => {
    await as(M_OWNER);
    for (let i = 0; i < 5; i++) await create(`aaaaaaaa-0000-0000-0001-00000000000${i}`, 'social:GROWTH');
    expect(await refused(`select marketing_order_create($1, 'aaaaaaaa-0000-0000-0001-000000000009'::uuid, 'social:GROWTH')`, [mShop])).toMatch(/كتير/);
  });
});

describe('Subscription V2 booking add-on orders and settlement (#501, 20261215213815_subscription_v2_addon_orders.sql)', () => {
  const STRANGER = '00000000-0000-0000-0000-0000000006a1';
  const tryIt = async (sql: string, params: unknown[] = []) => {
    await db.query('savepoint addon_try');
    const msg = await fails(sql, params);
    await db.query(msg ? 'rollback to savepoint addon_try' : 'release savepoint addon_try');
    return msg;
  };
  const paidPro = async () => {
    await db.query(`update subscriptions set plan='pro',status='active',period_end=now()+interval '40 days',trial_ends_at=null,
      next_plan_invoice=null where shop_id=$1`, [shop]);
    await db.query(`insert into shop_plan_overrides(shop_id,monthly_tickets,reason,set_by)
      values($1,30,'test',$2) on conflict(shop_id) do update set monthly_tickets=30`, [shop, ADMIN]);
    await db.query(`insert into app_settings(key,value) values('pay_targets','{"instapay":"addon@instapay"}')
      on conflict(key) do update set value=app_settings.value||'{"instapay":"addon@instapay"}'`);
  };
  // Simulate a future approved release in these rolled-back tests only.
  const gateOn = async () => {
    await db.query(`alter table subscription_v2.release_gate drop constraint release_gate_v2_enabled_check`);
    await db.query(`update subscription_v2.release_gate set v2_enabled=true`);
    await db.query('insert into subscription_v2.shop_enrollments(shop_id) select id from shops where main_shop_id is null on conflict do nothing');
  };
  const order = async (quantity: number) => (await one<{ o: { id: string; egp: number; kind: string; status: string } }>(
    `select quota_addon_order($1,$2,'instapay') as o`, [shop, quantity]))!.o;
  const grants = async (inv: string) => (await one<{ n: number; q: number | null }>(
    `select count(*)::int as n, max(quantity) as q from subscription_v2.quota_credit_grants where purchase_id=$1`, [inv]))!;

  it('is private, owner-only, refused while the gate is off and during the free trial', async () => {
    for (const role of ['anon', 'authenticated', 'service_role']) {
      expect(await one(`select has_table_privilege($1,'subscription_v2.quota_addon_orders','SELECT,INSERT,UPDATE,DELETE') as t`, [role]))
        .toEqual({ t: false });
    }
    expect(await one(`select has_function_privilege('anon','quota_addon_order(uuid,integer,text)','EXECUTE') as anon,
      has_function_privilege('authenticated','quota_addon_order(uuid,integer,text)','EXECUTE') as auth`)).toEqual({ anon: false, auth: true });
    await db.query('begin');
    try {
      await paidPro();
      await as(OWNER);
      expect(await tryIt(`select quota_addon_order($1,10,'instapay')`, [shop])).toMatch(/لسه مش متاحة/);
      await gateOn();
      await as(STRANGER);
      expect(await tryIt(`select quota_addon_order($1,10,'instapay')`, [shop])).not.toBeNull();
      await as(OWNER);
      expect(await tryIt(`select quota_addon_order($1,11,'instapay')`, [shop])).toMatch(/مش متاحة/);
      expect(await tryIt(`select quota_addon_order($1,10,'cash')`, [shop])).toMatch(/فودافون كاش أو إنستاباي/);
      await db.query(`update subscriptions set status='trial',trial_ends_at=now()+interval '10 days' where shop_id=$1`, [shop]);
      expect(await tryIt(`select quota_addon_order($1,10,'instapay')`, [shop])).toMatch(/بعد ما تدفع/);
    } finally { await db.query('rollback'); await as(null); }
  });

  it('settles once into this cycle only: no plan change, no temporary days, no invoice version', async () => {
    await db.query('begin');
    try {
      await paidPro();
      await gateOn();
      await as(OWNER);
      const first = await order(25);
      expect(first).toMatchObject({ egp: 200, kind: 'quota_addon', status: 'pending' });
      const o = await order(10);
      expect(o).toMatchObject({ egp: 100, kind: 'quota_addon' });
      expect(await one(`select status from invoices where id=$1`, [first.id])).toEqual({ status: 'void' });
      expect(await one(`select count(*)::int as n from subscription_v2.invoice_versions where invoice_id=$1`, [o.id])).toEqual({ n: 0 });
      expect(await one(`select quantity, egp, cycle_start=subscription_v2.quota_cycle_start($1,now()) as this_cycle
        from subscription_v2.quota_addon_orders where invoice_id=$2`, [shop, o.id])).toEqual({ quantity: 10, egp: 100, this_cycle: true });
      expect(await tryIt(`update subscription_v2.quota_addon_orders set egp=1 where invoice_id=$1`, [o.id])).toContain('immutable');
      const before = await one(`select plan, cycle, status, period_end, temp_used_at, temp_until from subscriptions where shop_id=$1`, [shop]);
      await db.query(`select submit_subscription_transfer($1,'01099998891','','image/png','iVBORw0KGgoAAAD1')`, [o.id]);
      await as(ADMIN);
      const report = () => one<{ profit: number; extra: number; manual: number }>(`
        select (b->>'profit_egp')::float8 profit, (b->>'other_revenue_egp')::float8 manual,
          coalesce((select (v->>'egp')::int from jsonb_array_elements(b->'by_plan') v where v->>'plan'='حجوزات إضافية'),0) extra
        from (select admin_books(current_date-1,current_date+1) b) t`);
      const previous = (await report())!;
      await db.query(`select admin_confirm_payment($1,true)`, [o.id]);
      expect(await one(`select status, kind from invoices where id=$1`, [o.id])).toEqual({ status: 'paid', kind: 'quota_addon' });
      expect(await grants(o.id)).toEqual({ n: 1, q: 10 });
      expect(await one(`select subscription_v2.quota_capacity($1,now())::int as now_cap,
        subscription_v2.quota_capacity($1,now()+interval '1 month')::int as next_cap`, [shop])).toEqual({ now_cap: 40, next_cap: 30 });
      expect(await one(`select plan, cycle, status, period_end, temp_used_at, temp_until from subscriptions where shop_id=$1`, [shop])).toEqual(before);
      expect(await one(`select count(*)::int as n from subscription_v2.paid_periods where invoice_id=$1`, [o.id])).toEqual({ n: 0 });
      await db.query(`select settle_invoice($1,true,'again')`, [o.id]);
      expect(await grants(o.id)).toEqual({ n: 1, q: 10 });
      expect(await report()).toEqual({ profit: previous.profit + o.egp, extra: previous.extra + o.egp, manual: previous.manual });
      expect(await one(`select count(*)::int lines, sum(l.amount)::int balance,
        sum(l.amount) filter (where account='revenue:quota_addon')::int addon
        from platform_journal j join platform_journal_lines l on l.journal_id=j.id
        where j.source_type='invoice' and j.source_id=$1`, [o.id])).toEqual({ lines: 2, balance: 0, addon: -o.egp * 100 });
    } finally { await db.query('rollback'); await as(null); }
  });

  it('refuses to confirm after the ordered cycle ended, and grants nothing', async () => {
    await db.query('begin');
    try {
      await paidPro();
      await gateOn();
      await as(OWNER);
      const o = await order(50);
      await db.query(`select submit_subscription_transfer($1,'01099998892','','image/png','iVBORw0KGgoAAAD2')`, [o.id]);
      // Test only: move the snapshot one cycle back, as if the team confirmed a month late.
      await db.query(`alter table subscription_v2.quota_addon_orders disable trigger quota_addon_orders_immutable`);
      await db.query(`update subscription_v2.quota_addon_orders set cycle_start=(cycle_start-interval '1 month')::date,
        cycle_end_exclusive=cycle_start where invoice_id=$1`, [o.id]);
      await as(ADMIN);
      expect(await tryIt(`select admin_confirm_payment($1,true)`, [o.id])).toMatch(/خلصت/);
      expect(await one(`select status from invoices where id=$1`, [o.id])).toEqual({ status: 'pending' });
      expect(await grants(o.id)).toEqual({ n: 0, q: null });
      const waiting = (await one<{ r: { id: string; kind: string; plan: string; addon: { late: boolean } }[] }>(`select admin_pending_payments() as r`))!.r.find((x) => x.id === o.id);
      expect(waiting).toMatchObject({ kind: 'quota_addon', plan: 'حجوزات إضافية: 50', addon: { late: true } });
    } finally { await db.query('rollback'); await as(null); }
  });

  type Status = { available: boolean; used: number; capacity: number; extra: number; options: { quantity: number; egp: number }[];
    pending: { id: string; quantity: number } | null };
  const status = async () => (await one<{ s: Status }>(`select quota_addon_status($1) as s`, [shop]))!.s;

  it('shows the owner the balance and options, and keeps an add-on order apart from the plan order', async () => {
    expect(await one(`select has_function_privilege('anon','quota_addon_status(uuid)','EXECUTE') as a, has_function_privilege('anon','quota_addon_cancel(uuid)','EXECUTE') as b,
      has_function_privilege('authenticated','quota_addon_status(uuid)','EXECUTE') as c, has_function_privilege('authenticated','quota_addon_cancel(uuid)','EXECUTE') as d,
      has_table_privilege('authenticated','subscription_v2.quota_credit_reversals','SELECT,INSERT,UPDATE,DELETE') as e`))
      .toEqual({ a: false, b: false, c: true, d: true, e: false });
    await db.query('begin');
    try {
      await paidPro();
      await as(OWNER);
      expect(await status()).toEqual({ available: false, pending: null });   // a shop from before V2 never sees it
      await gateOn();
      await as(STRANGER);
      expect(await tryIt(`select quota_addon_status($1)`, [shop])).not.toBeNull();
      expect(await tryIt(`select quota_addon_cancel($1)`, [shop])).not.toBeNull();
      await as(OWNER);
      expect(await status()).toMatchObject({ available: true, used: 0, capacity: 30, extra: 0, pending: null,
        options: [{ quantity: 10, egp: 100 }, { quantity: 25, egp: 200 }, { quantity: 50, egp: 350 }, { quantity: 100, egp: 600 }, { quantity: 250, egp: 1000 }, { quantity: 500, egp: 1500 }] });
      expect(await one(`select has_function_privilege('anon','checkout_quote(uuid,text,text,text)','EXECUTE') as allowed`)).toEqual({ allowed: false });
      await as(STRANGER);
      expect(await tryIt(`select checkout_quote($1,'pro','month','')`, [shop])).not.toBeNull();
      await as(OWNER);
      const o = await order(25);
      expect(await tryIt(`select plan_order($1,'pro','month','instapay')`, [shop])).toMatch(/حجوزات إضافية مفتوح/);
      expect((await status()).pending).toMatchObject({ id: o.id, quantity: 25 });
      expect(await one(`select plan_status($1)->'pending' as p`, [shop])).toEqual({ p: null });
      expect(await tryIt(`select plan_order_cancel($1)`, [shop])).toMatch(/مفيش طلب/);   // the plan's cancel leaves the add-on alone
      await db.query(`select quota_addon_cancel($1)`, [shop]);
      expect(await one(`select status from invoices where id=$1`, [o.id])).toEqual({ status: 'void' });
      const sent = await order(10);
      await db.query(`select submit_subscription_transfer($1,'01099998893','','image/png','iVBORw0KGgoAAAD3')`, [sent.id]);
      expect(await tryIt(`select quota_addon_cancel($1)`, [shop])).toMatch(/بتتراجع/);
      await db.query(`update subscriptions set status='trial',trial_ends_at=now()+interval '10 days' where shop_id=$1`, [shop]);
      expect(await status()).toMatchObject({ available: false, pending: { id: sent.id } });   // a sent payment stays visible
    } finally { await db.query('rollback'); await as(null); }
  });

  it('takes the extra bookings back on a full refund and never stops the plan', async () => {
    await db.query('begin');
    try {
      await paidPro();
      await gateOn();
      await as(OWNER);
      const o = await order(10);
      await db.query(`select submit_subscription_transfer($1,'01099998894','','image/png','iVBORw0KGgoAAAD4')`, [o.id]);
      await as(ADMIN);
      await db.query(`select admin_confirm_payment($1,true)`, [o.id]);
      await as(OWNER);
      expect(await status()).toMatchObject({ capacity: 40, extra: 10, pending: null });
      expect(await one(`select plan_invoice($1)->>'plan_name' as name`, [o.id])).toEqual({ name: 'حجوزات إضافية: 10' });
      const plan = () => one(`select plan, status, period_end from subscriptions where shop_id=$1`, [shop]);
      const before = await plan();
      const refund = (egp: number) => [`select admin_refund_payment($1,$2,'instapay','','طلب صاحب المحل',true)`, [o.id, egp]] as [string, unknown[]];
      await as(ADMIN);
      expect(await tryIt(...refund(40))).toMatch(/المبلغ كله/);
      expect(await tryIt(...refund(100))).toBeNull();
      expect(await plan()).toEqual(before);
      await as(OWNER);
      expect(await status()).toMatchObject({ available: true, capacity: 30, extra: 0 });
      expect(await grants(o.id)).toEqual({ n: 1, q: 10 });   // the record of the purchase stays
    } finally { await db.query('rollback'); await as(null); }
  });
});

describe('admin V2 prices and the bundle advertising share (20261216193907_commercial_admin_v2_prices.sql, commercial phases 8 and 9)', () => {
  const P_USER = '00000000-0000-0000-0000-0000000008c1';
  const refused = async (sql: string, args: unknown[] = []) => {
    await db.query('savepoint p89');
    const message = await fails(sql, args);
    await db.query('rollback to savepoint p89');
    return message;
  };
  beforeAll(async () => {
    await db.query('insert into auth.users (id) values ($1)', [P_USER]);
    await as(P_USER); await one(`select ensure_profile('مستخدم الأسعار', '01066000881')`);
    await as(null);
  });

  it('serves the bundle advertising share from the server and lets only a plan editor change it', async () => {
    await db.query('begin');
    try {
      await as(P_USER);
      const list = (await one<{ l: { key: string; ad_value_egp: number | null }[] }>('select marketing_offers_list() as l'))!.l;
      expect(list.map((o) => [o.key, o.ad_value_egp])).toEqual([['social:START', null], ['social:GROWTH', null], ['social:PRO', null],
        ['bundle:START', 1500], ['bundle:GROWTH', 3000], ['bundle:PRO', 10000]]);
      expect(await refused(`select admin_set_marketing_offer('bundle:START', 3000, true, 2000)`)).toMatch(/مش مسموح/);
      await as(ADMIN);
      expect(await one(`select (admin_set_marketing_offer('bundle:START', 3000, true, 2000)->>'ad_value_egp')::int as a`)).toEqual({ a: 2000 });
      expect(await one(`select (admin_set_marketing_offer('bundle:START', 3500, true)->>'ad_value_egp')::int as a`)).toEqual({ a: 2000 });
      expect(await refused(`select admin_set_marketing_offer('bundle:START', 3000, true, 4000)`)).toMatch(/أقل من سعر الباقة/);
      expect(await refused(`select admin_set_marketing_offer('bundle:START', 1000, true)`)).toMatch(/أقل من سعر الباقة/);
      expect(await refused(`select admin_set_marketing_offer('social:START', 1500, true, 500)`)).toMatch(/مافيهاش إعلانات/);
      expect(await one(`select (admin_set_marketing_offer('social:START', 1600, true)->>'ad_value_egp') as a`)).toEqual({ a: null });
      expect(await one(`select count(*)::int as n from platform_audit_log where target_table = 'marketing_offers' and target_id = 'bundle:START'`))
        .toMatchObject({ n: expect.any(Number) });
      expect(await one(`select has_function_privilege('anon', 'admin_set_marketing_offer(text,int,boolean,int)', 'execute') as a,
        has_function_privilege('authenticated', 'admin_set_marketing_offer(text,int,boolean,int)', 'execute') as b`)).toEqual({ a: false, b: true });
    } finally { await db.query('rollback'); await as(null); }
  });

  it('a V2 price edit makes a new version for new quotes, keeps old versions and legacy prices, and is audited', async () => {
    const launch = fs.readFileSync(path.join(DIR, LAUNCH), 'utf8');
    await db.query('begin');
    try {
      await db.exec(launch);
      await as((await one<{ id: string }>('select owner_id as id from shops where id=$1', [shop]))!.id);
      const fresh = (await one<{ id: string }>(`insert into shops(owner_id,name,slug,lat,lng,invite_code)
        select owner_id,'v2-admin-price','v2-admin-price',lat,lng,'v2-admin-price' from shops where id=$1 returning id`, [shop]))!.id;
      const legacyPro = (await one<{ q: unknown }>(`select plan_quote('pro','month') as q`))!.q;
      await as(P_USER);
      expect(await refused('select admin_v2_offers()')).toMatch(/مش مسموح/);
      expect(await refused(`select admin_v2_set_offer_price('plus', 1200)`)).toMatch(/مش مسموح/);
      expect(await refused(`select admin_v2_set_addon_price(10, 150)`)).toMatch(/مش مسموح/);
      await as(ADMIN);
      type V = { enroll_new_shops: boolean; enrolled_shops: number; offers: { key: string; revision: number; egp_month: number; shops: number }[];
        addons: { quantity: number; egp: number }[] };
      const v = (await one<{ v: V }>('select admin_v2_offers() as v'))!.v;
      expect(v.enroll_new_shops).toBe(true);
      expect(v.enrolled_shops).toBeGreaterThanOrEqual(1);
      expect(Object.fromEntries(v.offers.map((o) => [o.key, o.egp_month])))
        .toEqual({ startup: 300, start: 500, plus: 1000, pro: 2000, chain: 5000, system: 150 });
      expect(v.addons.map((a) => [a.quantity, a.egp])).toEqual([[10, 100], [25, 200], [50, 350], [100, 600], [250, 1000], [500, 1500]]);
      expect(await refused(`select admin_v2_set_offer_price('plus', 1234)`)).toMatch(/مضاعفات/);
      expect(await refused(`select admin_v2_set_offer_price('nope', 1200)`)).toMatch(/مش موجودة/);
      expect(await one(`select (admin_v2_set_offer_price('plus', 1200)->>'revision')::int as r`)).toEqual({ r: 3 });
      expect(await one(`select (admin_v2_set_offer_price('plus', 1200)->>'revision')::int as r`)).toEqual({ r: 3 });
      expect(await one(`select (plan_quote_for($1,'plus','month')->>'egp_full')::int as m, (plan_quote_for($1,'plus','year')->>'egp')::int as y`, [fresh]))
        .toEqual({ m: 1200, y: 12000 });
      expect(await one(`select (snapshot->>'usd')::int as u from subscription_v2.plan_versions where plan_key='plus' and revision=2`)).toEqual({ u: 20 });
      expect((await one<{ q: unknown }>(`select plan_quote('pro','month') as q`))!.q).toEqual(legacyPro);
      expect(await one(`select count(*)::int as n from platform_audit_log where target_table='offer_versions' and target_id='plus' and actor=$1`, [ADMIN]))
        .toEqual({ n: 1 });
      expect(await refused(`select admin_v2_set_addon_price(10, 175)`)).toMatch(/مضاعفات 50/);
      expect(await refused(`select admin_v2_set_addon_price(11, 150)`)).toMatch(/مش موجودة/);
      await one(`select admin_v2_set_addon_price(10, 150)`);
      expect(await one('select egp from subscription_v2.quota_addon_options where quantity = 10')).toEqual({ egp: 150 });
      expect(await one(`select count(*)::int as n from platform_audit_log where target_table='quota_addon_options' and target_id='10'`)).toEqual({ n: 1 });
      expect(await one(`select has_function_privilege('anon', 'admin_v2_offers()', 'execute') as a,
        has_function_privilege('anon', 'admin_v2_set_offer_price(text,int)', 'execute') as b,
        has_function_privilege('authenticated', 'admin_v2_set_offer_price(text,int)', 'execute') as c`)).toEqual({ a: false, b: false, c: true });
    } finally { await db.query('rollback'); await as(null); }
  });
});

describe('Reviewed promotions Q-06/Q-07', () => {
  const reject = async (sql: string, params: unknown[]) => {
    await db.query('savepoint denied');
    const msg = await fails(sql, params);
    await db.query('rollback to savepoint denied');
    expect(msg).not.toBeNull();
  };
  const newShop = async (i: number) => {
    await as(OWNER);
    const id = (await one<{id:string}>(`insert into shops(owner_id,name,slug,lat,lng,invite_code,is_verified,governorate)
      values($1,$2,$2,29.97,32.54,$2,true,'suez') returning id`, [OWNER, 'promo-'+i]))!.id;
    await db.query(`insert into subscriptions(shop_id,plan,status,period_end) values($1,'pro','active',now()+interval '60 days')
      on conflict(shop_id) do update set plan='pro',status='active',period_end=excluded.period_end`,[id]);
    await db.query('insert into subscription_v2.shop_enrollments(shop_id) values($1)',[id]);
    return id;
  };
  const request = "select promotion_request($1,$2,'review in person','creative') id";
  const review = "select promotion_review($1,$2)";
  const transfer = "select promotion_transfer($1,'vodafone_cash','01099998888','01099998889','image/png',$2)";
  it('requires review and proof, enforces five per scope, rotates and expires without changing the permanent badge', async () => {
    await db.query('begin');
    try {
      await as(OWNER);
      await reject(request,[shop,'VERIFIED']);
      await db.query(`insert into app_settings(key,value) values('pay_targets','{"vodafone":"01099998888"}') on conflict(key) do update set value=excluded.value`);
      for (let i=0;i<6;i++) {
        const sid = await newShop(i);
        const id=(await one<{id:string}>(request,[sid,'VERIFIED PRO']))!.id;
        await reject(request,[sid,'VERIFIED PRO+']);
        await reject(review,[id,'identity']);
        await reject(transfer,[id,'iVBORw0KGgoAAAD3']);
        await as(ADMIN);
        await reject(review,[id,'content']);
        await db.query(review,[id,'identity']);
        if (i===5) { await reject(review,[id,'content']); continue; }
        await db.query(review,[id,'content']);
        await reject(review,[id,'confirm']);
        if(i>1) continue;
        await as(OWNER);
        await reject(transfer,[id,'']);
        if (i) await reject(transfer,[id,'iVBORw0KGgoAAAD3']);
        await db.query(transfer,[id,i ? 'iVBORw0KGgoAAAD4':'iVBORw0KGgoAAAD3']);
        await reject('select promotion_receipt($1)',[id]);
        await as(ADMIN);
        await db.query(review,[id,'confirm']);
        await reject(review,[id,'confirm']);
        expect(await one(`select price,ad_end-starts_at=interval '14 days' ad,badge_end-starts_at=interval '30 days' badge from subscription_v2.promotions where id=$1`,[id]))
          .toEqual({price:1000,ad:true,badge:true});
        expect(await one('select badge from nearby_shops_card($1)',[sid])).toEqual({badge:true});
      }
      const slot = "select promotion_slot(lat,lng)->>'slug' slug from eg_cities where governorate='suez' limit 1";
      const a=await one(slot),b=await one(slot);
      expect(a?.slug).toBeTruthy(); expect(a).not.toEqual(b); expect(await one(slot)).toEqual(a);
      expect(await one('select promotion_slot() ad')).toEqual({ad:null});
      await db.query("update subscription_v2.promotions set ad_end=now(),badge_end=now() where status='live'");
      expect(await one(slot)).toEqual({slug:null});
      expect(await one("select subscription_v2.promo_badge(id) badge from shops where slug='promo-0'")).toEqual({badge:false});
    } finally { await db.query('rollback'); await as(null); }
  });
  it('keeps both scopes independent, confirms payment separately and includes a paid social PRO badge once', async () => {
    await db.query('begin');
    try {
      await db.query(`insert into app_settings(key,value) values('pay_targets','{"vodafone":"01099998888"}') on conflict(key) do update set value=excluded.value`);
      const sid=await newShop(10);
      const panel=async()=>one<{p:{offers:{price:number}[];can_request:boolean;orders:{status:string}[]}}>('select promotion_panel($1) p',[sid]);
      expect((await panel())!.p.offers.map(x=>x.price)).toEqual([200,1000,5000]);
      expect((await panel())!.p.can_request).toBe(true);
      const id=(await one<{id:string}>(request,[sid,'VERIFIED PRO+']))!.id;
      expect((await panel())!.p.can_request).toBe(false);
      await reject('select promotion_panel()',[]);
      await as(ADMIN);
      await db.query(review,[id,'identity']);
      await db.query(review,[id,'content']);
      await as(OWNER);
      await db.query(transfer,[id,'iVBORw0KGgoAAAD5']);
      await as(ADMIN);
      expect(await one("select promotion_receipt($1)->>'payer' payer",[id])).toEqual({payer:'01099998889'});
      await db.query("select promotion_review($1,'resubmit','clearer image')",[id]);
      await reject(review,[id,'confirm']);
      await as(OWNER);
      await db.query(transfer,[id,'iVBORw0KGgoAAAD6']);
      await as(ADMIN);
      await db.query(review,[id,'confirm']);
      expect(await one("select promotion_slot()->>'slug' slug")).toEqual({slug:'promo-10'});
      await reject(review,[id,'reject']);
      await as(OWNER);
      await reject(review,[id,'cancel']);
      const social=await newShop(11);
      const m=(await one<{id:string}>(`insert into marketing_orders(shop_id,created_by,request_key,offer_key,kind,tier,price_egp,duration_days,payment_status)
        select $1,$2,gen_random_uuid(),key,kind,tier,price_egp,duration_days,'paid' from marketing_offers where key='social:PRO' returning id`,[social,OWNER]))!;
      const badge=(await one<{id:string}>(`select promotion_request($1,'VERIFIED','owner',null,$2) id`,[social,m.id]))!;
      await as(ADMIN);
      await db.query(review,[badge.id,'identity']);
      expect(await one(`select price,ad_end,subscription_v2.promo_badge(shop_id) badge from subscription_v2.promotions where id=$1`,[badge.id]))
        .toEqual({price:0,ad_end:null,badge:true});
      await as(OWNER);
      const standalone=await newShop(12);
      const basic=(await one<{id:string}>(request,[standalone,'VERIFIED']))!;
      await as(ADMIN);
      await db.query(review,[basic.id,'identity']);
      await as(OWNER);
      await db.query(transfer,[basic.id,'iVBORw0KGgoAAAD7']);
      await as(ADMIN);
      await db.query(review,[basic.id,'confirm']);
      expect(await one('select subscription_v2.promo_badge($1) badge',[standalone])).toEqual({badge:true});
    } finally { await db.query('rollback'); await as(null); }
  });
});

describe('admin V2 plan limits (20261217191942_admin_v2_offer_limits.sql, commercial phase 8)', () => {
  const L_USER = '00000000-0000-0000-0000-0000000008c2';
  const refused = async (sql: string, args: unknown[] = []) => {
    await db.query('savepoint p8l');
    const message = await fails(sql, args);
    await db.query('rollback to savepoint p8l');
    return message;
  };
  beforeAll(async () => {
    await db.query('insert into auth.users (id) values ($1)', [L_USER]);
    await as(L_USER); await one(`select ensure_profile('مستخدم الحدود', '01066000882')`);
    await as(null);
  });

  it('a limit edit makes a new version that a trial shop follows, and refuses bad values and non-editors', async () => {
    const launch = fs.readFileSync(path.join(DIR, LAUNCH), 'utf8');
    await db.query('begin');
    try {
      await db.exec(launch);
      await as((await one<{ id: string }>('select owner_id as id from shops where id=$1', [shop]))!.id);
      const fresh = (await one<{ id: string }>(`insert into shops(owner_id,name,slug,lat,lng,invite_code)
        select owner_id,'v2-admin-limits','v2-admin-limits',lat,lng,'v2-admin-limits' from shops where id=$1 returning id`, [shop]))!.id;
      const legacy = await one(`select monthly_tickets, max_staff, max_chairs from plans where key = 'pro'`);
      await as(L_USER);
      expect(await refused(`select admin_v2_set_offer_limits('plus', 400, 12, 15)`)).toMatch(/مش مسموح/);
      await as(ADMIN);
      expect(await refused(`select admin_v2_set_offer_limits('plus', 0, 12, 15)`)).toMatch(/عدد العملاء/);
      expect(await refused(`select admin_v2_set_offer_limits('plus', 400, -1, 15)`)).toMatch(/عدد العمال/);
      expect(await refused(`select admin_v2_set_offer_limits('plus', 400, 12, 0)`)).toMatch(/عدد الكراسي/);
      expect(await refused(`select admin_v2_set_offer_limits('nope', 400, 12, 15)`)).toMatch(/مش موجودة/);
      expect(await one(`select (admin_v2_set_offer_limits('plus', 300, 10, 15)->>'revision')::int as r`)).toEqual({ r: 2 });
      const r = (await one<{ r: { revision: number; monthly_tickets: number; max_staff: number; max_chairs: number | null; egp_month: number } }>(
        `select admin_v2_set_offer_limits('plus', 400, 12, null) as r`))!.r;
      expect(r).toMatchObject({ revision: 3, monthly_tickets: 400, max_staff: 12, max_chairs: null, egp_month: 1000 });
      expect(await one(`select (plan_for_shop($1,'plus')).monthly_tickets as t, (plan_for_shop($1,'plus')).max_staff as s,
        (plan_for_shop($1,'plus')).max_chairs as c`, [fresh])).toEqual({ t: 400, s: 12, c: null });
      expect(await one(`select (snapshot->>'monthly_tickets')::int as t from subscription_v2.plan_versions where plan_key='plus' and revision=2`)).toEqual({ t: 300 });
      expect(await one(`select monthly_tickets, max_staff, max_chairs from plans where key = 'pro'`)).toEqual(legacy);
      expect(await one(`select count(*)::int as n from platform_audit_log where target_table='offer_versions' and target_id='plus' and actor=$1`, [ADMIN]))
        .toEqual({ n: 1 });
      expect(await one(`select has_function_privilege('anon', 'admin_v2_set_offer_limits(text,int,int,int)', 'execute') as a,
        has_function_privilege('authenticated', 'admin_v2_set_offer_limits(text,int,int,int)', 'execute') as b`)).toEqual({ a: false, b: true });
    } finally { await db.query('rollback'); await as(null); }
  });
});

describe('admin verification and advertising prices (20261217200046_admin_promotion_prices.sql, commercial phase 8)', () => {
  const V_USER = '00000000-0000-0000-0000-0000000008c3';
  const refused = async (sql: string) => {
    await db.query('savepoint p8v');
    const message = await fails(sql);
    await db.query('rollback to savepoint p8v');
    return message;
  };
  beforeAll(async () => {
    await db.query('insert into auth.users (id) values ($1)', [V_USER]);
    await as(V_USER); await one(`select ensure_profile('مستخدم أسعار التوثيق', '01066000883')`);
    await as(null);
  });

  it('only a plans editor changes a price, in steps of 50, and the change is audited', async () => {
    await db.query('begin');
    try {
      await as(V_USER);
      expect(await refused(`select admin_set_promotion_price('VERIFIED', 250)`)).toMatch(/مش مسموح/);
      await as(ADMIN);
      expect(await refused(`select admin_set_promotion_price('VERIFIED', 275)`)).toMatch(/مضاعفات/);
      expect(await refused(`select admin_set_promotion_price('VERIFIED', 0)`)).toMatch(/مضاعفات/);
      expect(await refused(`select admin_set_promotion_price('NOPE', 250)`)).toMatch(/مش موجود/);
      expect(await one(`select (admin_set_promotion_price('VERIFIED', 250)->>'price')::int as p`)).toEqual({ p: 250 });
      expect(await one(`select price, badge_days, ad_days, scope from subscription_v2.promotion_offers where code = 'VERIFIED'`))
        .toEqual({ price: 250, badge_days: 30, ad_days: 0, scope: 'none' });
      expect(await one(`select count(*)::int as n from platform_audit_log where target_table = 'promotion_offers' and target_id = 'VERIFIED' and actor = $1`, [ADMIN]))
        .toEqual({ n: 1 });
      expect(await one(`select has_function_privilege('anon', 'admin_set_promotion_price(text,int)', 'execute') as a,
        has_function_privilege('authenticated', 'admin_set_promotion_price(text,int)', 'execute') as b`)).toEqual({ a: false, b: true });
    } finally { await db.query('rollback'); await as(null); }
  });
});

describe('Subscription V2 tiered discounts and the move of existing shops (20261217211307, owner 2026-12-17)', () => {
  it('discounts the bigger plans monthly and yearly, and moves every old shop to the V2 plan of the same price', async () => {
    const sql = (f: string) => fs.readFileSync(path.join(DIR, f), 'utf8');
    await db.query('begin');
    try {
      const owner = (await one<{ id: string }>('select owner_id as id from shops where id=$1', [shop]))!.id;
      await as(owner);
      const make = async (slug: string, plan: string) => {
        const id = (await one<{ id: string }>(`insert into shops(owner_id,name,slug,lat,lng,invite_code)
          select owner_id,$2,$2,lat,lng,$2 from shops where id=$1 returning id`, [shop, slug]))!.id;
        await db.query(`insert into subscriptions(shop_id,plan,status,trial_ends_at) values($1,$2,'trial','2027-02-01')
          on conflict (shop_id) do update set plan=excluded.plan, status='trial', trial_ends_at=excluded.trial_ends_at`, [id, plan]);
        return id;
      };
      const oldPro = await make('v2-move-pro', 'pro');
      const oldStart = await make('v2-move-start', 'start');
      await db.exec(sql(LAUNCH));
      const fresh = await make('v2-move-fresh', 'pro');
      expect(await one('select subscription_v2.is_v2_shop($1) as a, subscription_v2.is_v2_shop($2) as b', [oldPro, fresh])).toEqual({ a: false, b: true });
      await as(null);
      // A pending order, a running paid period on the old pro or a scheduled change stops the whole move.
      await db.query('savepoint v2move');
      expect(await db.exec(sql(MOVE)).then(() => null, (e: Error) => e.message)).toMatch(/Move to V2 blocked/);
      await db.query('rollback to savepoint v2move');
      await db.query(`update subscriptions set next_plan_invoice = null`);
      await db.query(`update invoices set status = 'void' where status = 'pending'`);
      await db.query(`update invoices set period_end = now() - interval '1 minute' where status = 'paid' and period_end > now()
        and 'pro' in (plan, change_from_plan)`);
      await db.exec(sql(MOVE));

      type Q = { egp: number; egp_full: number; list_egp: number | null; list_pct: number | null };
      const list = (await one<{ p: { key: string; month: Q; year: Q }[] }>('select plans_public() as p'))!.p;
      const by = Object.fromEntries(list.map((p) => [p.key, [p.month.egp_full, p.year.egp_full, p.month.list_egp, p.year.list_egp, p.month.list_pct]]));
      expect(by).toEqual({
        startup: [300, 3000, null, null, null], start: [450, 4500, 500, 5000, 10], plus: [850, 8500, 1000, 10000, 15],
        pro: [1600, 16000, 2000, 20000, 20], chain: [3750, 37500, 5000, 50000, 25], system: [150, 1500, null, null, null],
      });
      // Owner 2026-12-18: the first paid month is 50% of the ORIGINAL price, not of the discounted one.
      await db.exec(sql('20261217221034_v2_intro_from_list_price.sql'));
      type I = { key: string; month: { egp: number; intro_egp: number | null } };
      const intro = Object.fromEntries((await one<{ p: I[] }>('select plans_public() as p'))!.p.map((p) => [p.key, [p.month.egp, p.month.intro_egp]]));
      expect(intro).toMatchObject({ start: [450, 250], plus: [850, 500], pro: [1600, 1000], chain: [3750, 2500] });

      // Old shops: enrolled, pro renamed plus (same 1000 before the discount), start keeps its key with the new limits.
      expect(await one(`select subscription_v2.is_v2_shop($1) as a, subscription_v2.is_v2_shop($2) as b, subscription_v2.is_v2_shop($3) as c`,
        [oldPro, oldStart, shop])).toEqual({ a: true, b: true, c: true });
      expect(await one(`select plan, status, trial_ends_at = '2027-02-01' as same_trial from subscriptions where shop_id=$1`, [oldPro]))
        .toEqual({ plan: 'plus', status: 'trial', same_trial: true });
      expect(await one(`select plan from subscriptions where shop_id=$1`, [oldStart])).toEqual({ plan: 'start' });
      // The admin can move a V2 shop to a V2-only plan (Plus, Startup); the old plans rows have them inactive (2026-12-19).
      await as(ADMIN);
      await db.query(`select admin_shop_set_plan($1, 'plus', 'نقل لبلس من الإدارة')`, [oldStart]);
      expect(await one(`select plan from subscriptions where shop_id=$1`, [oldStart])).toEqual({ plan: 'plus' });
      await db.query(`select admin_shop_set_plan($1, 'start', 'رجوع للأساسي')`, [oldStart]);
      await db.query('savepoint old_plan');
      expect(await fails(`select admin_shop_set_plan($1, 'salon', 'باقة قديمة')`, [oldStart])).toMatch(/مش موجودة/);
      await db.query('rollback to savepoint old_plan');
      await as(null);
      expect(await one(`select (plan_for_shop($1,'start')).monthly_tickets as t, (plan_for_shop($1,'start')).max_staff as s`, [oldStart]))
        .toEqual({ t: 100, s: 5 });
      expect(await one(`select (plan_quote_for($1,'plus','month')->>'egp_full')::int as m, (plan_quote_for($1,'plus','year')->>'egp_full')::int as y`, [oldPro]))
        .toEqual({ m: 850, y: 8500 });
      expect(await one(`select from_plan, to_plan from subscription_v2.shop_transitions where shop_id=$1`, [oldPro]))
        .toEqual({ from_plan: 'pro', to_plan: 'plus' });
      expect(await one(`select count(*)::int as n from notifications where shop_id=$1 and title like 'باقتك اتحدّثت%'`, [oldPro])).toEqual({ n: 1 });
      // A shop already on V2 is not touched: its pro stays the V2 pro.
      expect(await one(`select plan from subscriptions where shop_id=$1`, [fresh])).toEqual({ plan: 'pro' });
      expect(await one(`select count(*)::int as n from subscription_v2.shop_transitions where shop_id=$1`, [fresh])).toEqual({ n: 0 });
      expect(await one(`select count(*)::int as n from shops s where s.main_shop_id is null and s.deleted_at is null
        and not subscription_v2.is_v2_shop(s.id)`)).toEqual({ n: 0 });
    } finally { await db.query('rollback'); await as(null); }
  });
});

describe('offer from 31 Dec 2026: 7 free days, first paid month at 50% (offer_7_days_half_first_month, owner 2026-12-22)', () => {
  const sql = (f: string) => fs.readFileSync(path.join(DIR, f), 'utf8');
  const cairoDay = (n: number) => `(((now() at time zone 'Africa/Cairo')::date + ${n})::timestamp at time zone 'Africa/Cairo')`;
  let who = 0;
  /** Everything runs on the V2 catalogue (as in production) and is rolled back. launch: days from today to the switch. */
  const run = async (launch: number, body: () => Promise<void>) => {
    await db.query('begin');
    try {
      await as(null);
      await db.query(`update subscriptions set next_plan_invoice = null`);
      await db.query(`update invoices set status = 'void' where status = 'pending'`);
      await db.query(`update invoices set period_end = now() - interval '1 minute' where status = 'paid' and period_end > now()`);
      for (const f of [LAUNCH, MOVE, '20261217221034_v2_intro_from_list_price.sql']) await db.exec(sql(f));
      await db.query(`update app_settings set value = value || jsonb_build_object('free_until', (now() at time zone 'Africa/Cairo')::date + 40,
        'launch_on', (now() at time zone 'Africa/Cairo')::date + $1::int, 'once_from', now()) where key = 'launch_offer'`, [launch]);
      await as(ADMIN);
      await db.query(`select admin_set_pay_targets('01012345678', 'ehlaqly@instapay')`);
      await body();
    } finally { await db.query('rollback'); await as(null); }
  };
  const user = async () => {
    who += 1;
    const id = `00000000-0000-0000-0000-0000000f7d${String(who).padStart(2, '0')}`;
    await db.query('insert into auth.users values ($1)', [id]);
    return id;
  };
  const open = async (owner: string, phone = `010977${String(who).padStart(5, '0')}`) => {
    await as(owner);
    await one(`select ensure_profile('صاحب العرض', $1)`, [phone]);   // the phone the barber linked (has_linked_phone)
    who += 1;
    return (await one<{ id: string }>(`select register_owner('صاحب العرض', $1, $2, 'المعادي', 29.96, 31.25) as id`, [phone, `صالون العرض ${'ابجدهوزحطيكلمنسعفصقرشت'[who % 22]}${'ابجدهوزحطيكلمنسعفصقرشت'[(who * 7) % 22]}`]))!.id;
  };
  const ends = async (id: string, expr: string) => (await one<{ ok: boolean }>(`select trial_ends_at = ${expr} as ok from subscriptions where shop_id = $1`, [id]))!.ok;
  const WEEK = `now() + interval '7 days'`;
  const quote = async (id: string, plan: string, cycle = 'month') =>
    (await one<{ q: { egp: number; first_month: boolean; intro_egp: number | null } }>(`select plan_quote_for($1, $2, $3) as q`, [id, plan, cycle]))!.q;
  let proof = 0;
  const send = (invoice: string) => {
    proof += 1;
    return db.query(`select submit_subscription_transfer($1, '01099998888', '', 'image/png', $2)`,
      [invoice, Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.from(`offer-${proof}`)]).toString('base64')]);
  };
  const order = async (id: string, plan: string, cycle = 'month') =>
    (await one<{ o: { id: string; egp: number } }>(`select plan_order($1, $2, $3, 'instapay') as o`, [id, plan, cycle]))!.o;
  const pay = async (owner: string, id: string, plan: string, cycle = 'month') => {
    await as(owner);
    const o = await order(id, plan, cycle);
    await send(o.id);
    await as(ADMIN); await db.query(`select admin_confirm_payment($1, true)`, [o.id]);
    await as(owner);
    return o.egp;
  };

  it('the migration sets the switch at the end of 30 December, Cairo time, and keeps the old free date', async () => {
    const v = (await one<{ v: Record<string, unknown> }>(`select value as v from app_settings where key = 'launch_offer'`))!.v;
    expect(v).toMatchObject({ launch_on: '2026-12-31', free_until: '2027-02-01', trial_days: 7 });
    expect(await one(`select launch_on = '2026-12-30 22:00+00' as a, free_until = '2027-01-31 22:00+00' as b from launch_offer_dates()`)).toEqual({ a: true, b: true });
  });

  it('before the switch: a new shop is free until the launch date; System Only gets 7 days and leaving it gives the date back', async () => {
    await run(1, async () => {
      const o = await user(); const id = await open(o);
      expect(await ends(id, cairoDay(40))).toBe(true);
      expect((await one<{ t: Record<string, unknown> }>(`select offer_trial(true) as t`))!.t).toMatchObject({ days: 7, until: expect.any(String), last_day: expect.any(String) });
      expect((await one<{ t: unknown }>(`select offer_trial(false) as t`))!.t).toEqual({ days: 7 });
      await db.query(`select shop_choose_tier($1, 'system')`, [id]);
      expect(await ends(id, WEEK)).toBe(true);
      await db.query(`select shop_choose_tier($1, 'system')`, [id]);   // twice changes nothing
      await db.query(`select shop_choose_tier($1, 'plus')`, [id]);
      expect(await ends(id, cairoDay(40))).toBe(true);
      // the admin moving the launch date later reaches the kept date too, never the 7 System days
      await db.query(`select shop_choose_tier($1, 'system')`, [id]);
      await as(ADMIN);
      await db.query(`select admin_set_launch_offer((now() at time zone 'Africa/Cairo')::date + 45, (now() at time zone 'Africa/Cairo')::date + 1)`);
      expect(await ends(id, WEEK)).toBe(true);
      expect((await one<{ d: number }>(`select offer_trial_days() as d`))!.d).toBe(7);   // saving the dates keeps the other keys
      await db.query(`select admin_shop_set_plan($1, 'start', 'رجوع للأساسي')`, [id]);
      expect(await ends(id, cairoDay(45))).toBe(true);
      // paying another plan from inside (or after) the System days still starts after the launch date
      for (const over of [false, true]) {
        await db.query('savepoint paid');
        await as(o); await db.query(`select shop_choose_tier($1, 'system')`, [id]);
        if (over) await db.query(`update subscriptions set trial_ends_at = now() - interval '1 hour' where shop_id = $1`, [id]);
        await pay(o, id, 'plus');
        expect(await one(`select plan, period_end = ${cairoDay(45)} + interval '1 month' as ok from subscriptions where shop_id = $1`, [id])).toEqual({ plan: 'plus', ok: true });
        await db.query('rollback to savepoint paid');
      }
      // System after its 7 days: refused, and the running free period is not lost
      await db.query(`update subscriptions set trial_started_at = now() - interval '8 days' where shop_id = $1`, [id]);
      await as(o);
      await db.query('savepoint over');
      expect(await fails(`select shop_choose_tier('${id}', 'system')`)).toMatch(/خلصت/);
      await db.query('rollback to savepoint over');
      const mine = (await one<{ p: { key: string; trial: unknown }[] }>(`select plans_public($1) as p`, [id]))!.p;
      expect(mine.filter((p) => p.trial === null).map((p) => p.key)).toEqual(['system']);
    });
  });

  it('after the switch: 7 days on every plan; shops of the launch offer keep their date', async () => {
    await run(0, async () => {
      const o = await user(); const id = await open(o);
      expect(await ends(id, WEEK)).toBe(true);
      expect((await one<{ t: unknown }>(`select offer_trial(true) as t`))!.t).toEqual({ days: 7 });
      const list = (await one<{ p: { key: string; trial: unknown }[] }>(`select plans_public() as p`))!.p;
      expect(list.map((p) => [p.key, p.trial])).toEqual(['system', 'startup', 'start', 'plus', 'pro', 'chain'].map((k) => [k, { days: 7 }]));
      for (const plan of ['startup', 'start', 'plus', 'pro', 'chain', 'system']) {
        await db.query(`select shop_choose_tier($1, $2)`, [id, plan]);
        expect(await ends(id, WEEK)).toBe(true);
        expect(await one(`select sub_state($1) as now, sub_state($1, now() + interval '7 days') as after`, [id])).toEqual({ now: 'trial', after: 'ended' });
      }
      // registered while the launch offer ran, approved after it: the launch terms
      const old = await user(); const late = await open(old);
      await as(ADMIN);
      await db.query(`update shops set approval_trial_started = false, is_verified = false, created_at = now() - interval '2 days' where id = $1`, [late]);
      await db.query(`update subscriptions set trial_ends_at = now() where shop_id = $1`, [late]);
      await db.query(`select admin_set_verified($1, true)`, [late]);
      expect(await ends(late, cairoDay(40))).toBe(true);
      // a shop already on the offer is not touched by a later admin save
      await db.query(`select admin_set_launch_offer((now() at time zone 'Africa/Cairo')::date + 10, (now() at time zone 'Africa/Cairo')::date)`);
      expect(await ends(late, cairoDay(40))).toBe(true);
    });
  });

  it('charges the approved prices: first paid month, renewal and year, for every plan', async () => {
    const PRICES = [['startup', 150, 300, 3000], ['start', 250, 450, 4500], ['plus', 500, 850, 8500], ['pro', 1000, 1600, 16000],
      ['chain', 2500, 3750, 37500], ['system', 150, 150, 1500]] as const;
    await run(0, async () => {
      for (const [plan, first, renewal, year] of PRICES) {
        const o = await user(); const id = await open(o);
        expect((await quote(id, plan, 'year')).egp).toBe(year);
        expect(await pay(o, id, plan)).toBe(first);
        // the paid month starts after the 7 free days
        expect(await one(`select period_end = now() + interval '7 days' + interval '1 month' as ok from subscriptions where shop_id = $1`, [id])).toEqual({ ok: true });
        expect(await quote(id, plan)).toMatchObject({ egp: renewal, first_month: false, intro_egp: null });
        expect(await pay(o, id, plan)).toBe(renewal);
        const y = await user(); const yid = await open(y);
        expect(await pay(y, yid, plan, 'year')).toBe(year);
      }
    });
  });

  it('one free period and one first-month discount per owner, by account or phone, closed shops included', async () => {
    await run(0, async () => {
      const o = await user(); const first = await open(o, '01097799001');
      const second = await open(o, '01097799002');
      expect(await one(`select sub_state($1) as a, sub_state($2) as b`, [first, second])).toEqual({ a: 'trial', b: 'ended' });
      expect((await one<{ p: { trial: unknown }[] }>(`select plans_public($1) as p`, [second]))!.p.every((p) => p.trial === null)).toBe(true);
      // both can still quote the discount until one of them uses it: the first order sent takes it
      const a = await order(first, 'start'); const b = await order(second, 'start');
      expect([a.egp, b.egp]).toEqual([250, 250]);
      await send(a.id);
      await db.query('savepoint sent');
      expect(await send(b.id).then(() => null, (e: Error) => e.message)).toMatch(/بيتاخد مرة واحدة/);
      await db.query('rollback to savepoint sent');
      expect((await quote(second, 'start')).egp).toBe(450);
      await as(ADMIN); await db.query(`select admin_confirm_payment($1, true)`, [a.id]);
      await db.query(`select close_deleted_shop($1)`, [first]);
      // a new account with the closed shop's phone, written in the other form
      const n = await user(); const again = await open(n, '+201097799001');
      expect(await one(`select sub_state($1) as st`, [again])).toEqual({ st: 'ended' });
      expect(await quote(again, 'pro')).toMatchObject({ egp: 1600, first_month: false, intro_egp: null });
      // hiding and approving again adds no days
      await as(ADMIN);
      await db.query(`select admin_set_verified($1, false)`, [again]); await db.query(`select admin_set_verified($1, true)`, [again]);
      expect(await one(`select sub_state($1) as st`, [again])).toEqual({ st: 'ended' });
      // someone else is not affected; a shop from before the rule keeps its own discount
      const x = await user(); const other = await open(x);
      expect(await one(`select sub_state($1) as st`, [other])).toEqual({ st: 'trial' });
      expect((await quote(other, 'pro')).egp).toBe(1000);
      await db.query(`update shops set created_at = now() - interval '1 day' where id = $1`, [second]);
      expect((await quote(second, 'start')).egp).toBe(250);
    });
  });

  it('System Only takes no coupon and no shop discount', async () => {
    await run(0, async () => {
      const o = await user(); const id = await open(o);
      await as(ADMIN);
      await db.query(`insert into coupons (code, kind, pct, expires_at) values ('OFFER7D', 'pct', 30, now() + interval '1 day')`);
      await db.query(`update subscriptions set deal_pct = 20, deal_months_left = 2 where shop_id = $1`, [id]);
      await as(o);
      expect((await quote(id, 'system')).egp).toBe(150);
      expect((await one<{ q: { payable: number } }>(`select checkout_quote($1, 'start', 'month', 'OFFER7D') as q`, [id]))!.q.payable).toBeLessThan(250);
      expect(await fails(`select checkout_quote('${id}', 'system', 'month', 'OFFER7D')`)).toMatch(/مالهاش كوبونات/);
    });
  });

  it('a fresh 7-day period gets no «7 days left» notice; 3 days before the end it does', async () => {
    await run(0, async () => {
      const o = await user(); const id = await open(o);
      const count = async () => (await one<{ n: number }>(`select count(*)::int as n from notifications where shop_id = $1 and title = 'الفترة المجانية قربت تخلص'`, [id]))!.n;
      await db.query(`select plan_end_reminders_tick()`);
      expect(await count()).toBe(0);
      await db.query(`update subscriptions set trial_ends_at = now() + interval '2 days', trial_started_at = now() - interval '5 days' where shop_id = $1`, [id]);
      await db.query(`select plan_end_reminders_tick()`);
      expect(await count()).toBe(1);
    });
  });

  it('keeps the helpers away from browser roles', async () => {
    for (const f of ['offer_trial(boolean)', 'offer_trial_days()', 'offer_used_elsewhere(uuid,boolean)', 'offer_phone_key(text)'])
      expect(await one(`select has_function_privilege('anon', '${f}', 'execute') as a, has_function_privilege('authenticated', '${f}', 'execute') as b`)).toEqual({ a: false, b: false });
  });
});

describe('landing CTA counts (20261217231518_landing_cta_counts.sql)', () => {
  it('counts per Cairo day, kind and section, and keeps nothing else', async () => {
    await db.query(`select landing_cta_count('register','hero'), landing_cta_count('register','hero'), landing_cta_count('book','hero')`);
    expect((await db.query(`select kind, section, n from landing_cta_daily order by kind`)).rows)
      .toEqual([{ kind: 'book', section: 'hero', n: 1 }, { kind: 'register', section: 'hero', n: 2 }]);
    expect((await db.query<{ c: string }>(`select column_name as c from information_schema.columns
      where table_schema = 'public' and table_name = 'landing_cta_daily' order by 1`)).rows.map((r) => r.c)).toEqual(['day', 'kind', 'n', 'section']);
    expect(await fails(`select landing_cta_count('buy','hero')`)).toMatch(/check/);
    expect(await fails(`select landing_cta_count('book','Hero!')`)).toMatch(/check/);
    // LP3-03 (20261218092026): the barber WhatsApp button is its own kind
    expect(await fails(`select landing_cta_count('support_whatsapp','shops')`)).toBeNull();
    await db.query(`delete from landing_cta_daily`);
  });
  it('browsers can neither count directly nor read the counts', async () => {
    for (const role of ['anon', 'authenticated']) {
      expect(await one(`select has_function_privilege($1,'public.landing_cta_count(text,text)','EXECUTE') as x,
        has_table_privilege($1,'public.landing_cta_daily','SELECT') as r`, [role])).toEqual({ x: false, r: false });
    }
  });
});

describe('app downloads and installs for the admin (V4 3.1)', () => {
  it('adds up only the install kinds of the period, per device, for the team only', async () => {
    await as(OWNER);
    expect(await fails(`select admin_install_counts('2026-12-20', '2026-12-20')`)).toMatch(/مش مسموح/);
    await db.query('begin');
    try {
      await as(null);
      await db.query(`delete from landing_cta_daily`);
      await as(ADMIN);
      const read = async (from: string, to: string) => (await one<{ r: { since: string | null; rows: object[] } }>(`select admin_install_counts($1, $2) as r`, [from, to]))!.r;
      expect(await read('2026-12-20', '2026-12-21')).toEqual({ since: null, rows: [] });
      await db.query(`insert into landing_cta_daily (day, kind, section, n) values ('2026-12-19', 'install', 'hero', 9), ('2026-12-20', 'play_open', 'android', 5),
        ('2026-12-21', 'play_open', 'android', 2), ('2026-12-21', 'play_open', 'computer', 1), ('2026-12-21', 'pwa_installed', 'computer', 3)`);
      expect(await fails(`select landing_cta_count('apk_download', 'android')`)).toBeNull();
      expect(await read('2026-12-20', '2026-12-21')).toEqual({ since: '2026-12-20', rows: [
        { kind: 'play_open', device: 'android', n: 7 }, { kind: 'play_open', device: 'computer', n: 1 }, { kind: 'pwa_installed', device: 'computer', n: 3 }] });
    } finally { await db.query('rollback'); }
    await as(ADMIN);
    expect(await fails(`select admin_install_counts('2026-12-21', '2026-12-20')`)).toMatch(/الفترة/);
    await as(null);
    expect(await one(`select has_function_privilege('anon','public.admin_install_counts(date,date)','EXECUTE') as a,
      has_function_privilege('authenticated','public.admin_install_counts(date,date)','EXECUTE') as u`)).toEqual({ a: false, u: true });
  });
});

describe('sign-in codes per day for the admin (V4 3.8)', () => {
  type Usage = { since: string | null; rows: { purpose: string; requested: number; confirmed: number; failed: number }[] };
  it('counts asked, used and unsent codes on the day they were asked for, and keeps them after the codes are deleted', async () => {
    await db.query('begin');
    try {
      await as(null);
      await db.query(`delete from otp_daily`);
      const add = async (phone: string | null, purpose: string, at: string, email: string | null = null) => (await one<{ id: string }>(
        `insert into otp_codes (phone, purpose, code_hash, expires_at, created_at, email) values ($1, $2, 'x', now(), $3, $4) returning id`, [phone, purpose, at, email]))!.id;
      const used = await add('+201077700001', 'signup', '2026-12-20T21:59:00Z');   // 23:59 in Cairo
      const unsent = await add('+201077700002', 'signup', '2026-12-20T22:01:00Z');   // the next day in Cairo
      await add(null, 'email_signup', '2026-12-21T10:00:00Z', 'new@example.com');
      await add('+201599990001', 'signup', '2026-12-21T10:00:00Z');   // a test number
      await db.query(`update otp_codes set attempts = 1 where id = $1`, [used]);
      for (let i = 0; i < 2; i++) await db.query(`update otp_codes set consumed_at = now() where id = $1`, [used]);
      await db.query(`update otp_codes set failed_at = now() where id = $1`, [unsent]);
      await db.query(`delete from otp_codes where phone like '+2010777%'`);
      await as(ADMIN);
      const read = async (from: string, to: string) => (await one<{ r: Usage }>(`select admin_otp_usage($1, $2) as r`, [from, to]))!.r;
      expect(await read('2026-12-20', '2026-12-20')).toEqual({ since: '2026-12-20', rows: [{ purpose: 'signup', requested: 1, confirmed: 1, failed: 0 }] });
      expect((await read('2026-12-20', '2026-12-21')).rows).toEqual([
        { purpose: 'signup', requested: 2, confirmed: 1, failed: 1 }, { purpose: 'email_signup', requested: 1, confirmed: 0, failed: 0 }]);
      expect((await read('2026-12-01', '2026-12-02')).rows).toEqual([]);
      // a code asked for before the counting began adds nothing when it is used
      await as(null);
      const old = await add('+201077700003', 'reset', '2026-12-19T10:00:00Z');
      await db.query(`delete from otp_daily where purpose = 'reset'`);
      await db.query(`update otp_codes set consumed_at = now() where id = $1`, [old]);
      expect((await one<{ n: number }>(`select count(*)::int as n from otp_daily where purpose = 'reset'`))!.n).toBe(0);
    } finally { await db.query('rollback'); await as(null); }
  });
  it('only the team reads it, and it stores no phone, e-mail or address', async () => {
    await as(OWNER);
    expect(await fails(`select admin_otp_usage('2026-12-20', '2026-12-20')`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    expect(await fails(`select admin_otp_usage('2026-12-21', '2026-12-20')`)).toMatch(/الفترة/);
    await as(null);
    expect((await db.query<{ c: string }>(`select column_name as c from information_schema.columns
      where table_schema = 'public' and table_name = 'otp_daily' order by 1`)).rows.map((r) => r.c)).toEqual(['confirmed', 'day', 'failed', 'purpose', 'requested']);
    for (const role of ['anon', 'authenticated']) {
      expect(await one(`select has_table_privilege($1,'public.otp_daily','SELECT') as t, has_function_privilege($1,'public.otp_daily_count()','EXECUTE') as c,
        has_function_privilege($1,'public.admin_otp_usage(date,date)','EXECUTE') as r`, [role])).toEqual({ t: false, c: false, r: role === 'authenticated' });
    }
  });
});

describe('landing signup source and speed (20261218001225_landing_source_and_vitals.sql)', () => {
  it('only the owner saves the source, once, with known keys and plain tags', async () => {
    try {
      await as(WORKER);
      expect(await fails(`select shop_set_signup_source($1, '{"utm_source":"facebook"}'::jsonb)`, [shop])).not.toBeNull();
      await as(OWNER);
      expect(await fails(`select shop_set_signup_source($1, '{"phone":"0100"}'::jsonb)`, [shop])).toMatch(/مصدر التسجيل/);
      expect(await fails(`select shop_set_signup_source($1, '{"utm_source":"a b"}'::jsonb)`, [shop])).toMatch(/مصدر التسجيل/);
      await db.query(`select shop_set_signup_source($1, '{"utm_source":"facebook","ref":"landing"}'::jsonb)`, [shop]);
      await db.query(`select shop_set_signup_source($1, '{"utm_source":"google"}'::jsonb)`, [shop]);
      expect(await one(`select signup_source from shops where id = $1`, [shop])).toEqual({ signup_source: { utm_source: 'facebook', ref: 'landing' } });
      // the admin sees it on the shop and in the period's table, whose total equals «محل جديد» on the home
      const day = `(select (created_at at time zone 'Africa/Cairo')::date from shops where id = '${shop}')`;
      type Src = { source: string | null; campaign: string | null; shops: number };
      const sources = `select admin_signup_sources(${day}, ${day}) as r`;
      expect(await fails(sources)).toMatch(/مش مسموح/);
      await as(ADMIN);
      expect((await one<{ d: { signup_source: object } }>(`select admin_shop_detail($1) as d`, [shop]))!.d.signup_source).toEqual({ utm_source: 'facebook', ref: 'landing' });
      const rows = (await one<{ r: Src[] }>(sources))!.r;
      expect(rows.filter((r) => r.source === 'facebook')).toMatchObject([{ campaign: null, shops: 1 }]);
      const home = (await one<{ n: number }>(`select (admin_stats(${day}, ${day}) ->> 'shops_new')::int as n`))!.n;
      expect(rows.reduce((a, r) => a + r.shops, 0)).toBe(home);
      expect(await fails(`select admin_signup_sources(${day}, ${day} - 1)`)).toMatch(/الفترة/);
      expect(await one(`select has_function_privilege('anon','public.admin_signup_sources(date,date)','EXECUTE') as a,
        has_function_privilege('authenticated','public.admin_signup_sources(date,date)','EXECUTE') as u`)).toEqual({ a: false, u: true });
    } finally { await as(null); await db.query('update shops set signup_source = null where id = $1', [shop]); }
  });
  it('browsers cannot read the source or the speed counts, nor count speed directly', async () => {
    for (const role of ['anon', 'authenticated']) {
      expect(await one(`select has_column_privilege($1,'public.shops','signup_source','SELECT') as c,
        has_table_privilege($1,'public.landing_vitals_daily','SELECT') as t,
        has_function_privilege($1,'public.landing_vital_count(text,text)','EXECUTE') as f`, [role])).toEqual({ c: false, t: false, f: false });
    }
    expect(await one(`select has_function_privilege('anon','public.shop_set_signup_source(uuid,jsonb)','EXECUTE') as a`)).toEqual({ a: false });
  });
  it('counts speed ratings per day and metric', async () => {
    await db.query(`select landing_vital_count('LCP','good'), landing_vital_count('LCP','good'), landing_vital_count('CLS','poor')`);
    expect((await db.query(`select metric, rating, n from landing_vitals_daily order by metric`)).rows)
      .toEqual([{ metric: 'CLS', rating: 'poor', n: 1 }, { metric: 'LCP', rating: 'good', n: 2 }]);
    expect(await fails(`select landing_vital_count('LCP','bad')`)).toMatch(/check/);
    await db.query(`delete from landing_vitals_daily`);
  });
});

describe('landing real shops (20261218110403_landing_real_shops.sql, 20261218113705_landing_counters_flag.sql)', () => {
  it('consent is off by default and only the owner turns it on', async () => {
    try {
      expect(await one(`select landing_show from shops where id = $1`, [shop])).toEqual({ landing_show: false });
      await as(WORKER);
      expect(await fails(`select shop_landing_show($1, true)`, [shop])).not.toBeNull();
      await as(OWNER);
      expect(await one(`select shop_landing_show($1) as v`, [shop])).toEqual({ v: false });
      expect(await one(`select shop_landing_show($1, true) as v`, [shop])).toEqual({ v: true });
      expect(await one(`select shop_landing_show($1) as v`, [shop])).toEqual({ v: true });
    } finally { await as(null); await db.query('update shops set landing_show = false where id = $1', [shop]); }
  });
  it('shows a consenting listed shop with a photo, hides counts under the floor, never a hidden or unverified shop', async () => {
    const before = await one<{ photos: string[]; listed: boolean }>(`select photos, shop_listed(id) and sub_state(id) in ('trial','active','grace') and is_verified and location_listed(location_status) as listed from shops where id = $1`, [shop]);
    expect(before.listed).toBe(true);
    const cards = async () => ((await one<{ p: { shops: number | null; areas: number | null; cards: { slug: string; name: string; photo: string }[] } }>(`select landing_proof() as p`)).p);
    try {
      await db.query(`update shops set photos = '{https://example.test/a.jpg}' where id = $1`, [shop]);
      expect((await cards()).cards).toEqual([]);                      // no consent yet
      await db.query('update shops set landing_show = true where id = $1', [shop]);
      const p = await cards();
      expect([p.shops, p.areas]).toEqual([null, null]);        // counters off until launch (20261218113705)
      await db.query(`update feature_flags set enabled = true where key = 'landing_counters'`);
      const on = await cards();
      expect(on.shops === null || on.shops >= 20).toBe(true);  // still hidden under 20 shops / 3 areas
      expect(on.areas === null || on.areas >= 3).toBe(true);
      await db.query(`update feature_flags set enabled = false where key = 'landing_counters'`);
      expect(p.cards.map((c) => c.photo)).toContain('https://example.test/a.jpg');
      expect(Object.keys(p.cards[0]).sort()).toEqual(['area', 'name', 'photo', 'slug']);
      await db.query('update shops set admin_hidden = true where id = $1', [shop]);
      expect((await cards()).cards.map((c) => c.photo)).not.toContain('https://example.test/a.jpg');
      await db.query('update shops set admin_hidden = false, is_verified = false where id = $1', [shop]);
      expect((await cards()).cards.map((c) => c.photo)).not.toContain('https://example.test/a.jpg');
    } finally {
      await db.query('update shops set photos = $2, landing_show = false, admin_hidden = false, is_verified = true where id = $1', [shop, before.photos]);
      await db.query(`update feature_flags set enabled = false where key = 'landing_counters'`);
    }
  });
  it('the browser cannot read the consent column; anyone can read the proof', async () => {
    for (const role of ['anon', 'authenticated']) {
      expect(await one(`select has_column_privilege($1,'public.shops','landing_show','SELECT') as c,
        has_function_privilege($1,'public.landing_proof()','EXECUTE') as p`, [role])).toEqual({ c: false, p: true });
    }
    expect(await one(`select has_function_privilege('anon','public.shop_landing_show(uuid,boolean)','EXECUTE') as x`)).toEqual({ x: false });
  });
});

describe('landing marketing offers (20261219135722_landing_marketing_offers.sql)', () => {
  it('anyone can read the orderable packages, and only those', async () => {
    for (const role of ['anon', 'authenticated']) {
      expect(await one(`select has_function_privilege($1,'public.marketing_offers_public()','EXECUTE') as p`, [role])).toEqual({ p: true });
    }
    const list = async () => (await one<{ o: { key: string; price_egp: number }[] }>(`select marketing_offers_public() as o`)).o;
    expect((await list()).map((o) => o.key)).toEqual((await one<{ k: string[] }>(`select array_agg(key order by sort, key) as k from marketing_offers where orderable`)).k ?? []);
    const first = (await list())[0];
    if (!first) return;
    try {
      await db.query('update marketing_offers set orderable = false where key = $1', [first.key]);
      expect((await list()).map((o) => o.key)).not.toContain(first.key);
    } finally {
      await db.query('update marketing_offers set orderable = true where key = $1', [first.key]);
    }
  });
});


describe('admin effective plan limits', () => {
  it('shows the V2 limit and respects shop overrides in usage percentages', async () => {
    await db.exec('begin');
    try {
      await db.exec(fs.readFileSync(path.join(DIR, LAUNCH), 'utf8'));
      await as(ADMIN);
      await db.query("update subscriptions set plan = 'start' where shop_id = $1", [shop]);
      await db.query('insert into subscription_v2.shop_enrollments(shop_id) values ($1) on conflict do nothing', [shop]);
      await db.query('delete from shop_plan_overrides where shop_id = $1', [shop]);
      await setUsed(20);
      const expected = (await one<{ n: number }>("select (subscription_v2.offer_plan('start')).monthly_tickets as n"))!.n;
      const row = async () => (await one<{ rows: { id: string; limit: number; usage_pct: number; plan_limits: { monthly_tickets: number } }[] }>(
        "select admin_shops() as rows"))!.rows.find((s) => s.id === shop)!;
      expect(expected).toBe(100);
      expect(await row()).toMatchObject({ limit: expected, usage_pct: 20, plan_limits: { monthly_tickets: expected } });
      await db.query('insert into shop_plan_overrides(shop_id, monthly_tickets, reason, set_by) values ($1, 200, $2, $3)', [shop, 'Test override', ADMIN]);
      expect(await row()).toMatchObject({ limit: 200, usage_pct: 10, plan_limits: { monthly_tickets: 200 } });
    } finally {
      await db.exec('rollback');
    }
  });
});

describe('account type from the settings (20261221223651_set_my_account_type.sql)', () => {
  const K1 = '00000000-0000-0000-0000-00000000ac71', K2 = '00000000-0000-0000-0000-00000000ac72';
  const asAnon = async (uid: string) => { await as(uid); await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ sub: uid, is_anonymous: true })]); };
  const asReal = async (uid: string) => { await as(uid); await db.query(`select set_config('request.jwt.claims', '', false)`); };
  const role = async (uid: string) => (await one<{ r: string }>('select role as r from profiles where id = $1', [uid]))!.r;
  beforeAll(async () => {
    await db.query('insert into auth.users (id) values ($1), ($2) on conflict do nothing', [K1, K2]);
    await asReal(K1); await one(`select ensure_profile('زبون بيتحول', '01299990071')`);
  });
  afterAll(async () => { await asReal(ADMIN); });

  it('a customer becomes a barber and back; bad values and admins are refused', async () => {
    await asReal(K1);
    expect((await one<{ r: string }>(`select set_my_account_type('barber') as r`))!.r).toBe('barber');
    expect(await role(K1)).toBe('barber');
    expect((await one<{ r: string }>(`select set_my_account_type('barber') as r`))!.r).toBe('barber');   // no change
    expect((await one<{ r: string }>(`select set_my_account_type('customer') as r`))!.r).toBe('customer');
    expect(await fails(`select set_my_account_type('admin')`)).toMatch(/نوع الحساب/);
    expect(await fails(`select set_my_account_type(null)`)).toMatch(/نوع الحساب/);
    await asReal(ADMIN);
    expect(await fails(`select set_my_account_type('customer')`)).toMatch(/مش بيتغيّر/);
  });

  it('a quick-entry guest stays a customer, and a shop owner stays a barber', async () => {
    await asAnon(K2); await one(`select ensure_profile('ضيف', '01299990072')`);
    expect(await fails(`select set_my_account_type('barber')`)).toMatch(/لازم يعمل حساب/);
    expect(await role(K2)).toBe('customer');
    const owner = (await one<{ o: string }>(`select owner_id as o from shops where deleted_at is null and owner_id is not null limit 1`))!.o;
    await asReal(owner);
    expect(await fails(`select set_my_account_type('customer')`)).toMatch(/سيب المحل/);
    expect(await role(owner)).toBe('barber');
  });

  it('is open to signed-in users only', async () => {
    expect((await one<{ a: boolean; u: boolean }>(
      `select has_function_privilege('anon', 'set_my_account_type(text)', 'execute') as a, has_function_privilege('authenticated', 'set_my_account_type(text)', 'execute') as u`))!)
      .toEqual({ a: false, u: true });
  });
});

describe('old automatic look falls back to the glass default (R3.6)', () => {
  it('drops only the old light + pro pair and keeps every other setting', async () => {
    const saved = {
      '00000000-0000-0000-0000-00000c0e0101': [{ theme: 'light', style: 'pro', lang: 'en' }, { lang: 'en' }],
      '00000000-0000-0000-0000-00000c0e0102': [{ theme: 'dark', style: 'pro' }, { theme: 'dark', style: 'pro' }],
      '00000000-0000-0000-0000-00000c0e0103': [{ theme: 'light', style: 'classic' }, { theme: 'light', style: 'classic' }],
    };
    for (const [id, [before]] of Object.entries(saved)) {
      await db.query('insert into auth.users(id) values ($1)', [id]);
      await db.query('insert into profiles(id) values ($1) on conflict do nothing', [id]);
      await db.query('insert into user_settings(user_id,prefs) values ($1,$2)', [id, JSON.stringify(before)]);
    }
    await db.exec(fs.readFileSync(path.join(DIR, '20261221233041_glass_default_for_old_saved_look.sql'), 'utf8'));
    for (const [id, [, after]] of Object.entries(saved)) {
      expect(await one('select prefs from user_settings where user_id = $1', [id])).toEqual({ prefs: after });
    }
    await db.query('delete from user_settings where user_id = any($1::uuid[])', [Object.keys(saved)]);
  });
});

describe('booking status log and quality report (20261222132146_booking_status_log.sql, Booking Rules V4 stage 2)', () => {
  const id = (n: number) => `00000000-0000-0000-0000-00000000b0c${n}`;
  const [A, B, G] = [id(1), id(2), id(3)];
  type Numbers = Record<string, number>;
  type Quality = { now: Numbers; before: Numbers; watch: Numbers; shops: { id: string }[]; governorates: { total: number }[]; log_since: string | null };
  const report = async (extra = '') => { await as(ADMIN); return (await one<{ r: Quality }>(`select admin_booking_quality(${CAIRO_TODAY}, ${CAIRO_TODAY}${extra}) as r`))!.r; };
  const log = (booking: string) => db.query<{ to_status: string; actor: string; early: boolean | null }>(
    `select to_status, actor, early from booking_status_log where booking_id = $1 order by id`, [booking]).then((r) => r.rows.map((x) => [x.to_status, x.actor]));
  const book = async (who: string, members = '[["hair"]]') => { await as(who); return (await one<{ id: string }>(`select book($1, $2::jsonb)->>'request_id' as id`, [shop, members]))!.id; };
  const diff = (a: Quality, b: Quality) => Object.fromEntries(Object.entries(b.now).filter(([k, v]) => !k.startsWith('reply') && v !== a.now[k]).map(([k, v]) => [k, v - a.now[k]]));
  // Every test rolls back, so the shared shop stays as it was.
  const inside = async (fn: () => Promise<void>) => {
    await as(null);
    await db.exec('begin');
    try {
      await clearQueue();
      await db.query(`update chairs set status = 'off' where shop_id = $1`, [shop]);
      await db.query(`update shops set is_open = true, auto_accept = false, grace_minutes = 10 where id = $1`, [shop]);
      for (const [i, who] of [A, B, G].entries()) {
        await db.query('insert into auth.users (id) values ($1)', [who]);
        await as(who); await one(`select ensure_profile($1, $2)`, [`زبون ${i}`, `0129888770${i}`]);
      }
      await fn();
    } finally { await db.exec('rollback'); await as(null); }
  };

  it('writes who did each step, and the report splits the results without counting one twice', () => inside(async () => {
    const start = await report();
    const kept = await book(A);
    await as(OWNER); await db.query(`select shop_respond($1, true)`, [kept]);
    await as(A); await db.query(`select cancel((select id from tickets where group_id = $1))`, [kept]);
    expect(await log(kept)).toEqual([['requested', 'customer'], ['queued', 'shop'], ['cancelled', 'customer']]);

    const refused = await book(B);
    await as(OWNER); await db.query(`select shop_respond($1, false)`, [refused]);
    expect(await log(refused)).toEqual([['requested', 'customer'], ['rejected', 'shop']]);

    const ignored = await book(G);
    await as(null); await db.query(`update tickets set requested_at = now() - interval '11 minutes' where group_id = $1`, [ignored]);
    await db.query('select requests_tick()');
    expect(await log(ignored)).toEqual([['requested', 'customer'], ['expired', 'system']]);

    const dropped = await book(B);
    await as(OWNER); await db.query(`select shop_respond($1, true)`, [dropped]);
    await db.query(`select shop_queue_cancel((select id from tickets where group_id = $1), 'الكهربا قطعت')`, [dropped]);
    const early = await book(A);   // withdrawn before the shop answered: not the shop's to answer
    await as(A); await db.query(`select cancel((select id from tickets where group_id = $1))`, [early]);

    const end = await report();
    // One transaction has one now(), so a hand-made yes also looks automatic here; auto has its own test below.
    expect(diff(start, end)).toMatchObject({ total: 5, accepted: 2, rejected: 1, expired: 1, withdrawn: 1, cancelled: 2, cancelled_customer: 1, cancelled_shop: 1 });
    expect(end.now.waiting + end.now.live + end.now.withdrawn + end.now.rejected + end.now.expired + end.now.cancelled + end.now.done + end.now.no_show).toBe(end.now.total);
    expect(end.now.cancelled_customer + end.now.cancelled_shop + end.now.cancelled_other + end.now.cancelled_unknown).toBe(end.now.cancelled);
    expect(end.log_since).not.toBeNull();
    const d = (await one<{ d: { changes: { status: string; actor: string }[] } }>(`select admin_booking_detail($1) as d`, [dropped]))!.d;
    expect(d.changes.map((x) => [x.status, x.actor])).toContainEqual(['cancelled', 'shop']);
  }));

  it('an automatic yes is the system, a repeated status is not written twice', () => inside(async () => {
    await db.query(`update shops set auto_accept = true where id = $1`, [shop]);
    const start = await report();
    const g = await book(A);
    expect(await log(g)).toEqual([['requested', 'customer'], ['queued', 'system']]);
    await as(null); await db.query(`update tickets set status = status where group_id = $1`, [g]);
    expect(await log(g)).toHaveLength(2);
    expect(diff(start, await report())).toEqual({ total: 1, live: 1, accepted: 1, auto: 1 });
  }));

  it('reply time counts from the request to the first answer, and a proposed time is an answer', () => inside(async () => {
    const start = await report();
    if (start.now.answerable) await db.query(`delete from tickets where source = 'app'`);
    for (const [who, min] of [[A, 2], [B, 4], [G, 9]] as const) {
      const g = await book(who);
      await as(null);
      await db.query(`update tickets set status = 'rejected', created_at = now() - make_interval(mins => 10), requested_at = now() - make_interval(mins => 10),
                      responded_at = now() - make_interval(mins => 10 - $2) where group_id = $1`, [g, min]);
      // G's shop proposed another time after one minute, and said no later
      if (who === G) await db.query(`update tickets set requested_at = created_at + interval '1 minute' where group_id = $1`, [g]);
    }
    await as(ADMIN);
    const r = (await one<{ r: Quality }>(`select admin_booking_quality(${CAIRO_TODAY} - 1, ${CAIRO_TODAY}) as r`))!.r;
    expect(Number(r.now.reply_median)).toBe(2);
    expect(Number(r.now.reply_avg)).toBeCloseTo(2.3, 1);
  }));

  it('a group that did not come is one booking; a no-show before its time is marked early', () => inside(async () => {
    const start = await report();
    const g = await book(A, '[["hair"],["hair"],["hair"]]');
    await as(OWNER); await db.query(`select shop_respond($1, true)`, [g]);
    for (const { id: t } of (await db.query<{ id: string }>(`select id from tickets where group_id = $1`, [g])).rows) await db.query(`select shop_close_ticket($1, 'no_show')`, [t]);
    const end = await report();
    expect(diff(start, end)).toMatchObject({ total: 1, no_show: 1, no_show_early: 1 });
    expect(end.watch.one - start.watch.one).toBe(1);
    // D3 (20261222235204_early_no_show_not_counted.sql): recorded before its time, so it is not on his count
    const count = (who: string) => one<{ n: number }>('select no_shows as n from profiles where id = $1', [who]);
    expect(await count(A)).toEqual({ n: 0 });
    await as(A);
    expect(await one('select my_no_show_objection($1) as s', [g])).toEqual({ s: 'early' });
    await db.query('savepoint s');
    expect(await fails(`select no_show_object($1, 'came')`, [g])).toMatch(/مش محسوب عليك/);
    await db.query('rollback to s');

    const late = await book(B);
    await as(OWNER); await db.query(`select shop_respond($1, true)`, [late]);
    await as(null); await db.query(`update tickets set called_at = now() - interval '11 minutes' where group_id = $1`, [late]);
    await as(OWNER); await db.query(`select shop_close_ticket((select id from tickets where group_id = $1), 'no_show')`, [late]);
    expect((await one<{ early: boolean }>(`select early from booking_status_log where booking_id = $1 and to_status = 'no_show'`, [late]))!.early).toBe(false);
    expect(await count(B)).toEqual({ n: 1 });

    // D2 (20261222233049_group_one_no_show.sql): a group on time is one, and an early person in it changes nothing
    const pair = await book(G, '[["hair"],["hair"],["hair"]]');
    await as(OWNER); await db.query(`select shop_respond($1, true)`, [pair]);
    await as(null); await db.query(`update tickets set called_at = now() - interval '11 minutes' where group_id = $1 and group_index > 1`, [pair]);
    await as(OWNER);
    for (const { id: t } of (await db.query<{ id: string }>(`select id from tickets where group_id = $1 order by group_index`, [pair])).rows) await db.query(`select shop_close_ticket($1, 'no_show')`, [t]);
    expect(await count(G)).toEqual({ n: 1 });
  }));

  it('two missed calls do not cancel an appointment before its time and grace', () => inside(async () => {
    const g = await book(A);
    await as(OWNER); await db.query(`select shop_respond($1, true)`, [g]);
    await as(null);
    const call = async (at: string) => {
      await db.query(`update tickets set status = 'called', grace_used = true, scheduled_at = ${at}, called_at = now() - interval '10 minutes', chair_id = $2 where group_id = $1`, [g, chair0]);
      await db.query(`update chairs set status = 'waiting', ticket_id = (select id from tickets where group_id = $1), grace_until = now() where id = $2`, [g, chair0]);
      await db.query(`select expire_grace($1, now())`, [chair0]);
      return (await one<{ s: string; n: number }>(`select t.status as s, p.no_shows as n from tickets t join profiles p on p.id = t.customer_id where t.group_id = $1`, [g]))!;
    };
    expect(await call(`now() - interval '5 minutes'`)).toEqual({ s: 'queued', n: 0 });
    expect(await call(`now() - interval '11 minutes'`)).toEqual({ s: 'no_show', n: 1 });
    // a second person of the same booking adds nothing
    await db.query(`update tickets set group_index = 1 where group_id = $1`, [g]);
    await db.query(`insert into tickets (shop_id, customer_id, group_id, group_index, name, services, price, duration_min, status, source, grace_used, scheduled_at)
      select shop_id, customer_id, group_id, 2, name, services, price, duration_min, 'called', source, true, scheduled_at from tickets where group_id = $1`, [g]);
    await db.query(`update chairs set status = 'waiting', ticket_id = (select id from tickets where group_id = $1 and group_index = 2), grace_until = now() where id = $2`, [g, chair0]);
    await db.query(`select expire_grace($1, now())`, [chair0]);
    expect(await one(`select count(*)::int as missed, max(p.no_shows) as n from tickets t join profiles p on p.id = t.customer_id where t.group_id = $1 and t.status = 'no_show'`, [g])).toEqual({ missed: 2, n: 1 });
  }));

  it('is for the team only, with a sane period', async () => {
    expect(await one(`select has_function_privilege('anon', 'admin_booking_quality(date,date,text,text)', 'execute') as a,
      has_function_privilege('authenticated', 'admin_booking_quality(date,date,text,text)', 'execute') as u,
      has_function_privilege('authenticated', 'booking_quality_rows(timestamptz,timestamptz,text,text)', 'execute') as rows,
      has_table_privilege('authenticated', 'booking_status_log', 'select') as t`)).toEqual({ a: false, u: true, rows: false, t: false });
    await as(C1);
    expect(await fails(`select admin_booking_quality(${CAIRO_TODAY}, ${CAIRO_TODAY})`)).toMatch(/مش مسموح/);
    await as(ADMIN);
    expect(await fails(`select admin_booking_quality(${CAIRO_TODAY}, ${CAIRO_TODAY} - 1)`)).toMatch(/المدة/);
    expect(await fails(`select admin_booking_quality(${CAIRO_TODAY} - 400, ${CAIRO_TODAY})`)).toMatch(/المدة/);
    expect((await report(`, 'no-such-place'`)).now.total).toBe(0);
  });
});

describe('a barber links a phone before opening or joining a shop (phone_before_shop, L05-09)', () => {
  const NOPHONE = '00000000-0000-0000-0000-0000000a1e91';
  const JOINER = '00000000-0000-0000-0000-0000000a1e92';
  it('refuses a shop and a chair without a linked phone, and allows them once one is linked', async () => {
    await db.query('insert into auth.users values ($1), ($2)', [NOPHONE, JOINER]);
    await db.query(`select set_config('test.no_default_phone', 'on', false)`);
    try {
      await as(NOPHONE);
      await one(`select ensure_profile('بلا رقم', null)`);
      expect(await one(`select has_linked_phone() as ok`)).toEqual({ ok: false });
      const err = await db.query(`select register_owner('بلا رقم', '01098100001', 'صالون بلا رقم', 'المعادي', 29.97, 31.26)`)
        .then(() => null, (e: { message: string; hint?: string }) => e);
      expect(err).toMatchObject({ hint: 'phone_required' });
      await db.query(`update profiles set phone = '01098100001' where id = $1`, [NOPHONE]);
      const id = (await one<{ id: string }>(`select register_owner('بلا رقم', '01098100001', 'صالون بلا رقم', 'المعادي', 29.97, 31.26) as id`))!.id;
      expect(id).toBeTruthy();
      // a worker taking a chair: by an update and by an insert
      await as(JOINER);
      await one(`select ensure_profile('عامل بلا رقم', null)`);
      await as(NOPHONE);
      const chair = (await one<{ id: string }>(`select id from chairs where shop_id = $1 limit 1`, [id]))!.id;
      expect(await fails(`update chairs set profile_id = $1 where id = $2`, [JOINER, chair])).toMatch(/اربط رقم موبايلك/);
      expect(await fails(`insert into chairs (shop_id, position, barber_name, profile_id) values ($1, 9, 'عامل', $2)`, [id, JOINER])).toMatch(/اربط رقم موبايلك/);
      await db.query(`update profiles set phone = '01098100002' where id = $1`, [JOINER]);
      await db.query(`update chairs set profile_id = $1 where id = $2`, [JOINER, chair]);
      expect(await one(`select profile_id = $1 as ok from chairs where id = $2`, [JOINER, chair])).toEqual({ ok: true });
      expect(await one(`select has_function_privilege('authenticated', 'has_linked_phone(uuid)', 'execute') as a,
        has_function_privilege('anon', 'has_linked_phone(uuid)', 'execute') as b`)).toEqual({ a: false, b: false });
    } finally {
      await db.query(`select set_config('test.no_default_phone', '', false)`);
    }
  });
});

describe('assisted sign-up: permission, consent, invite, duplicates, refusal (20261222141023_assisted_signup_handover.sql)', () => {
  const OWNER = '00000000-0000-0000-0000-0000000e4a61', OTHER = '00000000-0000-0000-0000-0000000e4a62', SALES = '00000000-0000-0000-0000-0000000e4a63';
  const asReal = async (uid: string | null) => { await as(uid); await db.query(`select set_config('request.jwt.claims', '', false)`); };
  const create = (o: { phone?: string; name?: string; consent?: string | null; confirm?: boolean; lat?: number; plan?: string | null } = {}) =>
    `select admin_shop_draft_create('عم رضا', '${o.phone ?? '01036611111'}', '${o.name ?? 'صالون رضا الجديد'}', (select id from eg_cities where governorate = 'cairo' and name = 'وسط البلد'),
      'شارع رضا', ${o.lat ?? 30.0771}, 31.2471, ${o.plan ? `'${o.plan}'` : 'null'}, '', ${o.consent === null ? 'null' : `'${o.consent ?? 'visit'}'`}, ${o.confirm ?? false}) as id`;
  const invite = async (id: string) => (await one<{ r: { token: string } }>('select admin_shop_draft_invite($1) as r', [id]))!.r.token;
  const openLink = async (token: string) => (await one<{ r: Record<string, unknown> }>('select shop_invite_open($1) as r', [token]))!.r;
  // a failed statement must not end the transaction
  const refused = async (sql: string, args: unknown[] = []) => { await db.query('savepoint s'); const m = await fails(sql, args); await db.query('rollback to s'); return m; };
  beforeEach(async () => {
    await db.query('begin');
    await db.query('insert into auth.users (id) values ($1), ($2), ($3)', [OWNER, OTHER, SALES]);
    await db.query(`insert into profiles (id, full_name, phone, phone_verified, role) values ($1, 'رضا', '01036611111', true, 'customer'),
      ($2, 'غيره', '01036622222', true, 'customer'), ($3, 'مندوب', '01036633333', true, 'admin')`, [OWNER, OTHER, SALES]);
    await as(ADMIN);
  });
  afterEach(async () => { await db.query('rollback'); await as(ADMIN); });

  it('a sales role with shops.assist saves shops without shops.edit; support cannot; it cannot pick a paid plan', async () => {
    const role = (await one<{ id: string }>("select admin_save_custom_role(null, 'مندوب مبيعات', array['shops.read', 'shops.assist']) as id"))!.id;
    await db.query("insert into platform_roles (user_id, role, custom_role_id) values ($1, 'custom', $2)", [SALES, role]);
    await asReal(SALES);
    expect(await one("select platform_can('shops.edit') as edit, is_admin() as broad")).toEqual({ edit: false, broad: false });
    expect(await refused(create({ plan: 'pro' }))).toMatch(/مش مسموح تختار باقة/);
    const id = (await one<{ id: string }>(create()))!.id;
    expect(await invite(id)).toMatch(/^[0-9a-f]{32}$/);
    await db.query("update platform_roles set role = 'support', custom_role_id = null where user_id = $1", [SALES]);
    for (const sql of [create({ phone: '01036644444' }), `select admin_shop_draft_invite('${id}')`, `select admin_shop_draft_cancel('${id}')`]) expect(await refused(sql)).toMatch(/مش مسموح/);
  });

  it('consent is required and stays on record', async () => {
    expect(await refused(create({ consent: null }))).toMatch(/موافقة/);
    expect(await refused(create({ consent: 'none' }))).toMatch(/موافقة/);
    const id = (await one<{ id: string }>(create()))!.id;
    expect(await one('select consent_via, consent_at is not null as at, created_by from shop_drafts where id = $1', [id])).toEqual({ consent_via: 'visit', at: true, created_by: ADMIN });
  });

  it('a number that runs a shop is refused; a look-alike nearby asks first; the same name far away does not', async () => {
    const first = (await one<{ id: string }>(create()))!.id;
    expect(await refused(create({ phone: '01036622222' }))).toMatch(/شبهه متسجل: صالون رضا الجديد/);
    expect(await refused(create({ phone: '01036622222', name: 'صالون رضا الجديد', lat: 30.0900 }))).toBeNull();
    await one(create({ phone: '01036622222', confirm: true }));
    await asReal(OWNER);
    await one('select claim_shop_draft($1) as s', [first]);
    await as(ADMIN);
    // confirming does not pass this one: only the owner adds a branch
    expect(await refused(create({ name: 'محل تاني خالص', lat: 30.2, confirm: true }))).toMatch(/عنده محل على احلقلي: صالون رضا الجديد/);
  });

  it('the invite tells little, ends, is replaced by a newer one and dies once the shop is taken', async () => {
    const id = (await one<{ id: string }>(create()))!.id;
    const token = await invite(id);
    expect(await one('select invite_hash = $2 as plain, invite_hash is not null as kept from shop_drafts where id = $1', [id, token])).toEqual({ plain: false, kept: true });
    expect((await one<{ n: number }>("select count(*)::int as n from platform_audit_log where target_id = $1 and coalesce(after::text, '') like '%' || $2 || '%'", [id, token]))!.n).toBe(0);
    await asReal(null);
    expect(await openLink(token)).toEqual({ state: 'open', shop_name: 'صالون رضا الجديد', phone_end: '11' });
    for (const bad of ['', 'x', '0'.repeat(32), id]) expect(await openLink(bad)).toEqual({ state: 'ended' });
    // holding the link is not enough: another verified number takes nothing
    await asReal(OTHER);
    expect(await refused('select claim_shop_draft($1)', [id])).toMatch(/مفيش محل مستنيك/);
    await as(ADMIN);
    expect((await one<{ o: boolean }>('select invite_opened_at is not null as o from shop_drafts where id = $1', [id]))!.o).toBe(true);
    expect(await refused('select admin_shop_draft_invite($1)', [id])).toMatch(/استنى دقيقة/);
    await db.query("update shop_drafts set invited_at = now() - interval '2 minutes' where id = $1", [id]);
    const newer = await invite(id);
    expect(await openLink(token)).toEqual({ state: 'ended' });
    expect((await openLink(newer)).state).toBe('open');
    await db.query("update shop_drafts set invite_expires_at = now() - interval '1 second' where id = $1", [id]);
    expect(await openLink(newer)).toEqual({ state: 'ended' });
    await db.query("update shop_drafts set invite_expires_at = now() + interval '1 day', invited_at = now() - interval '2 minutes', invite_count = 10 where id = $1", [id]);
    expect(await refused('select admin_shop_draft_invite($1)', [id])).toMatch(/دعوات/);
    await asReal(OWNER);
    await one('select claim_shop_draft($1) as s', [id]);
    expect(await openLink(newer)).toEqual({ state: 'ended' });
    await as(ADMIN);
    expect(await refused('select admin_shop_draft_invite($1)', [id])).toMatch(/بالفعل/);
  });

  it('only the holder of the number refuses the shop, and the team sees it', async () => {
    const id = (await one<{ id: string }>(create()))!.id;
    await asReal(OTHER);
    expect(await refused('select decline_shop_draft($1)', [id])).toMatch(/مفيش محل مستنيك/);
    await asReal(OWNER);
    await db.query('select decline_shop_draft($1)', [id]);
    expect(await refused('select claim_shop_draft($1)', [id])).toMatch(/مفيش محل مستنيك/);
    await as(ADMIN);
    const list = (await one<{ l: { id: string; state: string }[] }>('select admin_shop_drafts() as l'))!.l;
    expect(list.find((d) => d.id === id)?.state).toBe('declined');
  });

  it('counts assisted against all new shops, and a chosen plan is not a payment', async () => {
    type S = { shops: { all: number; assisted: number }; staff: { saved: number; invited: number; claimed: number; paying: number }[] };
    const read = async () => (await one<{ r: S }>('select admin_assisted_stats(30) as r'))!.r;
    const sum = (s: S) => s.staff.reduce((a, x) => ({ saved: a.saved + x.saved, invited: a.invited + x.invited, claimed: a.claimed + x.claimed, paying: a.paying + x.paying }), { saved: 0, invited: 0, claimed: 0, paying: 0 });
    const before = await read();
    const id = (await one<{ id: string }>(create({ plan: 'pro' })))!.id;
    await invite(id);
    await asReal(OWNER);
    await one('select claim_shop_draft($1) as s', [id]);
    await as(ADMIN);
    const after = await read();
    expect([after.shops.all - before.shops.all, after.shops.assisted - before.shops.assisted]).toEqual([1, 1]);
    const a = sum(before), b = sum(after);
    expect([b.saved - a.saved, b.invited - a.invited, b.claimed - a.claimed, b.paying - a.paying]).toEqual([1, 1, 1, 0]);
    expect(await refused('select admin_assisted_stats(0)')).toMatch(/الفترة/);
  });

  it('who may run what', async () => {
    const can = (fn: string) => one("select has_function_privilege('anon', $1, 'execute') as a, has_function_privilege('authenticated', $1, 'execute') as b", [fn]);
    for (const fn of ['admin_shop_draft_invite(uuid)', 'decline_shop_draft(uuid)', 'admin_assisted_stats(integer)']) expect(await can(fn)).toEqual({ a: false, b: true });
    expect(await can('shop_invite_open(text)')).toEqual({ a: true, b: true });
    await asReal(OWNER);
    expect(await refused('select admin_assisted_stats(30)')).toMatch(/مش مسموح/);
  });
});

describe('realtime publishes only what the app listens to (realtime_drop_unused_tables, L04-14)', () => {
  it('drops shops and chairs and keeps tickets, notifications and booking_chat_events', async () => {
    // PGlite has no supabase_realtime: make one like production's and replay the migration on it
    try {
      await db.exec(`create publication supabase_realtime for table shops, chairs, tickets, notifications, booking_chat_events`);
      await db.exec(fs.readFileSync(path.join(DIR, '20261222223833_realtime_drop_unused_tables.sql'), 'utf8'));
      expect((await db.query<{ t: string }>(`select tablename as t from pg_publication_tables where pubname = 'supabase_realtime' order by 1`)).rows.map((r) => r.t))
        .toEqual(['booking_chat_events', 'notifications', 'tickets']);
      await db.exec(fs.readFileSync(path.join(DIR, '20261222223833_realtime_drop_unused_tables.sql'), 'utf8'));   // safe to run again
    } finally {
      await db.exec(`drop publication if exists supabase_realtime`);
    }
  });
});

describe('the rules written in TypeScript match the database (L04-04)', () => {
  it('services, prices and lengths', async () => {
    const rows = (await db.query<{ key: string; name: string; d: number; p: number }>(
      'select key, name, duration_min as d, base_price as p from service_catalog where shop_id is null order by key')).rows;
    expect(rows).toEqual(Object.entries(SERVICES).map(([key, s]) => ({ key, name: s.name, d: s.durationMin, p: s.basePrice })).sort((a, b) => (a.key < b.key ? -1 : 1)));
  });

  it('people in one booking', async () => {
    const people = (n: number) => JSON.stringify(Array.from({ length: n }, () => ({ services: ['hair'] })));
    await as(C1);
    await db.exec('begin');
    try { expect(await fails('select book($1, $2::jsonb)', [shop, people(MAX_PEOPLE + 1)])).toMatch(/عدد الأفراد/); } finally { await db.exec('rollback'); }
    await db.exec('begin');
    try { expect(await fails('select book($1, $2::jsonb)', [shop, people(MAX_PEOPLE)]) ?? '').not.toMatch(/عدد الأفراد/); } finally { await db.exec('rollback'); }
  });

  it('team roles, custom permissions, and what each plan opens', async () => {
    expect((await one<{ p: string[] }>('select shop_custom_permissions() as p'))!.p).toEqual([...CUSTOM_PERMS]);
    const roles = (await one<{ d: string }>("select pg_get_constraintdef(oid) as d from pg_constraint where conname = 'chairs_role_check'"))!.d;
    expect([...roles.matchAll(/'(\w+)'::text/g)].map((m) => m[1]).filter((r) => r !== 'custom').filter((r, i, all) => all.indexOf(r) === i).sort()).toEqual([...TEAM_ROLES].sort());
    // the biggest plan opens every desk section: a feature renamed on one side would hide a section from everyone
    const f = (await one<{ f: string[] }>("select features as f from plans where key = 'chain'"))!.f;
    const all: DeskSection[] = ['requests', 'log', 'shop', 'stats', 'pos', 'queue', 'accounts', 'report', 'invoices', 'customers', 'services', 'products', 'drinks', 'custom'];
    expect(all.filter((k) => !deskAllows('system', 1, k, f))).toEqual([]);
  });
});

describe('the customer objects to a no-show (20261222221943_no_show_objections.sql, Booking Rules V4 2.3)', () => {
  const [A, B, SUPPORT] = [1, 2, 3].map((n) => `00000000-0000-0000-0000-0000000e5a7${n}`);
  const refused = async (sql: string, args: unknown[] = []) => { await db.query('savepoint s'); const m = await fails(sql, args); await db.query('rollback to s'); return m; };
  const book = async (who: string, members = '[["hair"]]') => { await as(who); return (await one<{ id: string }>(`select book($1, $2::jsonb)->>'request_id' as id`, [shop, members]))!.id; };
  const miss = async (who: string, members?: string) => {
    const id = await book(who, members);
    await as(OWNER);
    await db.query(`update tickets set status = 'no_show', called_at = now() - interval '11 minutes' where group_id = $1`, [id]);
    await db.query('update profiles set no_shows = no_shows + 1 where id = $1', [who]);
    return id;
  };
  const state = async (who: string, id: string) => { await as(who); return (await one<{ s: string | null }>('select my_no_show_objection($1) as s', [id]))!.s; };
  const paused = async () => (await one<{ p: boolean }>('select coalesce(no_show_pause_until($1) > now(), false) as p', [A]))!.p;
  const missedCount = async () => (await one<{ n: number }>('select no_shows as n from profiles where id = $1', [A]))!.n;
  beforeEach(async () => {
    await as(null); await db.exec('begin'); await clearQueue();
    await db.query(`update chairs set status = 'off' where shop_id = $1`, [shop]);
    await db.query(`update shops set is_open = true, auto_accept = false, grace_minutes = 10 where id = $1`, [shop]);
    for (const [i, who] of [A, B, SUPPORT].entries()) {
      await db.query('insert into auth.users (id) values ($1)', [who]);
      await as(who); await one(`select ensure_profile($1, $2)`, [`زبون ${i}`, `0129888790${i}`]);
    }
    await as(null); await db.query(`insert into platform_roles (user_id, role) values ($1, 'support')`, [SUPPORT]);
    await db.query(`update profiles set role = 'admin' where id = $1`, [SUPPORT]);
  });
  afterEach(async () => { await db.exec('rollback'); await as(null); });

  it('an open objection lifts the stop, a rejected one brings it back, an accepted one clears the count', async () => {
    const ids = [await miss(A), await miss(A), await miss(A)];
    expect(await paused()).toBe(true);
    expect(await state(A, ids[0])).toBe('can');
    await db.query(`select no_show_object($1, 'came')`, [ids[0]]);
    expect(await state(A, ids[0])).toBe('open');
    expect(await paused()).toBe(false);
    // a second tap changes nothing
    await db.query(`select no_show_object($1, 'closed')`, [ids[0]]);
    expect(await one('select reason from no_show_objections where booking_id = $1', [ids[0]])).toEqual({ reason: 'came' });

    await as(SUPPORT); await db.query('select admin_no_show_decide($1, false)', [ids[0]]);
    expect(await refused('select admin_no_show_decide($1, true)', [ids[0]])).toMatch(/اتراجع بالفعل/);
    expect(await paused()).toBe(true);
    expect(await missedCount()).toBe(3);
    expect(await state(A, ids[0])).toBe('rejected');
    // a rejected one cannot be opened again
    await db.query(`select no_show_object($1, 'came')`, [ids[0]]);
    expect(await state(A, ids[0])).toBe('rejected');

    await db.query(`select no_show_object($1, 'closed')`, [ids[1]]);
    await as(SUPPORT); await db.query('select admin_no_show_decide($1, true)', [ids[1]]);
    expect(await paused()).toBe(false);
    expect(await missedCount()).toBe(2);
    expect(await one(`select array_agg(title order by title) as t from notifications where user_id = $1 and title like 'اعتراضك%'`, [A])).toEqual({ t: ['اعتراضك اترفض', 'اعتراضك اتقبل'] });
    // the booking itself stays as the shop recorded it, and the decision is in the audit log
    expect(await one('select distinct status from tickets where group_id = $1', [ids[1]])).toEqual({ status: 'no_show' });
    expect(await one(`select actor from platform_audit_log where target_table = 'no_show_objections' and target_id = $1`, [ids[1]])).toEqual({ actor: SUPPORT });
  });

  it('early no-shows never stop anybody', async () => {
    for (let i = 0; i < 3; i++) await miss(A);
    expect(await paused()).toBe(true);
    await db.query(`update booking_status_log set early = true where to_status = 'no_show' and booking_id = (select group_id from tickets where customer_id = $1 limit 1)`, [A]);
    expect(await paused()).toBe(false);
  });

  it('a group is one objection and one on the count', async () => {
    await miss(A);
    const id = await miss(A, '[["hair"],["hair"],["hair"]]');
    expect(await missedCount()).toBe(2);
    expect(await paused()).toBe(false);
    await as(A); await db.query(`select no_show_object($1, 'came')`, [id]);
    await as(SUPPORT);
    const list = (await one<{ r: { open: number; items: Record<string, unknown>[] } }>('select admin_no_show_objections() as r'))!.r;
    expect(list.open).toBe(1);
    expect(list.items[0]).toMatchObject({ id, people: 3, reason: 'came', actor: 'shop', other_missed: 1, accepted: null });
    expect(JSON.stringify(list)).not.toContain('0129888790');
    await db.query('select admin_no_show_decide($1, true)', [id]);
    expect(await missedCount()).toBe(1);
  });

  it('only his own missed booking, within 14 days, with a known reason', async () => {
    const id = await miss(A), waiting = await book(A);
    expect(await state(B, id)).toBeNull();
    expect(await refused(`select no_show_object($1, 'came')`, [id])).toMatch(/مش مسجّل غياب/);
    await as(A);
    expect(await refused(`select no_show_object($1, 'came')`, [waiting])).toMatch(/مش مسجّل غياب/);
    expect(await refused(`select no_show_object($1, 'free text')`, [id])).toMatch(/اختار سبب/);
    await db.query(`update booking_status_log set at = now() - interval '15 days' where booking_id = $1`, [id]);
    expect(await state(A, id)).toBe('late');
    expect(await refused(`select no_show_object($1, 'came')`, [id])).toMatch(/14 يوم/);
  });

  it('who may see and decide; nobody decides his own', async () => {
    const id = await miss(SUPPORT);
    await as(SUPPORT); await db.query(`select no_show_object($1, 'came')`, [id]);
    expect(await refused('select admin_no_show_decide($1, true)', [id])).toMatch(/بنفسك/);
    for (const who of [B, OWNER]) {
      await as(who);
      expect(await refused('select admin_no_show_objections()')).toMatch(/مش مسموح/);
      expect(await refused('select admin_no_show_decide($1, true)', [id])).toMatch(/مش مسموح/);
    }
    const can = (fn: string) => one("select has_function_privilege('anon', $1, 'execute') as a, has_function_privilege('authenticated', $1, 'execute') as b", [fn]);
    for (const fn of ['my_no_show_objection(uuid)', 'no_show_object(uuid,text)', 'admin_no_show_objections()', 'admin_no_show_decide(uuid,boolean)']) expect(await can(fn)).toEqual({ a: false, b: true });
    expect(await can('my_missed_booking(uuid)')).toEqual({ a: false, b: false });
    expect(await one("select has_table_privilege('authenticated', 'no_show_objections', 'select') as t")).toEqual({ t: false });
  });

  it('the report counts objections by booking', async () => {
    type N = Record<string, number>;
    const read = async () => { await as(ADMIN); return (await one<{ r: { now: N } }>(`select admin_booking_quality(${CAIRO_TODAY}, ${CAIRO_TODAY}) as r`))!.r.now; };
    const before = await read();
    const id = await miss(A, '[["hair"],["hair"]]'); await miss(A);
    await as(A); await db.query(`select no_show_object($1, 'came')`, [id]);
    const after = await read();
    expect(['no_show', 'objected', 'objected_open', 'objected_accepted'].map((k) => after[k] - before[k])).toEqual([2, 1, 1, 0]);
  });
});

describe('welcome for a new shop owner: notification and WhatsApp queue (welcome_new_barber)', () => {
  const [NEW, OLD_TERMS] = [1, 2].map((n) => `00000000-0000-0000-0000-0000000e6b1${n}`);
  const open = async (who: string, name: string) => { await as(who); return (await one<{ id: string }>(`select register_owner('سيد علي', '', $1, 'وسط البلد', 30.05, 31.24, '', array['سيد'], '{}'::jsonb) as id`, [name]))!.id; };
  const claim = async () => (await one<{ r: { id: string }[] }>('select claim_shop_welcomes() as r'))!.r;
  beforeEach(async () => {
    await as(null); await db.exec('begin');
    await db.query('delete from shop_welcome_messages');
    await db.query('insert into auth.users (id) values ($1), ($2)', [NEW, OLD_TERMS]);
    await db.query(`insert into profiles (id, full_name, phone, phone_verified, role, terms_version) values
      ($1, 'سيد علي', '01036677771', true, 'customer', '2026-12'), ($2, 'سيد علي', '01036677772', true, 'customer', '2026-11')`, [NEW, OLD_TERMS]);
  });
  afterEach(async () => { await db.exec('rollback'); await as(ADMIN); });

  it('welcomes him once, for his first shop, and sends the WhatsApp once', async () => {
    const id = await open(NEW, 'صالون الترحيب');
    await db.query(`insert into shops (owner_id, name, slug, lat, lng, invite_code) values ($1, 'الفرع التاني', 's-welcome-2', 30.05, 31.24, 'WLCM22')`, [NEW]);
    const notes = await db.query<{ body: string; shop_id: string }>(`select body, shop_id from notifications where user_id = $1 and title = 'أهلًا بيك في احلقلي'`, [NEW]);
    expect(notes.rows).toEqual([{ body: expect.stringContaining('نورتنا يا سيد! محل «صالون الترحيب» اتسجل.'), shop_id: id }]);
    expect(await claim()).toEqual([{ id, phone: '+201036677771', name: 'سيد', shop: 'صالون الترحيب' }]);
    expect(await claim()).toEqual([]);
    await db.query(`update shop_welcome_messages set retry_at = now()`);
    expect(await claim()).toHaveLength(1);   // refused by BeOn: tried again
    await db.query('select finish_shop_welcome($1)', [id]);
    await db.query(`update shop_welcome_messages set retry_at = now()`);
    expect(await claim()).toEqual([]);
  });

  it('no WhatsApp without the new terms, with an unchecked phone, or a day later', async () => {
    await open(OLD_TERMS, 'صالون الشروط القديمة');
    expect(await claim()).toEqual([]);
    await open(NEW, 'صالون الترحيب');
    await db.query('update profiles set phone_verified = false where id = $1', [NEW]);
    expect(await claim()).toEqual([]);
    await db.query('update profiles set phone_verified = true where id = $1', [NEW]);
    await db.query(`update shop_welcome_messages set created_at = now() - interval '25 hours'`);
    expect(await claim()).toEqual([]);
  });

  it('browsers can neither read the queue nor claim from it', async () => {
    for (const role of ['anon', 'authenticated']) {
      expect(await one(`select has_table_privilege('${role}', 'shop_welcome_messages', 'select') as t, has_function_privilege('${role}', 'claim_shop_welcomes()', 'execute') as c,
        has_function_privilege('${role}', 'finish_shop_welcome(uuid)', 'execute') as f`)).toEqual({ t: false, c: false, f: false });
    }
  });
});

describe('days of use and the activity report (20261223142351_activity_days.sql, Booking Rules V4 3.3 and 3.4)', () => {
  const id = (n: number) => `00000000-0000-0000-0000-0000ac7d000${n}`;
  const [OLD, NEW, QUIET, BARBER] = [id(1), id(2), id(3), id(4)];
  type Active = { day: number; week: number; month: number } | null;
  type Report = { since: string | null; customers: Active; barbers: Active; quiet_customers: number | null;
    shops: { live: number; open: number; bookable: number; quiet_7: number | null; quiet_14: number | null };
    retention: { day: number; of: number; back: number }[]; journey: Record<string, number>; rebook: { of: number; back: number } };
  const report = async (from = 0, to = 0) => { await as(ADMIN); return (await one<{ r: Report }>(`select admin_activity(${CAIRO_TODAY} - $1::int, ${CAIRO_TODAY} - $2::int) as r`, [from, to]))!.r; };
  const used = (who: string, ago: number) => db.query(`insert into activity_days values ($1, ${CAIRO_TODAY} - $2::int) on conflict do nothing`, [who, ago]);
  const days = async (who: string) => (await one<{ n: number }>('select count(*)::int as n from activity_days where user_id = $1', [who]))!.n;
  const refused = async (sql: string) => { await db.exec('savepoint s'); const m = await fails(sql); await db.exec('rollback to s'); return m; };

  beforeEach(async () => {
    await as(null); await db.exec('begin'); await db.exec('delete from activity_days');
    for (const [who, role, joined] of [[OLD, 'customer', 40], [NEW, 'customer', 8], [QUIET, 'customer', 40], [BARBER, 'barber', 40]] as const) {
      await db.query('insert into auth.users(id) values ($1)', [who]);
      await db.query('insert into profiles(id) values ($1) on conflict do nothing', [who]);
      await db.query(`update profiles set role = $2, created_at = now() - make_interval(days => $3) where id = $1`, [who, role, joined]);
    }
  });
  afterEach(async () => { await db.exec('rollback'); await as(null); });

  it('one row a day for the caller only, and it goes with the account', async () => {
    await as(NEW); await db.query('select activity_ping()'); await db.query('select activity_ping()');
    expect(await days(NEW)).toBe(1);
    expect((await one<{ n: number }>('select count(*)::int as n from activity_days'))!.n).toBe(1);
    await as(null); expect(await refused('select activity_ping()')).toMatch(/تسجل دخول/);
    await as(NEW); await db.query('select delete_my_account()');
    expect(await days(NEW)).toBe(0);
    await as(NEW); expect(await refused('select activity_ping()')).toMatch(/اتمسح/);
  });

  it('without records the numbers are unknown, not zero', async () => {
    const r = await report();
    expect(r).toMatchObject({ since: null, customers: null, barbers: null, quiet_customers: null, shops: { quiet_7: null, quiet_14: null } });
    expect(r.retention.map((x) => x.of)).toEqual([0, 0, 0]);
    await used(NEW, 3);
    const three = await report();
    expect(three).toMatchObject({ customers: { day: 0, week: 1, month: 1 }, quiet_customers: null, shops: { quiet_7: null } });
    expect((await report(9, 4)).customers).toBeNull();
  });

  it('counts the last day, 7 and 30 days up to the end of the period, by account type', async () => {
    await used(OLD, 0); await used(OLD, 6); await used(NEW, 6); await used(QUIET, 7); await used(QUIET, 29); await used(BARBER, 30); await used(BARBER, 1);
    const r = await report();
    expect(r.customers).toEqual({ day: 1, week: 2, month: 3 });
    expect(r.barbers).toEqual({ day: 0, week: 1, month: 1 });
    expect((await report(6, 6)).customers).toEqual({ day: 2, week: 3, month: 3 });
    await db.query(`update profiles set phone = '+201599990901' where id = $1`, [OLD]);
    expect((await report()).customers).toEqual({ day: 0, week: 1, month: 2 });
  });

  it('quiet customers and shops need enough recorded days, and a worker counts for his shop', async () => {
    await used(BARBER, 31); await used(OLD, 29);
    const before = await report();
    expect(before.quiet_customers).toBeGreaterThanOrEqual(1);
    await used(QUIET, 2);
    expect((await report()).quiet_customers).toBe(before.quiet_customers! - 1);
    await db.query(`update shops set created_at = now() - interval '60 days', is_open = true where id = $1`, [shop]);
    const quiet = (await report()).shops;
    expect(quiet.quiet_14).toBeLessThanOrEqual(quiet.quiet_7!);
    expect(quiet.open).toBeLessThanOrEqual(quiet.live);
    await db.query('update chairs set profile_id = $1 where id = $2', [BARBER, chair0]);
    await used(BARBER, 10);
    expect((await report()).shops).toMatchObject({ quiet_7: quiet.quiet_7, quiet_14: quiet.quiet_14! - 1 });
    await used(BARBER, 0);
    expect((await report()).shops).toMatchObject({ quiet_7: quiet.quiet_7! - 1, quiet_14: quiet.quiet_14! - 1 });
  });

  it('retention counts only customers whose day has passed inside the records', async () => {
    await used(BARBER, 20); await used(NEW, 7);
    const get = async () => Object.fromEntries((await report(9, 5)).retention.map((x) => [x.day, [x.of, x.back]]));
    const a = await get();
    expect(a[1][1]).toBe(1); expect(a[7]).toEqual([a[1][0], 0]); expect(a[30]).toEqual([0, 0]);
    await used(NEW, 1);
    expect((await get())[7][1]).toBe(1);
    await db.query(`update profiles set created_at = now() - interval '7 days' where id = $1`, [NEW]);
    expect((await get())[7][0]).toBe(a[7][0] - 1);
  });

  it('the way from sign-up to a finished haircut, and who booked again', async () => {
    const before = await report(9, 5), base = await report(3, 0);
    const visit = (who: string, status: string, ago: number, group: string | null = null) => db.query(`insert into tickets(shop_id, customer_id, name, services, duration_min, price, status, source, created_at, group_id)
      values ($1, $2, 'x', array['hair'], 20, 80, $3, 'app', now() - make_interval(days => $4), $5)`, [shop, who, status, ago, group]);
    await visit(NEW, 'cancelled', 5);
    let r = await report(9, 5);
    expect([r.journey.booked - before.journey.booked, r.journey.finished - before.journey.finished]).toEqual([1, 0]);
    await visit(NEW, 'paid', 2, id(9)); await visit(NEW, 'paid', 2, id(9));
    r = await report(9, 5);
    expect(r.journey.finished - before.journey.finished).toBe(1);
    r = await report(3, 0);
    expect([r.rebook.of - base.rebook.of, r.rebook.back - base.rebook.back]).toEqual([1, 0]);
    await visit(NEW, 'requested', 1);
    r = await report(3, 0);
    expect([r.rebook.of - base.rebook.of, r.rebook.back - base.rebook.back]).toEqual([1, 1]);
  });

  it('only the platform team reads it, old days are deleted', async () => {
    await as(OWNER); expect(await refused(`select admin_activity(${CAIRO_TODAY}, ${CAIRO_TODAY})`)).toMatch(/مش مسموح/);
    await as(ADMIN); expect(await refused(`select admin_activity(${CAIRO_TODAY}, ${CAIRO_TODAY} + 1)`)).toMatch(/الفترة/);
    const can = (fn: string) => one("select has_function_privilege('anon', $1, 'execute') as a, has_function_privilege('authenticated', $1, 'execute') as b", [fn]);
    for (const fn of ['activity_ping()', 'admin_activity(date,date)']) expect(await can(fn)).toEqual({ a: false, b: true });
    expect(await can('activity_days_erase()')).toEqual({ a: false, b: false });
    expect(await one("select has_table_privilege('authenticated', 'activity_days', 'select, insert, update, delete') as t")).toEqual({ t: false });
    await used(OLD, 401); await used(OLD, 400);
    expect((await one<{ n: number }>(`select (housekeeping()->>'activity_days')::int as n`))!.n).toBe(1);
    expect(await days(OLD)).toBe(1);
  });
});

describe('sales leads and «do not contact» (V4 7.2, 20261223153842_shop_leads.sql)', () => {
  const L_OWNER = '00000000-0000-0000-0000-0000000e7001', SALES = '00000000-0000-0000-0000-0000000e7002';
  let leadShop = '';
  type Lead = { id: string; name: string; owner: string; phone: string | null; stage: string; shop_id: string | null; next_follow_up: string | null; owner_staff: string | null; source: string };
  type List = { counts: Record<string, number>; due: number; total: number; items: Lead[] };
  const list = async (args = 'null, null, false, null') => (await one<{ r: List }>(`select admin_leads(${args}) as r`))!.r;
  const lead = async (name: string) => (await list()).items.find((x) => x.name === name)!;
  const load = async (rows: object[], save = true, owner: string | null = null) =>
    (await one<{ r: { added: number; rows: { line: string; result: string }[] } }>(`select admin_leads_import($1::jsonb, 'زيارات الهرم', $2, $3) as r`, [JSON.stringify(rows), owner, save]))!.r;
  const results = (r: { rows: { result: string }[] }) => r.rows.map((x) => x.result);
  const note = (id: string, outcome: string | null, next: string | null = null) => db.query(`select admin_lead_note_add($1, 'call', $2, 'مكالمة', $3)`, [id, outcome, next]);

  beforeAll(async () => {
    await db.query('insert into auth.users values ($1), ($2)', [L_OWNER, SALES]);
    await as(L_OWNER);
    leadShop = (await one<{ id: string }>(
      `select register_owner('مالك متسجل', '01066777071', 'صالون متسجل', 'الهرم', 29.991, 31.151, '', array['مالك'], '{"hair":80}'::jsonb) as id`))!.id;
  });

  it('only staff who edit shops reach leads; helpers and tables are closed', async () => {
    await as(L_OWNER);
    for (const q of [`select admin_leads()`, `select admin_leads_import('[{}]', 'xx')`, `select admin_leads_assign(array[gen_random_uuid()], null)`,
      `select admin_lead_notes(gen_random_uuid())`, `select admin_lead_note_add(gen_random_uuid(), 'call', null, 'x')`, `select admin_do_not_contact(null, gen_random_uuid(), true)`])
      expect(await fails(q)).toMatch(/مش مسموح/);
    // support reads shops but not people who are not customers of ours
    await db.query(`insert into profiles (id, full_name, role) values ($1, 'دعم', 'admin') on conflict (id) do update set role = 'admin'`, [SALES]);
    await db.query(`insert into platform_roles (user_id, role) values ($1, 'support') on conflict (user_id) do update set role = 'support'`, [SALES]);
    await as(SALES);
    expect(await fails(`select admin_leads()`)).toMatch(/مش مسموح/);
    const can = async (role: string, f: string) => (await one<{ ok: boolean }>(`select has_function_privilege($1, $2, 'execute') as ok`, [role, f]))!.ok;
    for (const f of ['lead_phone(text)', 'lead_audit(text,text,text,jsonb)', 'lead_guard(uuid)']) expect(await can('authenticated', f)).toBe(false);
    for (const f of ['admin_leads(text,uuid,boolean,text)', 'admin_leads_import(jsonb,text,uuid,boolean)', 'admin_lead_notes(uuid)', 'admin_lead_note_add(uuid,text,text,text,date)',
      'admin_leads_assign(uuid[],uuid)', 'admin_do_not_contact(uuid,uuid,boolean)']) { expect(await can('authenticated', f)).toBe(true); expect(await can('anon', f)).toBe(false); }
    for (const tb of ['shop_leads', 'shop_lead_notes', 'do_not_contact']) expect(await one(`select has_table_privilege('authenticated', $1, 'select') as ok`, [tb])).toEqual({ ok: false });
  });

  it('reads a mobile however it was typed, and nothing else', async () => {
    for (const p of ['01066777072', '1066777072', '201066777072', '+20 106 677 7072', '00201066777072', '٠١٠٦٦٧٧٧٠٧٢', '1066777072.0'])
      expect(await one(`select lead_phone($1) as p`, [p])).toEqual({ p: '+201066777072' });
    for (const p of ['', null, '0233445566', '0106677707', '01066777072 / 01066777073', '01366777072']) expect(await one(`select lead_phone($1) as p`, [p])).toEqual({ p: null });
  });

  it('checks a file without saving, then adds only the new lines; a second import adds nothing', async () => {
    await as(ADMIN);
    const file = [{ line: 2, name: 'صالون أول', owner: 'محمد', phone: '1066777072', area: 'الهرم' }, { line: 3, name: 'نفس الرقم', phone: '01066777072' },
      { line: 4, name: 'صالون متسجل', phone: '01066777071' }, { line: 5, name: '', phone: '01066777073' }, { line: 6, name: 'صالون تاني', phone: '01066777073' },
      { line: 7, name: 'من غير رقم', phone: '' }, { line: 8, name: 'صالون تالت', phone: '01066777074' }];
    const expected = ['new', 'repeated', 'shop', 'bad_name', 'new', 'bad_phone', 'new'];
    const check = await load(file, false);
    expect(results(check)).toEqual(expected);
    expect(check.added).toBe(0);
    expect((await list()).total).toBe(0);
    const saved = await load(file, true, ADMIN);
    expect([saved.added, results(saved)]).toEqual([3, expected]);
    expect(await lead('صالون أول')).toMatchObject({ phone: '+201066777072', stage: 'new', owner_staff: ADMIN, source: 'زيارات الهرم' });
    const again = await load(file);
    expect([again.added, results(again)]).toEqual([0, ['lead', 'repeated', 'shop', 'bad_name', 'lead', 'bad_phone', 'lead']]);
    // the audit keeps the count, never a number
    const log = await db.query<{ after: object }>(`select after from platform_audit_log where target_table in ('shop_leads', 'shop_lead_notes', 'do_not_contact')`);
    expect(log.rows).toHaveLength(1);
    expect(JSON.stringify(log.rows)).not.toMatch(/66777/);
    expect(await fails(`select admin_leads_import('[]', 'زيارات')`)).toMatch(/500/);
    expect(await fails(`select admin_leads_import('[{"name":"صالون","phone":"01066777079"}]', ' ')`)).toMatch(/منين/);
    expect(await fails(`select admin_leads_import('[{"name":"صالون","phone":"01066777079"}]', 'زيارات', $1)`, [L_OWNER])).toMatch(/فريق الإدارة/);
  });

  it('the stage follows the notes; «no answer» does not undo an earlier answer; follow-up days and search work', async () => {
    await as(ADMIN);
    const { id } = await lead('صالون أول');
    await note(id, 'no_answer', '2099-01-01');
    expect(await lead('صالون أول')).toMatchObject({ stage: 'contacted', next_follow_up: '2099-01-01' });
    await note(id, 'interested', (await one<{ d: string }>(`select (now() at time zone 'Africa/Cairo')::date::text as d`))!.d);
    await db.query(`update shop_lead_notes set created_at = created_at - interval '1 hour' where lead_id = $1`, [id]);
    expect((await list('null, null, true, null')).items.map((x) => x.name)).toEqual(['صالون أول']);
    await note(id, 'no_answer');
    expect(await lead('صالون أول')).toMatchObject({ stage: 'interested', next_follow_up: null });
    await db.query(`update shop_lead_notes set created_at = created_at - interval '1 hour' where lead_id = $1`, [id]);
    await note(id, 'not_interested');
    expect((await lead('صالون أول')).stage).toBe('refused');
    expect(await fails(`select admin_lead_note_add($1, 'call', null, 'x', '2020-01-01')`, [id])).toMatch(/ميعاد/);
    expect(await fails(`select admin_lead_note_add($1, 'call', 'maybe', 'x')`, [id])).toMatch(/نتيجة/);
    expect((await one<{ n: { by: string }[] }>(`select admin_lead_notes($1) as n`, [id]))!.n).toHaveLength(4);
    expect((await list(`null, null, false, '01066777073'`)).items.map((x) => x.name)).toEqual(['صالون تاني']);
    expect((await list(`'new'`)).items).toHaveLength(2);
    const two = (await list(`'new'`)).items.map((x) => x.id);
    expect(await one(`select admin_leads_assign($1::uuid[], null) as n`, [two])).toEqual({ n: 2 });
    expect(await fails(`select admin_leads_assign($1::uuid[], $2)`, [two, L_OWNER])).toMatch(/فريق الإدارة/);
  });

  it('«do not contact» hides the number, clears the name, blocks notes and survives another import', async () => {
    await as(ADMIN);
    const { id } = await lead('صالون أول');
    await db.query(`select admin_do_not_contact($1, null, true)`, [id]);
    expect(await lead('صالون أول')).toMatchObject({ stage: 'dnc', phone: null, owner: '', next_follow_up: null });
    expect(await fails(`select admin_lead_note_add($1, 'call', null, 'x')`, [id])).toMatch(/ما نتواصلش/);
    expect(results(await load([{ line: 2, name: 'صالون أول', phone: '01066777072' }]))).toEqual(['dnc']);
    // the same for a registered shop: the CRM loses the number, and only the number
    const crm = async () => (await one<{ r: { items: { id: string; phone: string | null; dnc: boolean }[] } }>(`select admin_crm() as r`))!.r.items.find((x) => x.id === leadShop);
    expect(await crm()).toMatchObject({ phone: '01066777071', dnc: false });
    await db.query(`select admin_do_not_contact(null, $1, true)`, [leadShop]);
    expect(await crm()).toMatchObject({ phone: null, dnc: true });
    await db.query(`select admin_do_not_contact(null, $1, false)`, [leadShop]);
    expect(await crm()).toMatchObject({ phone: '01066777071', dnc: false });
    await db.query(`select admin_do_not_contact($1, null, false)`, [id]);
    expect((await lead('صالون أول')).phone).toBe('+201066777072');
    expect(await fails(`select admin_do_not_contact(null, null, true)`)).toMatch(/اختار المحل/);
  });

  it('a lead whose owner registers a shop shows that shop', async () => {
    await db.query(`update profiles set phone = '01066777074' where id = $1`, [L_OWNER]);
    await as(ADMIN);
    expect(await lead('صالون تالت')).toMatchObject({ stage: 'registered', shop_id: leadShop });
  });
});
