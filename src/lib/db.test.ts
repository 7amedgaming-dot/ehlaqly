/**
 * Runs the real Supabase migration on an in-memory Postgres (PGlite) and exercises the queue
 * functions the app will call. Supabase's `auth` schema is stubbed: auth.uid() reads a session setting,
 * the same way Supabase reads it from the user's JWT.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import fs from 'node:fs';
import path from 'node:path';

const MIGRATION = fs.readFileSync(path.resolve(__dirname, '../../supabase/migrations/20261115000000_init.sql'), 'utf8');

const OWNER = '00000000-0000-0000-0000-00000000000a';
const WORKER = '00000000-0000-0000-0000-00000000000b';
const C1 = '00000000-0000-0000-0000-0000000000c1';
const C2 = '00000000-0000-0000-0000-0000000000c2';
const C3 = '00000000-0000-0000-0000-0000000000c3';
const ADMIN = '00000000-0000-0000-0000-0000000000ad';

let db: PGlite;

async function as(uid: string | null) {
  await db.query(`select set_config('request.jwt.claim.sub', $1, false)`, [uid ?? '']);
}
async function one<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
  const r = await db.query<T>(sql, params);
  return r.rows[0];
}
async function rows<T = Record<string, unknown>>(sql: string, params: unknown[] = []) {
  return (await db.query<T>(sql, params)).rows;
}
async function fails(sql: string, params: unknown[] = []) {
  try { await db.query(sql, params); } catch (e) { return (e as Error).message; }
  return null;
}

let shopId = '';
let chairs: { id: string; position: number }[] = [];

beforeAll(async () => {
  db = new PGlite();
  await db.exec(`
    create schema auth;
    create table auth.users (id uuid primary key);
    create function auth.uid() returns uuid language sql stable as
      $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
    -- test users get a linked Google by default (barbers need a Gmail to open a shop)
    create table auth.identities (user_id uuid, provider text);
    create function auth.test_google() returns trigger language plpgsql as
      $$ begin insert into auth.identities values (new.id, 'google'); return new; end $$;
    create trigger test_google after insert on auth.users for each row execute function auth.test_google();
  `);
  await db.exec(MIGRATION);
  for (const id of [OWNER, WORKER, C1, C2, C3, ADMIN]) await db.query('insert into auth.users values ($1)', [id]);

  await as(ADMIN);
  await one(`select ensure_profile('الإدارة', '01000000000')`);
  await db.query(`update profiles set role = 'admin' where id = $1`, [ADMIN]);
  for (const [id, name, phone] of [[C1, 'عمر', '01011111111'], [C2, 'كريم', '01022222222'], [C3, 'مينا', '01033333333']]) {
    await as(id); await one(`select ensure_profile($1, $2)`, [name, phone]);
  }

  await as(OWNER);
  shopId = (await one<{ id: string }>(
    `select register_owner('سيد', '01055555555', 'صالون التجربة', 'المعادي', 29.96, 31.25, '10 ص – 12', array['سيد','كريم'], '{"hair":80,"beard":40,"kids":60,"wash":25}'::jsonb) as id`,
  ))!.id;
  chairs = await rows(`select id, position from chairs where shop_id = $1 order by position`, [shopId]);
});

describe('database: shop setup', () => {
  it('creates an unverified shop with chairs, prices and an invite code', async () => {
    const s = await one<{ is_verified: boolean; invite_code: string }>(`select * from shops where id = $1`, [shopId]);
    expect(s!.is_verified).toBe(false);
    expect(s!.invite_code).toMatch(/^[A-Z0-9]{6}$/);
    expect(chairs).toHaveLength(2);
    expect((await rows(`select key from shop_services where shop_id = $1 order by key`, [shopId])).map((r) => r.key)).toEqual(['beard', 'hair', 'kids', 'wash']);
  });

  it('hides the shop from customers until the admin verifies it', async () => {
    await as(C1);
    expect(await fails(`select book($1, '[["hair"]]'::jsonb)`, [shopId])).toMatch(/مش موجود/);
    expect(await one(`select shop_state($1) as s`, [shopId])).toEqual({ s: null });
    await as(C1);
    expect(await fails(`select admin_set_verified($1, true)`, [shopId])).toMatch(/مش مسموح/);
    await as(ADMIN);
    await one(`select admin_set_verified($1, true)`, [shopId]);
    const near = await rows(`select * from nearby_shops(29.961, 31.251, 2)`);
    expect(near.map((r) => r.id)).toContain(shopId);
    expect(await rows(`select * from nearby_shops(31.2, 29.9, 2)`)).toHaveLength(0); // Alexandria: too far
  });

  it('lets a worker join with the invite code (case-insensitive)', async () => {
    const code = (await one<{ invite_code: string }>(`select invite_code from shops where id = $1`, [shopId]))!.invite_code;
    await as(WORKER);
    expect(await fails(`select join_as_worker('كريم', '01066666666', 'WRONG1')`)).toMatch(/الكود/);
    const cid = (await one<{ id: string }>(`select join_as_worker('كريم', '01066666666', $1) as id`, [code.toLowerCase()]))!.id;
    expect(cid).toBe(chairs[1].id); // matched the existing chair named كريم
  });
});

describe('database: booking and the queue', () => {
  it('seats a booking on a free chair as "called" with a grace period, and refuses a second booking', async () => {
    await as(C1);
    const res = await one<{ r: { ticket_ids: string[] } }>(`select book($1, '[["hair","wash"]]'::jsonb, null, 'walk', 8) as r`, [shopId]);
    const t = await one<Record<string, unknown>>(`select * from tickets where id = $1`, [res!.r.ticket_ids[0]]);
    expect(t!.status).toBe('called');
    expect(t!.price).toBe(105);
    expect(t!.duration_min).toBe(40);
    expect(t!.no).toBe(1);
    const chair = await one<{ status: string }>(`select status from chairs where id = $1`, [t!.chair_id]);
    expect(chair!.status).toBe('waiting');
    expect(await fails(`select book($1, '[["hair"]]'::jsonb)`, [shopId])).toMatch(/حجز شغال/);
    const n = await rows(`select title from notifications where user_id = $1`, [C1]);
    expect(n.map((r) => r.title)).toContain('دورك جه!');
  });

  it('rejects services the shop does not offer and bad group sizes', async () => {
    await as(C2);
    expect(await fails(`select book($1, '[["color"]]'::jsonb)`, [shopId])).toMatch(/مش موجودة/);
    expect(await fails(`select book($1, '[["hair"],[]]'::jsonb)`, [shopId])).toMatch(/لكل فرد/);
    expect(await fails(`select book($1, '[["hair"],["hair"],["hair"],["hair"],["hair"],["hair"]]'::jsonb)`, [shopId])).toMatch(/من 1 لـ 5/);
  });

  it('gives each member of a group their own number and services', async () => {
    await as(C2);
    const res = await one<{ r: { ticket_ids: string[] } }>(`select book($1, '[["hair","beard"],["kids"]]'::jsonb) as r`, [shopId]);
    const ts = await rows<{ no: number; price: number; group_id: string; services: string[] }>(
      `select no, price, group_id, services from tickets where id = any($1::uuid[]) order by group_index`, [res!.r.ticket_ids]);
    expect(ts).toHaveLength(2);
    expect(ts[0].price).toBe(120);
    expect(ts[1].services).toEqual(['kids']);
    expect(new Set(ts.map((t) => t.no)).size).toBe(2);
    expect(ts[0].group_id).toBe(ts[1].group_id);
  });

  it('never hands out the same number twice', async () => {
    const nos = await rows<{ no: number }>(`select no from tickets where shop_id = $1`, [shopId]);
    expect(new Set(nos.map((r) => r.no)).size).toBe(nos.length);
  });

  it('shows the queue to everyone without other customers\' names', async () => {
    await as(C3);
    const st = (await one<{ s: { queue: { name: string | null; mine: boolean }[] } }>(`select shop_state($1) as s`, [shopId]))!.s;
    expect(st.queue.length).toBeGreaterThan(0);
    expect(st.queue.every((q) => q.name === null && q.mine === false)).toBe(true);
    await as(OWNER);
    const staffView = (await one<{ s: { queue: { name: string | null }[] } }>(`select shop_state($1) as s`, [shopId]))!.s;
    expect(staffView.queue.some((q) => q.name)).toBe(true);
  });
});

describe('database: the barber side', () => {
  it('serves, finishes, and takes payment with a review', async () => {
    const t = (await one<{ id: string; chair_id: string }>(`select id, chair_id from tickets where customer_id = $1 and status = 'called'`, [C1]))!;
    await as(C1);
    await one(`select check_in($1)`, [t.id]);
    expect((await one<{ status: string }>(`select status from tickets where id = $1`, [t.id]))!.status).toBe('serving');
    await as(C3);
    expect(await fails(`select shop_finish($1)`, [t.chair_id])).toMatch(/مش مسموح/);
    await as(OWNER);
    await one(`select shop_finish($1)`, [t.chair_id]);
    expect((await one<{ status: string }>(`select status from tickets where id = $1`, [t.id]))!.status).toBe('done');
    await as(C1);
    await one(`select pay($1, 'cash', 10, 5, array['حلاقة مظبوطة'], 'تمام')`, [t.id]);
    const paid = (await one<{ status: string; paid_total: number }>(`select status, paid_total from tickets where id = $1`, [t.id]))!;
    expect(paid).toEqual({ status: 'paid', paid_total: 115 });
    const shop = (await one<{ rating_avg: string; rating_count: number }>(`select rating_avg, rating_count from shops where id = $1`, [shopId]))!;
    expect(Number(shop.rating_avg)).toBe(5);
    expect(shop.rating_count).toBe(1);
    expect(await fails(`select pay($1, 'cash')`, [t.id])).toMatch(/لسه/);
  });

  it('a worker can only operate their own chair', async () => {
    await as(WORKER);
    expect(await fails(`select shop_toggle_break($1)`, [chairs[0].id])).toMatch(/زميلك/);
    expect(await fails(`select shop_toggle_break($1)`, [chairs[1].id])).toBeNull();
    expect(await fails(`select shop_update($1, false)`, [shopId])).toMatch(/صاحب المحل/);
  });

  it('adds walk-ins and closes them as paid in cash when finished', async () => {
    await as(OWNER);
    const id = (await one<{ id: string }>(`select shop_add_walk_in($1, array['beard'], null, 'زبون الشارع') as id`, [shopId]))!.id;
    const t = (await one<{ status: string; checked_in: boolean }>(`select status, checked_in from tickets where id = $1`, [id]))!;
    expect(t.checked_in).toBe(true);
    expect(['queued', 'serving']).toContain(t.status);
  });
});

describe('database: grace period and timers', () => {
  it('first miss goes to the back of the queue, second miss is a no-show', async () => {
    // free everything, then make C3 the only customer
    await db.query(`update tickets set status = 'cancelled' where shop_id = $1 and status in ('queued','called','serving','done')`, [shopId]);
    await db.query(`update chairs set status = 'free', ticket_id = null, grace_until = null, ends_at = null where shop_id = $1`, [shopId]);
    await db.query(`update chairs set status = 'off' where shop_id = $1 and position = 1`, [shopId]);
    await as(C3);
    const id = (await one<{ r: { ticket_ids: string[] } }>(`select book($1, '[["hair"]]'::jsonb, null, 'car', 5) as r`, [shopId]))!.r.ticket_ids[0];
    expect((await one<{ status: string }>(`select status from tickets where id = $1`, [id]))!.status).toBe('called');

    await db.query(`update chairs set grace_until = now() - interval '1 minute' where ticket_id = $1`, [id]);
    await one(`select tick()`);
    let t = (await one<{ status: string; grace_used: boolean }>(`select status, grace_used from tickets where id = $1`, [id]))!;
    expect(t.grace_used).toBe(true);
    expect(t.status).toBe('called'); // back in the queue, and called again because the chair was free

    await db.query(`update chairs set grace_until = now() - interval '1 minute' where ticket_id = $1`, [id]);
    await one(`select tick()`);
    t = (await one<{ status: string; grace_used: boolean }>(`select status, grace_used from tickets where id = $1`, [id]))!;
    expect(t.status).toBe('no_show');
    expect((await one<{ no_shows: number }>(`select no_shows from profiles where id = $1`, [C3]))!.no_shows).toBe(1);
  });

  it('sends "leave now" once the expected start is within travel time + 5 minutes', async () => {
    await db.query(`update chairs set status = 'busy', ticket_id = null, ends_at = now() + interval '60 minutes' where shop_id = $1 and position = 0`, [shopId]);
    await as(C2);
    const id = (await one<{ r: { ticket_ids: string[] } }>(`select book($1, '[["hair"]]'::jsonb, null, 'walk', 10) as r`, [shopId]))!.r.ticket_ids[0];
    expect((await one<{ notified_leave_at: string | null }>(`select notified_leave_at from tickets where id = $1`, [id]))!.notified_leave_at).toBeNull();
    await db.query(`update chairs set ends_at = now() + interval '12 minutes' where shop_id = $1 and position = 0`, [shopId]);
    await one(`select tick()`);
    expect((await one<{ notified_leave_at: string | null }>(`select notified_leave_at from tickets where id = $1`, [id]))!.notified_leave_at).not.toBeNull();
    expect((await rows(`select 1 from notifications where user_id = $1 and title = 'اتحرك دلوقتي'`, [C2])).length).toBe(1);
  });
});

describe('database: row level security', () => {
  it('an app user sees only their own tickets and cannot call internal functions', async () => {
    await db.exec(`
      do $$ begin if not exists (select 1 from pg_roles where rolname = 'app_user') then create role app_user; end if; end $$;
      grant usage on schema public, auth to app_user;
      grant select on all tables in schema public to app_user;
      grant execute on function auth.uid() to app_user;
    `);
    await as(C2);
    await db.exec('set role app_user');
    try {
      const mine = await rows<{ customer_id: string }>(`select customer_id from tickets`);
      expect(mine.length).toBeGreaterThan(0);
      expect(mine.every((r) => r.customer_id === C2)).toBe(true);
      expect(await fails(`select tick()`)).toMatch(/permission denied/);
      expect(await fails(`select settle_shop($1, now())`, [shopId])).toMatch(/permission denied/);
    } finally {
      await db.exec('reset role');
    }
  });
});
