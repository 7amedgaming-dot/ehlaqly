import { createHmac } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * checkCode against a small in-memory stand-in for the otp_codes table. Each query yields to the event loop
 * before it runs (like a network round trip), so checks sent with Promise.all really interleave: all of them
 * read the row before any of them writes. An update applies its filters and patch in one step, like Postgres.
 */
type Row = Record<string, unknown>;
const db = { otp_codes: [] as Row[], rates: new Map<string, number>() };

class Query implements PromiseLike<{ data: unknown; error: null }> {
  private op: 'select' | 'update' = 'select';
  private patch: Row = {};
  private filters: ((r: Row) => boolean)[] = [];
  private single = false;
  private max = Infinity;
  private desc: string[] = [];
  constructor(private table: string) {}
  select() { return this; }
  update(p: Row) { this.op = 'update'; this.patch = p; return this; }
  eq(c: string, v: unknown) { this.filters.push((r) => r[c] === v); return this; }
  is(c: string, v: unknown) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  gte(c: string, v: string) { this.filters.push((r) => String(r[c]) >= v); return this; }
  order(c: string) { this.desc.push(c); return this; }
  limit(n: number) { this.max = n; return this; }
  maybeSingle() { this.single = true; return this; }
  private async run() {
    await new Promise((r) => setTimeout(r, 0));
    let rows = (db as unknown as Record<string, Row[]>)[this.table].filter((r) => this.filters.every((f) => f(r)));
    if (this.op === 'update') {
      for (const r of rows) Object.assign(r, this.patch);
      return { data: rows.map((r) => ({ id: r.id })), error: null };
    }
    rows = [...rows].sort((a, b) => {
      for (const col of this.desc) {
        const difference = String(b[col]).localeCompare(String(a[col]));
        if (difference) return difference;
      }
      return 0;
    });
    rows = rows.slice(0, this.max).map((r) => ({ ...r }));
    return { data: this.single ? rows[0] ?? null : rows, error: null };
  }
  then<A, B>(ok?: ((v: { data: unknown; error: null }) => A | PromiseLike<A>) | null, bad?: ((e: unknown) => B | PromiseLike<B>) | null) {
    return this.run().then(ok, bad);
  }
}

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({
    from: (t: string) => new Query(t),
    rpc: async (_name: string, a: { p_key: string; p_max: number }) => {
      const n = (db.rates.get(a.p_key) ?? 0) + 1;
      db.rates.set(a.p_key, n);
      return { data: n <= a.p_max, error: null };
    },
  }),
}));

const { checkCode, CHECKS_PER_15_MIN, TRIES_PER_DAY } = await import('./otp');
const { checkMailCode } = await import('./mail');

const PHONE = '+201000000001';
const SECRET = 'test-otp-secret';
const hashOf = (code: string, phone = PHONE) => createHmac('sha256', SECRET).update(`${phone}|reset|${code}`).digest('hex');
let n = 0;
function addCode(code: string, phone = PHONE, attempts = 0) {
  db.otp_codes.push({
    id: `c${++n}`, phone, purpose: 'reset', code_hash: hashOf(code, phone), attempts, consumed_at: null,
    created_at: new Date(Date.now() + n).toISOString(), expires_at: new Date(Date.now() + 600_000).toISOString(),
  });
}

const EMAIL = 'mail@fixture.test';
function addMailCode(code: string) {
  db.otp_codes.push({
    id: `c${++n}`, phone: null, email: EMAIL, purpose: 'email_signup', attempts: 0, consumed_at: null,
    code_hash: createHmac('sha256', SECRET).update(`|email_signup|${EMAIL}|${code}`).digest('hex'),
    created_at: new Date(Date.now() + n).toISOString(), expires_at: new Date(Date.now() + 600_000).toISOString(),
  });
}

const saved = { ...process.env };
beforeAll(() => {
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://fake.local';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'fake';
  process.env.OTP_SECRET = SECRET;
});
afterAll(() => { process.env = saved; });
beforeEach(() => { db.otp_codes = []; db.rates.clear(); });

describe('checkCode (S-01: tries taken atomically)', () => {
  it('accepts the right code once', async () => {
    addCode('123456');
    expect(await checkCode(PHONE, 'reset', '123456')).toBeNull();
    expect(await checkCode(PHONE, 'reset', '123456')).toBe('اطلب كود جديد.');
  });

  it('does not reopen a previously issued phone code once a newer code is used', async () => {
    addCode('111111');
    addCode('222222');
    expect(await checkCode(PHONE, 'reset', '222222')).toBeNull();
    expect(await checkCode(PHONE, 'reset', '111111')).toBe('اطلب كود جديد.');
  });

  it('parallel wrong guesses at one code: at most MAX_TRIES (5) are compared', async () => {
    addCode('123456');
    const guesses = Array.from({ length: 10 }, (_, i) => String(100000 + i));
    const answers = await Promise.all(guesses.map((g) => checkCode(PHONE, 'reset', g)));
    const compared = answers.filter((a) => a === 'الكود مش مظبوط.' || a === 'جربت كتير. اطلب كود جديد.').length;
    expect(compared).toBeLessThanOrEqual(5);
    // the stored count matches the guesses that were compared (no lost updates)
    expect(db.otp_codes[0].attempts).toBe(compared);
  });

  it('the right code hidden in a parallel burst: only one check takes the last try of the day', async () => {
    addCode('123456', PHONE, TRIES_PER_DAY - 1);
    const burst = ['000001', '000002', '000003', '123456'];
    const answers = await Promise.all(burst.map((g) => checkCode(PHONE, 'reset', g)));
    // only one check can take the last try; the 4 checks can't all be compared
    expect(answers.filter((a) => a === null).length + answers.filter((a) => a === 'الكود مش مظبوط.' || a === 'جربت كتير. اطلب كود جديد.').length).toBe(1);
    expect(db.otp_codes[0].attempts).toBe(TRIES_PER_DAY);
  });
});

describe('mail code checks', () => {
  const verify = (code: string) => checkMailCode(null, 'email_signup', code, EMAIL);

  it('reserves a single attempt when checks overlap and counts failures accurately', async () => {
    addMailCode('123456');
    await Promise.all(Array.from({ length: 5 }, () => verify('000000')));
    expect(db.otp_codes[0].attempts).toBe(1);
    for (let i = 0; i < 4; i++) await verify('000000');
    expect((await verify('123456')).error).toBeTruthy();
    expect(db.otp_codes[0].attempts).toBe(5);
  });

  it('does not reopen old mail codes after confirmation or reveal whether a challenge exists', async () => {
    const missing = await verify('111111');
    addMailCode('111111');
    addMailCode('222222');
    expect(await verify('111111')).toEqual(missing);
    expect(await verify('222222')).toEqual({ email: EMAIL, error: null });
    expect(await verify('222222')).toEqual(missing);
    expect(await verify('111111')).toEqual(missing);
  });
});

describe('checkCode limits (S-02, S-03)', () => {
  it(`refuses after ${CHECKS_PER_15_MIN} checks per phone in 15 minutes, whatever the route`, async () => {
    for (let i = 0; i < CHECKS_PER_15_MIN; i++) {
      addCode('123456');
      expect(await checkCode(PHONE, 'reset', '999999')).not.toMatch(/محاولات كتير/);
    }
    addCode('123456');
    expect(await checkCode(PHONE, 'reset', '123456')).toMatch(/محاولات كتير/);
  });

  it(`a new code does not reset the daily budget of ${TRIES_PER_DAY} tries`, async () => {
    addCode('111111', PHONE, TRIES_PER_DAY);   // today's tries used on an older code
    addCode('123456');
    expect(await checkCode(PHONE, 'reset', '123456')).toMatch(/النهارده/);
  });

  it(`after ${TRIES_PER_DAY} wrong tries in a day even the right code is refused, and a new code doesn't help`, async () => {
    addCode('123456');
    for (let i = 0; i < TRIES_PER_DAY; i++) expect(await checkCode(PHONE, 'reset', '000000')).not.toBeNull();
    expect(await checkCode(PHONE, 'reset', '123456')).toMatch(/النهارده/);
    addCode('654321');
    expect(await checkCode(PHONE, 'reset', '654321')).toMatch(/النهارده/);
  });

  it('another phone is not affected', async () => {
    addCode('111111', PHONE, TRIES_PER_DAY);
    addCode('654321', '+201000000002');
    expect(await checkCode('+201000000002', 'reset', '654321')).toBeNull();
  });
});
