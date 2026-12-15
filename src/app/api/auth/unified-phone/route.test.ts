import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeRegistrationProof } from '@/lib/server/phone-registration-proof';

const f = vi.hoisted(() => ({
  owner: vi.fn(), profile: vi.fn(), check: vi.fn(), allow: vi.fn(), getUser: vi.fn(),
  factors: vi.fn(), generate: vi.fn(), verify: vi.fn(), create: vi.fn(), insert: vi.fn(),
  grant: vi.fn(), signOut: vi.fn(), merge: vi.fn(), update: vi.fn(),
}));
vi.mock('@/lib/server/otp', () => ({
  otpOn: () => true, clientIp: () => 'test', checkCode: f.check, allow: f.allow,
  admin: () => ({
    rpc: f.owner,
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: f.profile }) }), insert: f.insert, update: (x: object) => ({ eq: (_: string, v: string) => f.update(x, v) }) }),
    auth: { admin: { getUserById: f.getUser, mfa: { listFactors: f.factors }, generateLink: f.generate, createUser: f.create } },
  }),
}));
vi.mock('@/lib/server/wa-verify', () => ({ reverseOn: () => false }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/server/accounts', async (actual) => ({ ...(await actual<typeof import('@/lib/server/accounts')>()), passwordGrant: f.grant, mergeGuests: f.merge }));
vi.mock('@supabase/supabase-js', () => ({ createClient: () => ({ auth: { verifyOtp: f.verify, signOut: f.signOut } }) }));

import { GET, POST } from './route';
const phone = '+201001234567', id = 'test-id';
const secret = 'synthetic-secret-never-used-in-production';
const request = (body: object) => POST(new Request('https://example.invalid/api/auth/unified-phone', { method: 'POST', body: JSON.stringify(body) }));
const good = { role: 'customer', phone: '01001234567', phone_verified: true, deleted_at: null, suspended_at: null };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('UNIFIED_PHONE_LOGIN', '1');
  vi.stubEnv('OTP_SECRET', secret);
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://example.invalid');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'fixture');
  f.allow.mockResolvedValue(true);
  f.update.mockResolvedValue({ error: null });
  f.check.mockResolvedValue(null);
  f.owner.mockResolvedValue({ data: id, error: null });
  f.profile.mockResolvedValue({ data: good, error: null });
  f.getUser.mockResolvedValue({ data: { user: { id, email: 'test@example.invalid', email_confirmed_at: 'today' } }, error: null });
  f.factors.mockResolvedValue({ data: { factors: [] }, error: null });
  f.generate.mockResolvedValue({ data: { user: { id }, properties: { hashed_token: 'fixture' } }, error: null });
  f.verify.mockResolvedValue({ data: { user: { id }, session: { access_token: 'access', refresh_token: 'refresh' } }, error: null });
});
afterEach(() => vi.unstubAllEnvs());

describe('unified phone route', () => {
  it('fails closed with the flag off and checks the OTP before any owner lookup', async () => {
    vi.stubEnv('UNIFIED_PHONE_LOGIN', '0');
    expect(await (await GET()).json()).toEqual({ enabled: false });
    expect((await request({ action: 'verify', phone, code: '123456' })).status).toBe(503);
    expect(f.check).not.toHaveBeenCalled();
    vi.stubEnv('UNIFIED_PHONE_LOGIN', '1');
    f.check.mockResolvedValue('الكود مش مظبوط.');
    expect((await request({ action: 'verify', phone, code: '123456' })).status).toBe(400);
    expect(f.owner).not.toHaveBeenCalled();
  });
  it('refuses OTP sign-in for existing customers without changing password', async () => {
    const res = await request({ action: 'verify', phone, code: '123456' });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ legacy: true });
    expect(f.generate).not.toHaveBeenCalled();
    expect(f.check).toHaveBeenCalledWith(phone, 'signup', '123456', 'test');
    expect(f.create).not.toHaveBeenCalled();
    expect(f.grant).not.toHaveBeenCalled();
  });
  it('never creates a new account or generates a link for deleted, suspended, unverified, privileged or MFA accounts', async () => {
    for (const change of [{ deleted_at: 'today' }, { suspended_at: 'today' }, { phone_verified: false }, { role: 'admin' }, { role: 'unknown' }]) {
      f.profile.mockResolvedValue({ data: { ...good, ...change }, error: null });
      expect((await request({ action: 'verify', phone, code: '123456' })).status).toBe(409);
    }
    f.profile.mockResolvedValue({ data: good, error: null });
    f.factors.mockResolvedValue({ data: { factors: [{ status: 'verified' }] }, error: null });
    expect((await request({ action: 'verify', phone, code: '123456' })).status).toBe(409);
    expect(f.generate).not.toHaveBeenCalled();
    expect(f.create).not.toHaveBeenCalled();
  });
  it('requires name, consent and one-use proof before creating a new account', async () => {
    f.owner.mockResolvedValue({ data: null, error: null });
    const step = await (await request({ action: 'verify', phone, code: '123456' })).json();
    expect(step.step).toBe('name');
    expect(typeof step.proof).toBe('string');
    expect(f.create).not.toHaveBeenCalled();
    expect((await request({ action: 'register', proof: step.proof, name: 'Test' })).status).toBe(400);
    expect((await request({ action: 'register', proof: 'forged', name: 'Test', accept: true })).status).toBe(400);
    f.allow.mockImplementation(async (key: string) => !key.startsWith('unified-register:'));
    expect((await request({ action: 'register', proof: step.proof, name: 'Test', accept: true })).status).toBe(429);
    expect(f.create).not.toHaveBeenCalled();
  });
  it('refuses OTP sign-in for existing barbers without creating another account', async () => {
    f.profile.mockResolvedValue({ data: { ...good, role: 'barber' }, error: null });
    const res = await request({ action: 'verify', phone, code: '123456' });
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({ legacy: true });
    expect(f.generate).not.toHaveBeenCalled();
    expect(f.create).not.toHaveBeenCalled();
  });
  it('allows new barber registration but refuses admin or arbitrary role injection', async () => {
    const proof = makeRegistrationProof(phone, secret);
    for (const role of ['admin', 'owner', 'worker']) {
      expect((await request({ action: 'register', proof, name: 'Test', role, accept: true })).status).toBe(400);
    }
    expect(f.create).not.toHaveBeenCalled();
    f.owner.mockResolvedValueOnce({ data: null, error: null }).mockResolvedValue({ data: id, error: null });
    f.profile.mockResolvedValue({ data: { ...good, role: 'barber' }, error: null });
    f.create.mockResolvedValue({ data: { user: { id } }, error: null });
    f.insert.mockResolvedValue({ error: null });
    f.grant.mockResolvedValue({ access_token: 'new-access', refresh_token: 'new-refresh' });
    const res = await request({ action: 'register', proof, name: 'Test Barber', role: 'barber', accept: true });
    expect(await res.json()).toMatchObject({ step: 'signed-in', role: 'barber' });
    expect(f.insert).toHaveBeenCalledWith(expect.objectContaining({ role: 'barber' }));
  });
  it('creates the account with the chosen password and refuses a short one', async () => {
    const proof = makeRegistrationProof(phone, secret);
    expect((await request({ action: 'register', proof, name: 'Test', password: 'short', accept: true })).status).toBe(400);
    expect(f.create).not.toHaveBeenCalled();
    f.owner.mockResolvedValueOnce({ data: null, error: null }).mockResolvedValue({ data: id, error: null });
    f.create.mockResolvedValue({ data: { user: { id } }, error: null });
    f.insert.mockResolvedValue({ error: null });
    f.grant.mockResolvedValue({ access_token: 'new-access', refresh_token: 'new-refresh' });
    expect((await request({ action: 'register', proof, name: 'Test', password: 'fixture-pass', accept: true })).status).toBe(200);
    expect(f.create).toHaveBeenCalledWith(expect.objectContaining({ password: 'fixture-pass' }));
  });
  it('lets a guest that proved the number make an account, and merges the guest before marking the number', async () => {
    f.owner.mockResolvedValue({ data: 'guest-id', error: null });
    f.getUser.mockResolvedValue({ data: { user: { id: 'guest-id', is_anonymous: true } }, error: null });
    const step = await (await request({ action: 'verify', phone, code: '123456' })).json();
    expect(step.step).toBe('name');
    expect(f.generate).not.toHaveBeenCalled();   // never a session for the guest itself
    f.owner.mockResolvedValueOnce({ data: 'guest-id', error: null }).mockResolvedValue({ data: id, error: null });
    f.getUser.mockResolvedValueOnce({ data: { user: { id: 'guest-id', is_anonymous: true } }, error: null })
      .mockResolvedValue({ data: { user: { id } }, error: null });
    f.create.mockResolvedValue({ data: { user: { id } }, error: null });
    f.insert.mockResolvedValue({ error: null });
    f.grant.mockResolvedValue({ access_token: 'new-access', refresh_token: 'new-refresh' });
    expect((await request({ action: 'register', proof: step.proof, name: 'Test', password: 'fixture-pass', accept: true })).status).toBe(200);
    expect(f.insert).toHaveBeenCalledWith(expect.objectContaining({ phone_verified: false }));
    expect(f.merge).toHaveBeenCalledWith(good.phone, id);
    expect(f.merge.mock.invocationCallOrder[0]).toBeLessThan(f.update.mock.invocationCallOrder[0]);
  });
  it('never treats a failed lookup as a free number', async () => {
    f.getUser.mockResolvedValue({ data: { user: null }, error: { message: 'down' } });
    expect((await request({ action: 'verify', phone, code: '123456' })).status).toBe(409);
    f.owner.mockResolvedValue({ data: null, error: { message: 'down' } });
    expect((await request({ action: 'verify', phone, code: '123456' })).status).toBe(503);
  });
  it('does not overwrite an account that appeared after OTP verification', async () => {
    const proof = makeRegistrationProof(phone, secret);
    expect((await request({ action: 'register', proof, name: 'Test', accept: true })).status).toBe(409);
    expect(f.create).not.toHaveBeenCalled();
  });
  it('creates the new verified profile and returns its session only after successful persistence', async () => {
    const proof = makeRegistrationProof(phone, secret);
    f.owner.mockResolvedValueOnce({ data: null, error: null }).mockResolvedValue({ data: id, error: null });
    f.create.mockResolvedValue({ data: { user: { id } }, error: null });
    f.insert.mockResolvedValue({ error: null });
    f.grant.mockResolvedValue({ access_token: 'new-access', refresh_token: 'new-refresh' });
    const res = await request({ action: 'register', proof, name: 'Test', accept: true });
    expect(await res.json()).toEqual({ step: 'signed-in', role: 'customer', access_token: 'new-access', refresh_token: 'new-refresh' });
    expect(f.insert).toHaveBeenCalledWith(expect.objectContaining({ id, phone: good.phone, role: 'customer', full_name: 'Test' }));
    expect(f.update).toHaveBeenCalledWith({ phone_verified: true }, id);
  });
});
