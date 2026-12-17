/**
 * The data part of 20261212000148_referral_rewards_and_promo_codes.sql: old-rule data is made with the
 * migrations before it, then the migration runs and must keep what shops already earned.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';

const DIR = path.resolve(__dirname, '../../supabase/migrations');
const TARGET = '20261212000148_referral_rewards_and_promo_codes.sql';
// The V2 move of existing shops refuses a pending order on the old pro (made here on purpose); db.billing.test.ts covers it.
const MOVE = '20261217211307_subscription_v2_tier_discounts_move_existing_shops.sql';
const ALL = fs.readdirSync(DIR).filter((f) => f.endsWith('.sql') && !f.includes('cron_and_lock') && f !== MOVE).sort();
const BEFORE = ALL.filter((f) => f < TARGET);

const OWNER = '00000000-0000-0000-0000-00000000e001';
const OWNER2 = '00000000-0000-0000-0000-00000000e002';
const ADMIN = '00000000-0000-0000-0000-00000000e0ad';
const CUST = Array.from({ length: 4 }, (_, i) => `00000000-0000-0000-0000-00000000e1${String(i).padStart(2, '0')}`);

let db: PGlite;
let shop = '';
let shop2 = '';
const as = (uid: string | null) => db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
async function one<T = Record<string, unknown>>(sql: string, params: unknown[] = []) { return (await db.query<T>(sql, params)).rows[0]; }

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create role anon; create role authenticated; create role service_role; create schema auth;
    create table auth.users (id uuid primary key, is_anonymous boolean not null default false, created_at timestamptz default now());
    create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    create table auth.identities (user_id uuid, provider text);
    create function auth.test_google() returns trigger language plpgsql as $$ begin insert into auth.identities values (new.id, 'google'); return new; end $$;
    create trigger test_google after insert on auth.users for each row execute function auth.test_google();
  `);
  for (const f of BEFORE) await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));

  // ---- data under the old rules
  for (const id of [OWNER, OWNER2, ADMIN, ...CUST]) await db.query('insert into auth.users (id) values ($1)', [id]);
  await as(ADMIN); await one(`select ensure_profile('الإدارة', '01000000009')`);
  await db.query(`update profiles set role = 'admin' where id = $1`, [ADMIN]);
  await as(OWNER);
  shop = (await one<{ id: string }>(`select register_owner('سيد', '01055500001', 'صالون قديم', 'المعادي', 29.96, 31.25, '', array['سيد'], '{"hair":80}'::jsonb) as id`))!.id;
  await as(OWNER2);
  shop2 = (await one<{ id: string }>(`select register_owner('علي', '01055500002', 'صالون مدعو', 'المعادي', 29.97, 31.26, '', array['علي'], '{"hair":80}'::jsonb) as id`))!.id;
  await as(ADMIN);
  for (const id of [shop, shop2]) await db.query(`select admin_set_verified($1, true)`, [id]);
  // 3 customers counted under the 10 % rule, 1 joined but never visited
  for (const [i, id] of CUST.entries()) {
    await as(id); await one(`select ensure_profile('زبون', $1)`, [`0105550010${i}`]);
    await one(`select referral_claim($1)`, [shop]);
    if (i < 3) {
      await db.query(`update profiles set phone_verified = true where id = $1`, [id]);
      await db.query(`insert into tickets (shop_id, customer_id, no, name, source, services, duration_min, price, status, queue_pos, requested_at)
                      values ($1, $2, 0, 'زبون', 'app', array['hair'], 30, 80, 'done', 0, now())`, [shop, id]);
    }
  }
  // the shop spent one 10 % credit on a paid order
  await db.query(`insert into invoices (shop_id, plan, cycle, usd, egp_per_usd, rate_date, egp, status, ref_credits)
                  values ($1, 'pro', 'month', 9, 50, now(), 450, 'paid', 1)`, [shop]);
  // a shared code used by two shops, an unused code without expiry
  await db.query(`insert into coupons (code, pct, max_uses) values ('MH50', 50, 100), ('NEW20', 20, null)`);
  await db.query(`insert into invoices (shop_id, plan, cycle, usd, egp_per_usd, rate_date, egp, status, coupon, coupon_pct)
                  values ($1, 'pro', 'month', 5, 50, now(), 250, 'paid', 'MH50', 50), ($2, 'pro', 'month', 5, 50, now(), 250, 'pending', 'MH50', 50)`, [shop, shop2]);
  // a shop that typed an invite code and hasn't paid yet (shop2 has only a pending order)
  await db.query(`update shops set referred_by = $1 where id = $2`, [shop, shop2]);

  await db.exec(fs.readFileSync(path.join(DIR, TARGET), 'utf8'));
  for (const f of ALL.filter((f) => f > TARGET)) await db.exec(fs.readFileSync(path.join(DIR, f), 'utf8'));
}, 60_000);

describe('data migration (20261212000136)', () => {
  it('keeps the 10 % credits a shop earned and has not used; those customers never count again', async () => {
    expect(await one(`select count(*)::int as n from referrals where shop_id = $1 and legacy`, [shop])).toEqual({ n: 3 });
    expect(await one(`select referral_available($1) as n`, [shop])).toEqual({ n: 2 });   // 3 earned − 1 used
    expect(await one(`select count(*)::int as n from referrals where shop_id = $1 and not legacy and counted_at is not null`, [shop])).toEqual({ n: 0 });
    await as(OWNER);
    const r = (await one<{ r: { next_pct: number; counted: number; toward: number } }>(`select shop_referrals($1) as r`, [shop]))!.r;
    expect(r).toMatchObject({ next_pct: 20, counted: 0, toward: 0 });
  });

  it('the customer who had not visited yet counts towards a free month once they do', async () => {
    await db.query(`update profiles set phone_verified = true where id = $1`, [CUST[3]]);
    await db.query(`insert into tickets (shop_id, customer_id, no, name, source, services, duration_min, price, status, queue_pos, requested_at)
                    values ($1, $2, 0, 'زبون', 'app', array['hair'], 30, 80, 'done', 0, now())`, [shop, CUST[3]]);
    expect(await one(`select legacy, counted_at is not null as counted from referrals where customer_id = $1`, [CUST[3]])).toEqual({ legacy: false, counted: true });
    expect(await one(`select referral_available($1) as n`, [shop])).toEqual({ n: 2 });
  });

  it('every code becomes one-use with an expiry; a code already used by two shops keeps those orders but is spent', async () => {
    const rows = (await db.query<{ code: string; max_uses: number; legacy_max_uses: number | null; has_expiry: boolean }>(
      `select code, max_uses, legacy_max_uses, expires_at > now() + interval '29 days' as has_expiry from coupons order by code`)).rows;
    expect(rows).toEqual([
      { code: 'MH50', max_uses: 1, legacy_max_uses: 100, has_expiry: true },
      { code: 'NEW20', max_uses: 1, legacy_max_uses: null, has_expiry: true },
    ]);
    expect(await one(`select count(*)::int as n from invoices where coupon = 'MH50' and status in ('pending', 'paid')`)).toEqual({ n: 2 });
    await as(OWNER2);
    expect(await db.query(`select coupon_check($1, 'MH50')`, [shop2]).then(() => 'ok', (e: Error) => e.message)).toMatch(/قبل كده/);
    expect((await one<{ c: { pct: number } }>(`select coupon_check($1, 'NEW20') as c`, [shop2]))!.c.pct).toBe(20);
  });

  it('a shop that typed an invite code before the change keeps its promised free month', async () => {
    expect(await one(`select referral_invitee_months as m from shops where id = $1`, [shop2])).toEqual({ m: 1 });
    expect(await one(`select referral_invitee_months() as m`)).toEqual({ m: 0 });
  });
});
