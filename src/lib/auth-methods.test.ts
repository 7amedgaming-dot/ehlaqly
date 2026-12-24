/**
 * Ways in: the phone-check switch, SMS requests, and the sign-in / sign-up /
 * linking routes with the database and Supabase Auth replaced by fakes.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { phoneCheck } from './server/phone-check';
import { smsProvider, smsRequest } from './server/sms';

describe('phone check switch', () => {
  it('is off unless PHONE_CHECK names a known mode; WhatsApp is never on by itself', () => {
    expect(phoneCheck({})).toBe('off');
    expect(phoneCheck({ PHONE_CHECK: 'SMS' })).toBe('sms');
    expect(phoneCheck({ PHONE_CHECK: 'whatsapp' })).toBe('whatsapp');
    expect(phoneCheck({ PHONE_CHECK: 'wa-reverse' })).toBe('wa-reverse');
    expect(phoneCheck({ PHONE_CHECK: 'yes' })).toBe('off');
    expect(phoneCheck({ WHATSAPP_TOKEN: 'x', WHATSAPP_PHONE_NUMBER_ID: 'y', WHATSAPP_TEMPLATE: 'z', OTP_SECRET: 's' })).toBe('off');
  });
});

describe('SMS providers', () => {
  it('needs the provider name and all its keys', () => {
    expect(smsProvider({})).toBeNull();
    expect(smsProvider({ SMS_PROVIDER: 'twilio', TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 't' })).toBeNull();
    expect(smsProvider({ SMS_PROVIDER: 'twilio', TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 't', TWILIO_FROM: 'Ehlaqly' })).toBe('twilio');
    expect(smsProvider({ SMS_PROVIDER: 'infobip', INFOBIP_BASE_URL: 'x.api.infobip.com', INFOBIP_API_KEY: 'k', INFOBIP_FROM: 'Ehlaqly' })).toBe('infobip');
    expect(smsRequest('+201001234567', 'hi', {})).toBeNull();
  });

  it('builds the Twilio and Infobip requests', () => {
    const t = smsRequest('+201001234567', 'كود', { SMS_PROVIDER: 'twilio', TWILIO_ACCOUNT_SID: 'AC1', TWILIO_AUTH_TOKEN: 't', TWILIO_MESSAGING_SERVICE_SID: 'MG1' })!;
    expect(t.url).toBe('https://api.twilio.com/2010-04-01/Accounts/AC1/Messages.json');
    const form = new URLSearchParams(String(t.init.body));
    expect(form.get('To')).toBe('+201001234567');
    expect(form.get('MessagingServiceSid')).toBe('MG1');
    expect(form.get('From')).toBeNull();
    expect((t.init.headers as Record<string, string>).Authorization).toBe('Basic ' + Buffer.from('AC1:t').toString('base64'));
    const i = smsRequest('+201001234567', 'كود', { SMS_PROVIDER: 'infobip', INFOBIP_BASE_URL: 'https://x.api.infobip.com/', INFOBIP_API_KEY: 'k', INFOBIP_FROM: 'Ehlaqly' })!;
    expect(i.url).toBe('https://x.api.infobip.com/sms/2/text/advanced');
    expect(JSON.parse(String(i.init.body)).messages[0].destinations[0].to).toBe('201001234567');
  });
});

// ---- routes, with fakes ----
const fake = vi.hoisted(() => ({
  after: [] as (() => Promise<void>)[],
  owner: null as string | null,
  holder: null as { id: string; guest: boolean } | null,
  emails: {} as Record<string, string>,
  unfinished: new Set<string>(),
  grant: vi.fn(),
  cleared: [] as string[],
  me: null as { id: string; email: string | null; anonymous?: boolean } | null,
  mePhone: null as string | null,
  profileUpdate: vi.fn(),
  issue: vi.fn(),
  check: vi.fn(),
  otpOn: true,
  recovery: null as string | null,
  setPw: vi.fn(),
  mailIssue: vi.fn(),
  mailCheck: vi.fn(),
  mailDeliver: vi.fn(),
  profile: undefined as boolean | undefined,
  profileError: null as { message: string } | null,
  authUser: null as null | { id: string; created_at: string; identities: { provider: string }[]; email_confirmed_at?: string | null; user_metadata?: Record<string, unknown> },
  userUpdate: vi.fn(),
  userCreate: vi.fn(),
  deleted: [] as string[],
  linkedEmail: {} as Record<string, string>,
}));

vi.mock('next/server', async original => ({
  ...(await original<typeof import('next/server')>()),
  after: (job: () => Promise<void>) => { fake.after.push(job); },
}));

vi.mock('@/lib/server/mail', async (orig) => ({
  ...(await orig<typeof import('@/lib/server/mail')>()),
  mailOn: () => true,
  userFromRequest: async () => fake.me?.email?.endsWith('@phone.ehlaqly.app') && fake.mePhone ? { id: fake.me.id, phone: fake.mePhone } : null,
  issueMailCode: (...a: unknown[]) => fake.mailIssue(...a),
  checkMailCode: (...a: unknown[]) => fake.mailCheck(...a),
  deliver: (...a: unknown[]) => fake.mailDeliver(...a),
}));
vi.mock('@/lib/server/accounts', () => ({
  recoveryEmailFor: async () => fake.recovery,
  setPasswordAndSignIn: (...a: unknown[]) => fake.setPw(...a),
  phoneOwner: async () => fake.owner,
  emailOwner: async (e: string) => Object.entries(fake.emails).find(([, v]) => v === e)?.[0] ?? null,
  signInEmailOf: async (uid: string) => fake.emails[uid] ?? null,
  loginOwner: async (e: string) => Object.entries(fake.emails).find(([, v]) => v === e)?.[0] ?? fake.linkedEmail[e] ?? null,
  clearUnfinished: async (uid: string) => { if (!fake.unfinished.has(uid)) return false; fake.cleared.push(uid); return true; },
  mergeGuests: async () => {},
  verifiedHolder: async () => fake.holder,
  passwordGrant: (...a: unknown[]) => fake.grant(...a),
  passwordToken: (url: string) => fetch(`${url}/auth/v1/token?grant_type=password`),
  requestUser: async () => fake.me,
  tokenHeaders: { 'Cache-Control': 'no-store' },
}));
vi.mock('@/lib/server/otp', () => ({
  allow: async () => true,
  devEcho: () => false,
  clientIp: () => 'test',
  otpOn: () => fake.otpOn,
  codeChannel: () => 'sms',
  issueCode: (...a: unknown[]) => fake.issue(...a),
  checkCode: (...a: unknown[]) => fake.check(...a),
  admin: () => ({
    auth: { admin: {
      getUserById: async () => ({ data: { user: fake.authUser } }),
      deleteUser: async (id: string) => { fake.deleted.push(id); return { error: null }; },
      updateUserById: async (id: string, v: unknown) => { fake.userUpdate(id, v); return { data: { user: fake.authUser }, error: null }; },
      createUser: async (v: unknown) => { fake.userCreate(v); return { data: { user: { id: 'u-made' } }, error: null }; },
    } },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: (fake.profile ?? !!fake.me) && fake.me ? { id: fake.me.id, phone: fake.mePhone } : null, error: fake.profileError }) }) }),
      update: (v: unknown) => ({ eq: async () => { fake.profileUpdate(v); return { error: null }; } }),
    }),
  }),
}));

const req = (body: unknown, headers: Record<string, string> = {}) =>
  new Request('http://x/api', { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });

beforeEach(() => {
  fake.after.length = 0;
  fake.owner = null; fake.holder = null; fake.emails = {}; fake.unfinished = new Set(); fake.cleared = []; fake.me = null; fake.otpOn = true;
  fake.grant.mockReset(); fake.profileUpdate.mockReset(); fake.issue.mockReset(); fake.check.mockReset();
  fake.recovery = null; fake.setPw.mockReset(); fake.mailIssue.mockReset(); fake.mailCheck.mockReset(); fake.mailDeliver.mockReset();
  fake.profile = undefined; fake.profileError = null; fake.authUser = null; fake.mePhone = null; fake.deleted = []; fake.linkedEmail = {};
  fake.userUpdate.mockReset(); fake.userCreate.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe('POST /api/signin', () => {
  it('phone account: signs in with the phone alias; wrong password says nothing about the number', async () => {
    const { POST } = await import('@/app/api/signin/route');
    fake.grant.mockResolvedValueOnce({ access_token: 'a', refresh_token: 'r' });
    const ok = await POST(req({ phone: '+201001234567', password: 'secret12' }));
    expect(ok.status).toBe(200);
    expect(fake.grant).toHaveBeenLastCalledWith('201001234567@phone.ehlaqly.app', 'secret12', expect.any(String));
    fake.grant.mockResolvedValueOnce('wrong');
    const bad = await POST(req({ phone: '+201001234567', password: 'nope00' }));
    expect(bad.status).toBe(400);
    expect((await bad.json()).error).toBe('الرقم أو كلمة السر مش مظبوطين. لو أول مرة تدخل، اعمل حساب جديد الأول.');
  });

  it('a phone linked to a Google / e-mail account signs in to that account', async () => {
    const { POST } = await import('@/app/api/signin/route');
    fake.owner = 'u-google'; fake.emails = { 'u-google': 'someone@gmail.com' };
    fake.grant.mockResolvedValueOnce({ access_token: 'a', refresh_token: 'r' });
    await POST(req({ phone: '+201001234567', password: 'secret12' }));
    expect(fake.grant).toHaveBeenLastCalledWith('someone@gmail.com', 'secret12', expect.any(String));
  });

  it('e-mail: an unconfirmed address is told to confirm; phone aliases cannot be typed as e-mails', async () => {
    const { POST } = await import('@/app/api/signin/route');
    fake.grant.mockResolvedValueOnce('unconfirmed');
    const r = await POST(req({ email: 'New@Gmail.com', password: 'secret12' }));
    expect(r.status).toBe(403);
    expect((await r.json()).unconfirmed).toBe(true);
    expect(fake.grant).toHaveBeenLastCalledWith('new@gmail.com', 'secret12', expect.any(String));
    const alias = await POST(req({ email: '201001234567@phone.ehlaqly.app', password: 'secret12' }));
    expect(alias.status).toBe(400);
  });

  it('an e-mail linked in «حسابي» signs in to the phone account with its password', async () => {
    const { POST } = await import('@/app/api/signin/route');
    fake.emails = { p1: '201001234567@phone.ehlaqly.app' };
    fake.linkedEmail = { 'sayed@gmail.com': 'p1' };
    fake.grant.mockResolvedValueOnce({ access_token: 'a', refresh_token: 'r' });
    expect((await POST(req({ email: 'Sayed@gmail.com', password: 'secret12' }))).status).toBe(200);
    expect(fake.grant).toHaveBeenLastCalledWith('201001234567@phone.ehlaqly.app', 'secret12', expect.any(String));
  });
});

describe('POST /api/account (phone sign-up)', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://sb.test');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service');
    fake.otpOn = false;
  });

  it('one account per number: refuses a number another account owns, without making a user', async () => {
    const { POST } = await import('@/app/api/account/route');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    fake.owner = 'u-existing';
    const r = await POST(req({ name: 'سيد', phone: '+201001234567', password: 'secret12', role: 'customer', accept: true }) as never);
    expect(r.status).toBe(409);
    expect((await r.json()).exists).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('clears a sign-up for this number that someone else started and never finished, then makes the account', async () => {
    const { POST } = await import('@/app/api/account/route');
    fake.owner = 'u-squat'; fake.unfinished.add('u-squat');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (u) => {
      const s = String(u);
      if (s.endsWith('/auth/v1/admin/users')) return new Response(JSON.stringify({ id: 'u-new' }), { status: 200 });
      if (s.includes('/auth/v1/token')) return new Response(JSON.stringify({ access_token: 'a', refresh_token: 'r' }), { status: 200 });
      return new Response('{}', { status: 200 });
    });
    const r = await POST(req({ name: 'سيد', phone: '+201001234567', password: 'secret12', role: 'customer', accept: true }) as never);
    expect(r.status).toBe(200);
    expect(fake.cleared).toEqual(['u-squat']);
    fetchSpy.mockRestore();
  });

  it('a public sign-up only ever asks for customer or barber, never admin', async () => {
    const { POST } = await import('@/app/api/account/route');
    let sent: { user_metadata?: { role?: string } } = {};
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (u, init) => {
      const s = String(u);
      if (s.endsWith('/auth/v1/admin/users')) { sent = JSON.parse(String(init?.body)); return new Response(JSON.stringify({ id: 'u-new' }), { status: 200 }); }
      if (s.includes('/auth/v1/token')) return new Response(JSON.stringify({ access_token: 'a', refresh_token: 'r' }), { status: 200 });
      return new Response('{}', { status: 200 });
    });
    await POST(req({ name: 'سيد', phone: '+201001234567', password: 'secret12', role: 'admin', accept: true }) as never);
    expect(sent.user_metadata?.role).toBe('customer');
    fetchSpy.mockRestore();
  });
});

describe('POST /api/phone/link', () => {
  it('needs a signed-in account; codes off → the number is saved NOT confirmed; a phone account has its number', async () => {
    const { POST } = await import('@/app/api/phone/link/route');
    expect((await POST(req({ phone: '+201001234567' }))).status).toBe(401);
    fake.me = { id: 'u1', email: 'a@gmail.com' }; fake.otpOn = false;
    const r = await POST(req({ phone: '+201001234567' }));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ linked: true, verified: false, phone: '01001234567' });
    expect(fake.profileUpdate).toHaveBeenCalledWith({ phone: '01001234567', phone_verified: false });
    expect(fake.issue).not.toHaveBeenCalled();
    fake.me = { id: 'u3', email: '201009999999@phone.ehlaqly.app' };
    expect((await POST(req({ phone: '+201001234567' }))).status).toBe(409);
  });

  it("never takes a number that belongs to another account (no merging)", async () => {
    const { POST } = await import('@/app/api/phone/link/route');
    fake.me = { id: 'u1', email: 'a@gmail.com' }; fake.owner = 'u2';
    fake.check.mockResolvedValueOnce(null);
    const r = await POST(req({ phone: '+201001234567', code: '123456' }));
    expect(r.status).toBe(409);
    expect(fake.check).toHaveBeenCalledWith('+201001234567', 'link', '123456', expect.any(String));
    expect(fake.profileUpdate).not.toHaveBeenCalled();
  });

  it('returns the same initiation reply and invalid-code response for a taken or free phone', async () => {
    const { POST } = await import('@/app/api/phone/link/route');
    fake.me = { id: 'u1', email: 'a@gmail.com' };
    fake.issue.mockResolvedValue({ error: null, status: 200 });
    fake.check.mockResolvedValueOnce('اطلب كود جديد.').mockResolvedValueOnce('الكود مش مظبوط.');
    const results = [];
    for (const owner of ['u2', null]) {
      fake.owner = owner;
      const start = await POST(req({ phone: '+201001234567' }));
      const confirm = await POST(req({ phone: '+201001234567', code: '000000' }));
      results.push([start.status, start.headers.get('cache-control'), await start.json(), confirm.status, await confirm.json()]);
      await fake.after.shift()!();
    }
    expect(results[0]).toEqual(results[1]);
    expect(fake.issue).toHaveBeenCalledTimes(1);
  });

  it('sends a code, then saves the number as verified only with the right code', async () => {
    const { POST } = await import('@/app/api/phone/link/route');
    fake.me = { id: 'u1', email: 'a@gmail.com' };
    fake.issue.mockResolvedValueOnce({ error: null, status: 200 });
    expect((await POST(req({ phone: '+201001234567' }))).status).toBe(200);
    expect(fake.issue).not.toHaveBeenCalled();
    await fake.after.shift()!();
    expect(fake.issue).toHaveBeenCalledWith('+201001234567', 'link', 'test');
    fake.check.mockResolvedValueOnce('الكود مش مظبوط.');
    expect((await POST(req({ phone: '+201001234567', code: '000000' }))).status).toBe(400);
    expect(fake.profileUpdate).not.toHaveBeenCalled();
    fake.check.mockResolvedValueOnce(null);
    const ok = await POST(req({ phone: '+201001234567', code: '123456' }));
    expect(ok.status).toBe(200);
    expect(fake.profileUpdate).toHaveBeenCalledWith({ phone: '01001234567', phone_verified: true });
  });

  it('a quick-entry guest confirms only the number it entered, with a code', async () => {
    const { POST } = await import('@/app/api/phone/link/route');
    fake.me = { id: 'g1', email: null, anonymous: true }; fake.mePhone = '01001234567';
    expect((await POST(req({ phone: '+201009999999' }))).status).toBe(409);   // another number
    expect(fake.issue).not.toHaveBeenCalled();
    fake.issue.mockResolvedValueOnce({ error: null, status: 200 });
    expect((await POST(req({ phone: '+201001234567' }))).status).toBe(200);
    expect(fake.issue).toHaveBeenCalledWith('+201001234567', 'link', 'test');
    fake.check.mockResolvedValueOnce('الكود مش مظبوط.');
    expect((await POST(req({ phone: '+201001234567', code: '000000' }))).status).toBe(400);
    expect(fake.profileUpdate).not.toHaveBeenCalled();
    fake.check.mockResolvedValueOnce(null);
    expect((await POST(req({ phone: '+201001234567', code: '123456' }))).status).toBe(200);
    expect(fake.profileUpdate).toHaveBeenCalledWith({ phone_verified: true });
  });

  it('a guest whose number has a real account is sent to sign in, only after the code', async () => {
    const { POST } = await import('@/app/api/phone/link/route');
    fake.me = { id: 'g1', email: null, anonymous: true }; fake.mePhone = '01001234567'; fake.owner = 'u9';
    fake.issue.mockResolvedValueOnce({ error: null, status: 200 });
    expect((await POST(req({ phone: '+201001234567' }))).status).toBe(200);    // same answer as a free number
    fake.check.mockResolvedValueOnce(null);
    const r = await POST(req({ phone: '+201001234567', code: '123456' }));
    expect(r.status).toBe(409);
    expect(await r.json()).toMatchObject({ exists: true });
    expect(fake.profileUpdate).not.toHaveBeenCalled();
    fake.owner = null; fake.holder = { id: 'u8', guest: false };              // proven on a Google account
    fake.check.mockResolvedValueOnce(null);
    expect((await POST(req({ phone: '+201001234567', code: '123456' }))).status).toBe(409);
    fake.holder = { id: 'g0', guest: true };                                   // another device's guest: merged
    fake.check.mockResolvedValueOnce(null);
    expect((await POST(req({ phone: '+201001234567', code: '123456' }))).status).toBe(200);
  });
});

describe('POST /api/email/start', () => {
  it('sends the same private response for a taken or free recovery address', async () => {
    const { POST } = await import('@/app/api/email/start/route');
    fake.me = { id: 'u1', email: '201001234567@phone.ehlaqly.app' };
    fake.mePhone = '+201001234567';
    fake.mailIssue.mockResolvedValue({ error: null, status: 200 });
    const responses = [];
    for (const taken of [true, false]) {
      fake.linkedEmail = taken ? { 'same@gmail.com': 'u2' } : {};
      const response = await POST(req({ email: 'same@gmail.com' }));
      responses.push([response.status, response.headers.get('cache-control'), await response.json()]);
      await fake.after.shift()!();
    }
    expect(responses[0]).toEqual(responses[1]);
    expect(fake.mailIssue).toHaveBeenCalledExactlyOnceWith('+201001234567', 'same@gmail.com', 'email_verify', 'test');
  });
});

describe('POST /api/password/email (forgot password → code on the proven e-mail)', () => {
  const P = '+201001234567';

  it('answers the same whether or not the number has an account or an e-mail; sends only to the proven one', async () => {
    const { POST } = await import('@/app/api/password/email/route');
    const none = await (await POST(req({ phone: P }) as never)).json();
    await fake.after.shift()!();
    fake.owner = 'u1';
    const noMail = await (await POST(req({ phone: P }) as never)).json();
    await fake.after.shift()!();
    fake.recovery = 'owner@gmail.com';
    fake.mailIssue.mockResolvedValueOnce({ error: null, status: 200 });
    const withMail = await (await POST(req({ phone: P }) as never)).json();
    expect(none).toEqual(noMail);
    expect(withMail).toEqual(none);
    expect(fake.mailIssue).not.toHaveBeenCalled();
    await fake.after.shift()!();
    expect(fake.mailIssue).toHaveBeenCalledTimes(1);
    expect(fake.mailIssue).toHaveBeenCalledWith(P, 'owner@gmail.com', 'email_reset', 'test');
  });

  it('a send limit does not reveal the account either', async () => {
    const { POST } = await import('@/app/api/password/email/route');
    const none = await (await POST(req({ phone: P }) as never)).json();
    await fake.after.shift()!();
    fake.owner = 'u1'; fake.recovery = 'owner@gmail.com';
    fake.mailIssue.mockResolvedValueOnce({ error: 'استنى دقيقة قبل ما تطلب كود تاني.', status: 429 });
    const r = await POST(req({ phone: P }) as never);
    expect(r.status).toBe(200);
    expect(await r.json()).toEqual(none);
    await fake.after.shift()!();
    expect(fake.mailIssue).toHaveBeenCalledTimes(1);
  });

  it('step 2 checks the code without using it; step 3 sets the password (old sessions end) only with the right code', async () => {
    const { POST } = await import('@/app/api/password/email/route');
    fake.owner = 'u1'; fake.recovery = 'owner@gmail.com'; fake.emails = { u1: '201001234567@phone.ehlaqly.app' };
    fake.mailCheck.mockResolvedValueOnce({ error: null, email: 'owner@gmail.com' });
    expect((await POST(req({ phone: P, code: '123456' }) as never)).status).toBe(200);
    expect(fake.mailCheck).toHaveBeenLastCalledWith(P, 'email_reset', '123456', expect.any(String), undefined, { keep: true });
    expect(fake.setPw).not.toHaveBeenCalled();

    fake.mailCheck.mockResolvedValueOnce({ error: 'الكود مش مظبوط.' });
    expect((await POST(req({ phone: P, code: '000000', password: 'newpass1' }) as never)).status).toBe(400);
    expect(fake.setPw).not.toHaveBeenCalled();

    fake.mailCheck.mockResolvedValueOnce({ error: null, email: 'owner@gmail.com' });
    fake.setPw.mockResolvedValueOnce({ access_token: 'a', refresh_token: 'r' });
    const ok = await POST(req({ phone: P, code: '123456', password: 'newpass1' }) as never);
    expect(ok.status).toBe(200);
    expect(fake.mailCheck).toHaveBeenLastCalledWith(P, 'email_reset', '123456', expect.any(String), undefined, { keep: false });
    expect(fake.setPw).toHaveBeenCalledWith('u1', '201001234567@phone.ehlaqly.app', 'newpass1', expect.any(String));
  });

  it('a code sent to an old e-mail stops working once the proven e-mail changed (e.g. Google unlinked)', async () => {
    const { POST } = await import('@/app/api/password/email/route');
    fake.owner = 'u1'; fake.recovery = 'new@gmail.com';
    fake.mailCheck.mockResolvedValueOnce({ error: null, email: 'old@gmail.com' });
    expect((await POST(req({ phone: P, code: '123456', password: 'newpass1' }) as never)).status).toBe(400);
    expect(fake.setPw).not.toHaveBeenCalled();
  });
});

describe('POST /api/account/discard-social (first Google / Facebook sign-in, but already has a phone account)', () => {
  const now = new Date().toISOString();
  it('removes only a brand-new, empty, social-only account of the caller', async () => {
    const { POST } = await import('@/app/api/account/discard-social/route');
    expect((await POST(req({}))).status).toBe(401);
    fake.me = { id: 'u-new', email: 'x@gmail.com' }; fake.profile = false;
    fake.authUser = { id: 'u-new', created_at: now, identities: [{ provider: 'google' }] };
    expect((await POST(req({}))).status).toBe(200);
    expect(fake.deleted).toEqual(['u-new']);
  });

  it('does not remove a sign-in when the profile lookup fails', async () => {
    const { POST } = await import('@/app/api/account/discard-social/route');
    fake.me = { id: 'u-new', email: 'x@gmail.com' }; fake.profile = false;
    fake.authUser = { id: 'u-new', created_at: now, identities: [{ provider: 'google' }] };
    fake.profileError = { message: 'database unavailable' };
    expect((await POST(req({}))).status).toBe(502);
    expect(fake.deleted).toEqual([]);
  });

  it('never removes an account with a profile, a phone / e-mail password, or one that is not new', async () => {
    const { POST } = await import('@/app/api/account/discard-social/route');
    fake.me = { id: 'u1', email: 'x@gmail.com' };
    fake.profile = true;
    fake.authUser = { id: 'u1', created_at: now, identities: [{ provider: 'google' }] };
    expect((await POST(req({}))).status).toBe(409);
    fake.profile = false;
    fake.authUser = { id: 'u1', created_at: now, identities: [{ provider: 'google' }, { provider: 'email' }] };
    expect((await POST(req({}))).status).toBe(409);
    fake.authUser = { id: 'u1', created_at: new Date(Date.now() - 3600_000).toISOString(), identities: [{ provider: 'google' }] };
    expect((await POST(req({}))).status).toBe(409);
    expect(fake.deleted).toEqual([]);
  });
});

describe('e-mail sign-up (step 1 /api/email-account, step 2 /api/email-account/confirm)', () => {
  it('a second step 1 for a started, unconfirmed sign-up changes neither its password nor its saved name / phone', async () => {
    const { POST } = await import('@/app/api/email-account/route');
    fake.emails = { 'u-mail': 'owner@gmail.com' };
    fake.authUser = { id: 'u-mail', created_at: new Date().toISOString(), identities: [{ provider: 'email' }], email_confirmed_at: null };
    fake.mailIssue.mockResolvedValue({});
    const r = await POST(req({ name: 'غريب', email: 'owner@gmail.com', password: 'stranger-pw', role: 'customer', accept: true }));
    expect(r.status).toBe(200);
    expect(fake.userUpdate).not.toHaveBeenCalled();
    await fake.after.shift()!();
    expect(fake.userCreate).not.toHaveBeenCalled();
    // refactor PR 6: a stranger's repeat only sends a new code; the saved details stay
    expect(fake.userUpdate).not.toHaveBeenCalled();
    expect(fake.mailIssue).toHaveBeenCalledTimes(1);
  });

  it('step 2 sets the password typed with the right code, and refuses a short one before checking the code', async () => {
    const { POST } = await import('@/app/api/email-account/confirm/route');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://sb.test'); vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));
    try {
      fake.emails = { 'u-mail': 'owner@gmail.com' };
      fake.authUser = { id: 'u-mail', created_at: new Date().toISOString(), identities: [{ provider: 'email' }], user_metadata: { name: 'محمد' } };
      expect((await POST(req({ email: 'owner@gmail.com', code: '123456', password: '123' }))).status).toBe(400);
      expect(fake.mailCheck).not.toHaveBeenCalled();

      fake.mailCheck.mockResolvedValue({ email: 'owner@gmail.com' });
      fake.grant.mockResolvedValue({ access_token: 'a', refresh_token: 'r' });
      const r = await POST(req({ email: 'owner@gmail.com', code: '123456', password: 'owner-pw' }));
      expect(r.status).toBe(200);
      expect(fake.userUpdate).toHaveBeenCalledWith('u-mail', { email_confirm: true, password: 'owner-pw' });
      expect(fake.grant).toHaveBeenCalledWith('owner@gmail.com', 'owner-pw', expect.any(String));
    } finally { fetchSpy.mockRestore(); }
  });

  it('a wrong code changes nothing', async () => {
    const { POST } = await import('@/app/api/email-account/confirm/route');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://sb.test'); vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
    fake.emails = { 'u-mail': 'owner@gmail.com' };
    fake.mailCheck.mockResolvedValue({ error: 'الكود مش مظبوط.' });
    expect((await POST(req({ email: 'owner@gmail.com', code: '000000', password: 'stranger-pw' }))).status).toBe(400);
    expect(fake.userUpdate).not.toHaveBeenCalled();
  });
});

describe('sign-up never tells a stranger whether an account exists (R9.2), and needs the terms (R9.8)', () => {
  it('a sign-up code goes out for a number that already has an account, same answer as a new one', async () => {
    const { POST } = await import('@/app/api/otp/send/route');
    fake.issue.mockResolvedValue({ error: null, status: 200 });
    fake.owner = 'u-existing';
    const a = await POST(req({ phone: '+201001234567', purpose: 'signup' }) as never);
    fake.owner = null;
    const b = await POST(req({ phone: '+201001234568', purpose: 'signup' }) as never);
    expect(a.status).toBe(200);
    expect(await a.json()).toEqual(await b.json());
    expect(fake.issue).toHaveBeenCalledTimes(2);
  });

  it('with codes on, «already has an account» comes only after the right code', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://sb.test'); vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon'); vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service');
    const { POST } = await import('@/app/api/account/route');
    fake.owner = 'u-existing';
    fake.check.mockResolvedValueOnce('الكود مش مظبوط.');
    const wrong = await POST(req({ name: 'سيد', phone: '+201001234567', password: 'secret12', role: 'customer', code: '000000', accept: true }) as never);
    expect(wrong.status).toBe(400);
    expect((await wrong.json()).exists).toBeUndefined();
    fake.check.mockResolvedValueOnce(null);
    const right = await POST(req({ name: 'سيد', phone: '+201001234567', password: 'secret12', role: 'customer', code: '123456', accept: true }) as never);
    expect(right.status).toBe(409);
  });

  it('a phone sign-up without accepting the terms is refused before anything is made', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://sb.test'); vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon'); vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'service');
    fake.otpOn = false;
    const { POST } = await import('@/app/api/account/route');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    try {
      const r = await POST(req({ name: 'سيد', phone: '+201001234567', password: 'secret12', role: 'customer' }) as never);
      expect(r.status).toBe(400);
      expect((await r.json()).terms).toBe(true);
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally { fetchSpy.mockRestore(); }
  });

  it('an e-mail sign-up for an address that has an account answers like a new one and makes nothing', async () => {
    const { POST } = await import('@/app/api/email-account/route');
    fake.mailIssue.mockResolvedValue({ error: null, status: 200 });
    fake.emails = { 'u-mail': 'owner@gmail.com' };
    fake.authUser = { id: 'u-mail', created_at: new Date().toISOString(), identities: [{ provider: 'email' }], email_confirmed_at: new Date().toISOString() };
    const a = await POST(req({ name: 'غريب', email: 'owner@gmail.com', password: 'stranger-pw', role: 'customer', accept: true }));
    expect(a.status).toBe(200);
    expect(await a.json()).toEqual({ sent: true, email: 'o***@gmail.com' });
    await fake.after.shift()!();
    expect(fake.mailDeliver).toHaveBeenCalledTimes(1);
    expect(fake.userCreate).not.toHaveBeenCalled();
    expect(fake.userUpdate).not.toHaveBeenCalled();
    fake.emails = {}; fake.authUser = null;
    const b = await POST(req({ name: 'جديد', email: 'new@gmail.com', password: 'new-pw12', role: 'customer', accept: true }));
    expect(await b.json()).toEqual({ sent: true, email: 'n***@gmail.com' });
    await fake.after.shift()!();
    expect(fake.userCreate.mock.calls[0][0].user_metadata.terms_version).toMatch(/^\d{4}-\d{2}$/);
    const c = await POST(req({ name: 'جديد', email: 'new2@gmail.com', password: 'new-pw12', role: 'customer' }));
    expect(c.status).toBe(400);
  });

  it('validates the form uniformly before looking up an account', async () => {
    const { POST } = await import('@/app/api/email-account/route');
    fake.emails = { 'u-mail': 'owner@gmail.com' };
    fake.authUser = { id: 'u-mail', created_at: new Date().toISOString(), identities: [{ provider: 'email' }], email_confirmed_at: new Date().toISOString() };
    const responses = [];
    for (const email of ['owner@gmail.com', 'new@gmail.com']) {
      const response = await POST(req({ name: 'اسم', email, password: 'short', accept: true }));
      responses.push([response.status, await response.json()]);
    }
    expect(responses[0]).toEqual(responses[1]);
    expect(responses[0][0]).toBe(400);
    expect(fake.after).toHaveLength(0);
  });

  it('never uses a signup code to change the password of a confirmed account', async () => {
    const { POST } = await import('@/app/api/email-account/confirm/route');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://sb.test'); vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
    fake.emails = { 'u-mail': 'owner@gmail.com' };
    fake.authUser = { id: 'u-mail', created_at: new Date().toISOString(), identities: [{ provider: 'email' }], email_confirmed_at: new Date().toISOString() };
    fake.mailCheck.mockResolvedValue({ email: 'owner@gmail.com' });
    const response = await POST(req({ email: 'owner@gmail.com', code: '123456', password: 'secret12' }));
    expect(response.status).toBe(400);
    expect(fake.userUpdate).not.toHaveBeenCalled();
  });
});
