import { createHmac } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * checkCode against a small in-memory stand-in for the otp_codes table. Each query yields to the event loop
 * before it runs (like a network round trip), so checks sent with Promise.all really interleave: all of them
 * read the row before any of them writes. An update applies its filters and patch in one step, like Postgres.
 */
type Row = Record<string, unknown>;
const db = { otp_codes: [] as Row[], rates: new Map<string, number>() };

class Query implements PromiseLike<{ data: unknown; error: null }> {
  private op: 'select' | 'update' | 'insert' = 'select';
  private patch: Row = {};
  private filters: ((r: Row) => boolean)[] = [];
  private single = false;
  private max = Infinity;
  private desc: string[] = [];
  constructor(private table: string) {}
  select() { return this; }
  insert(r: Row) { this.op = 'insert'; this.patch = r; return this; }
  update(p: Row) { this.op = 'update'; this.patch = p; return this; }
  eq(c: string, v: unknown) { this.filters.push((r) => r[c] === v); return this; }
  in(c: string, v: unknown[]) { this.filters.push((r) => v.includes(r[c])); return this; }
  is(c: string, v: unknown) { this.filters.push((r) => (r[c] ?? null) === v); return this; }
  gte(c: string, v: string) { this.filters.push((r) => String(r[c]) >= v); return this; }
  order(c: string) { this.desc.push(c); return this; }
  limit(n: number) { this.max = n; return this; }
  maybeSingle() { this.single = true; return this; }
  private async run() {
    await new Promise((r) => setTimeout(r, 0));
    if (this.op === 'insert') { (db as unknown as Record<string, Row[]>)[this.table].push({ created_at: new Date().toISOString(), ...this.patch }); return { data: null, error: null }; }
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

const { checkCode, issueCode, CHECKS_PER_15_MIN, TRIES_PER_DAY, TRIES_PER_PHONE_DAY, otpCountryOk, otpGlobalDaily } = await import('./otp');
const IP = '203.0.113.1';
const { checkMailCode, issueMailCode } = await import('./mail');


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
    expect(await checkCode(PHONE, 'reset', '123456', IP)).toBeNull();
    expect(await checkCode(PHONE, 'reset', '123456', IP)).toBe('اطلب كود جديد.');
  });

  it('does not reopen a previously issued phone code once a newer code is used', async () => {
    addCode('111111');
    addCode('222222');
    expect(await checkCode(PHONE, 'reset', '222222', IP)).toBeNull();
    expect(await checkCode(PHONE, 'reset', '111111', IP)).toBe('اطلب كود جديد.');
  });

  it('parallel wrong guesses at one code: at most MAX_TRIES (5) are compared', async () => {
    addCode('123456');
    const guesses = Array.from({ length: 10 }, (_, i) => String(100000 + i));
    const answers = await Promise.all(guesses.map((g) => checkCode(PHONE, 'reset', g, IP)));
    const compared = answers.filter((a) => a === 'الكود مش مظبوط.' || a === 'جربت كتير. اطلب كود جديد.').length;
    expect(compared).toBeLessThanOrEqual(5);
    // the stored count matches the guesses that were compared (no lost updates)
    expect(db.otp_codes[0].attempts).toBe(compared);
  });

  it('the right code hidden in a parallel burst: only one check takes the last try of the day', async () => {
    addCode('123456', PHONE, TRIES_PER_DAY - 1);
    const burst = ['000001', '000002', '000003', '123456'];
    const answers = await Promise.all(burst.map((g) => checkCode(PHONE, 'reset', g, IP)));
    // only one check can take the last try; the 4 checks can't all be compared
    expect(answers.filter((a) => a === null).length + answers.filter((a) => a === 'الكود مش مظبوط.' || a === 'جربت كتير. اطلب كود جديد.').length).toBe(1);
    expect(db.otp_codes[0].attempts).toBe(TRIES_PER_DAY);
  });
});

describe('mail code checks', () => {
  // a new IP per check, so these tests see the code row's own limits, not the daily cap per address and IP
  let ipn = 0;
  const verify = (code: string) => checkMailCode(null, 'email_signup', code, `203.0.113.${++ipn}`, EMAIL);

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

  it('the same daily cap as phone codes: ${TRIES_PER_DAY} tries per address and IP (refactor PR 6)', async () => {
    addMailCode('123456');
    for (let i = 0; i < TRIES_PER_DAY; i++) await checkMailCode(null, 'email_signup', '000000', IP, EMAIL);
    expect((await checkMailCode(null, 'email_signup', '123456', IP, EMAIL)).error).toMatch(/النهارده/);
  });
});

describe('checkCode limits (S-02, S-03)', () => {
  it(`refuses after ${CHECKS_PER_15_MIN} checks per phone in 15 minutes, whatever the route`, async () => {
    for (let i = 0; i < CHECKS_PER_15_MIN; i++) {
      addCode('123456');
      expect(await checkCode(PHONE, 'reset', '999999', IP)).not.toMatch(/محاولات كتير/);
    }
    addCode('123456');
    expect(await checkCode(PHONE, 'reset', '123456', IP)).toMatch(/محاولات كتير/);
  });

  it(`a new code does not reset the number's daily budget of ${TRIES_PER_PHONE_DAY} tries over every IP`, async () => {
    addCode('111111', PHONE, TRIES_PER_PHONE_DAY);   // today's tries used on an older code
    addCode('123456');
    expect(await checkCode(PHONE, 'reset', '123456', IP)).toMatch(/النهارده/);
  });

  it(`after ${TRIES_PER_DAY} wrong tries in a day even the right code is refused, and a new code doesn't help`, async () => {
    addCode('123456');
    for (let i = 0; i < TRIES_PER_DAY; i++) expect(await checkCode(PHONE, 'reset', '000000', IP)).not.toBeNull();
    expect(await checkCode(PHONE, 'reset', '123456', IP)).toMatch(/النهارده/);
    addCode('654321');
    expect(await checkCode(PHONE, 'reset', '654321', IP)).toMatch(/النهارده/);
  });

  it('another phone is not affected', async () => {
    addCode('111111', PHONE, TRIES_PER_PHONE_DAY);
    addCode('654321', '+201000000002');
    expect(await checkCode('+201000000002', 'reset', '654321', IP)).toBeNull();
  });

  it('tries are counted per phone AND IP: a stranger elsewhere cannot lock the owner out for the day (refactor PR 6)', async () => {
    addCode('123456');
    for (let i = 0; i < TRIES_PER_DAY; i++) expect(await checkCode(PHONE, 'reset', '000000', '198.51.100.7')).not.toBeNull();
    expect(await checkCode(PHONE, 'reset', '000000', '198.51.100.7')).toMatch(/النهارده/);
    addCode('654321');
    expect(await checkCode(PHONE, 'reset', '654321', IP)).toBeNull();
  });
});

describe('who gets paid codes (refactor PR 6)', () => {
  it('stops sending once the whole site reached its daily total', async () => {
    db.rates.set('otp-global', otpGlobalDaily());
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await issueCode(PHONE, 'reset', IP)).toMatchObject({ status: 503 });
    expect(db.otp_codes).toEqual([]);
  });

  it('marks a code the sender refused, so the admin sees it as not sent (V4 3.8)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const refused = vi.fn(async () => new Response('{}', { status: 500 }));
    vi.stubGlobal('fetch', refused);
    for (const [k, v] of Object.entries({ PHONE_CHECK: 'beon', BEON_API_KEY: 'test', BEON_CHANNEL_ID: '1', OTP_SECRET: SECRET })) vi.stubEnv(k, v);
    try {
      expect(await issueCode(PHONE, 'reset', IP)).toMatchObject({ status: 502 });
      expect(refused).toHaveBeenCalledTimes(1);
      expect(db.otp_codes).toHaveLength(1);
      expect(db.otp_codes[0].failed_at).toEqual(expect.any(String));
    } finally { vi.unstubAllGlobals(); vi.unstubAllEnvs(); }
  });

  it('refuses a number outside the served countries before anything else', async () => {
    expect(await issueCode('+966500000000', 'reset', IP)).toMatchObject({ status: 400 });
    expect(db.rates.size).toBe(0);
  });

  it('only Egyptian numbers by default; OTP_COUNTRIES widens it', () => {
    expect(otpCountryOk('+201000000001')).toBe(true);
    expect(otpCountryOk('+966500000000')).toBe(false);
    process.env.OTP_COUNTRIES = '20,966';
    expect(otpCountryOk('+966500000000')).toBe(true);
    delete process.env.OTP_COUNTRIES;
  });
});

describe('codes asked for at the same moment', () => {
  const sent = vi.fn(async () => new Response('{}', { status: 200 }));
  beforeEach(() => {
    sent.mockClear();
    vi.stubGlobal('fetch', sent);
    for (const [k, v] of Object.entries({ PHONE_CHECK: 'beon', BEON_API_KEY: 'test', BEON_CHANNEL_ID: '1', RESEND_API_KEY: 'test' })) vi.stubEnv(k, v);
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });
  const burst = <T,>(k: number, f: (i: number) => Promise<T>) => Promise.all(Array.from({ length: k }, (_, i) => f(i)));

  it('one number gets one paid message, not one per request', async () => {
    const answers = await burst(20, () => issueCode(PHONE, 'signup', IP));
    expect(sent).toHaveBeenCalledTimes(1);
    expect(answers.filter((a) => a.status === 429)).toHaveLength(19);
  });

  it('one address gets at most 8 messages in 15 minutes, over any numbers, and e-mails count too', async () => {
    await burst(6, (i) => issueCode(`+20100000010${i}`, 'signup', IP));
    await burst(20, (i) => issueMailCode(null, `person${i}@fixture.test`, 'email_signup', IP));
    expect(sent).toHaveBeenCalledTimes(8);
  });

  it('one mailbox gets one e-mail', async () => {
    await burst(20, (i) => issueMailCode(null, EMAIL, 'email_signup', `198.51.100.${i}`));
    expect(sent).toHaveBeenCalledTimes(1);
  });
});
