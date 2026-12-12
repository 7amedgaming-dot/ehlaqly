/**
 * Refactor PR 5: a failed database lookup answers 503 («جرّب تاني بعد شوية»), never «wrong code»,
 * «wrong password» or «number is free».
 */
import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as account } from '@/app/api/account/route';
import { POST as signin } from '@/app/api/signin/route';
import { POST as reset } from '@/app/api/password/reset/route';
import { DB_DOWN } from './db-down';

const mocks = vi.hoisted(() => ({ owner: vi.fn(), grant: vi.fn() }));
vi.mock('@/lib/server/accounts', () => ({
  phoneOwner: mocks.owner, loginOwner: mocks.owner, clearUnfinished: vi.fn(), mergeGuests: vi.fn(),
  passwordGrant: mocks.grant, signInEmailOf: vi.fn(), setPasswordAndSignIn: vi.fn(), tokenHeaders: {},
}));
vi.mock('@/lib/server/otp', () => ({
  admin: vi.fn(), allow: async () => true, checkCode: async () => null, clientIp: () => '203.0.113.9', otpOn: () => true,
}));
vi.mock('@/lib/server/wa-verify', () => ({ consume: vi.fn(), reverseOn: () => false }));
vi.mock('@/lib/server/mail', () => ({ emailOk: () => true, normEmail: (s: string) => s }));

const post = (body: Record<string, unknown>) => new NextRequest('http://localhost/', { method: 'POST', body: JSON.stringify(body) });

beforeEach(() => {
  vi.resetAllMocks();
  vi.spyOn(console, 'error').mockImplementation(() => {});
  mocks.owner.mockRejectedValue(new Error('db'));
  mocks.grant.mockResolvedValue('wrong');
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://db.test';
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon';
  process.env.SUPABASE_SERVICE_ROLE_KEY = 'service';
});

describe('a database error is not shown as a wrong answer', () => {
  it('sign-up: 503, and no second account for the number', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const r = await account(post({ name: 'عمر', phone: '+201011111111', password: 'secret12', role: 'customer', code: '123456', accept: true, terms: true }));
    expect(r.status).toBe(503);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('sign-in by phone and by e-mail: 503, not «wrong password»', async () => {
    for (const body of [{ phone: '+201011111111', password: 'x' }, { email: 'a@example.test', password: 'x' }]) {
      const r = await signin(post(body));
      expect(r.status).toBe(503);
      expect(await r.json()).toEqual({ error: DB_DOWN });
    }
    expect(mocks.grant).not.toHaveBeenCalled();
  });

  it('password reset: 503, not «wrong code»', async () => {
    const r = await reset(post({ phone: '+201011111111', code: '123456', password: 'secret12' }));
    expect(r.status).toBe(503);
    expect(await r.json()).toEqual({ error: DB_DOWN });
  });
});
