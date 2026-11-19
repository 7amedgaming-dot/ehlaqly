/** Account helpers: which e-mail a reset may use, unlinking rules, and ending old sessions. */
import { afterEach, describe, expect, it, vi } from 'vitest';

const updates: unknown[] = [];
vi.mock('@/lib/server/otp', () => ({
  admin: () => ({ auth: { admin: { updateUserById: async (_id: string, v: unknown) => { updates.push(v); return { error: null }; } } } }),
}));
import { provenEmail, setPasswordAndSignIn } from './server/accounts';
import { canUnlink } from './sb';

afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); updates.length = 0; });

describe('the e-mail a forgotten password may be reset through', () => {
  it('a linked Google account with a verified e-mail comes first', () => {
    expect(provenEmail([{ provider: 'email' }, { provider: 'google', identity_data: { email: 'Owner@Gmail.com', email_verified: true } }], 'rec@x.com'))
      .toBe('owner@gmail.com');
  });
  it('an unverified Google e-mail never counts; then a confirmed recovery e-mail; else none', () => {
    expect(provenEmail([{ provider: 'google', identity_data: { email: 'o@gmail.com', email_verified: false } }], 'rec@x.com')).toBe('rec@x.com');
    expect(provenEmail([{ provider: 'facebook', identity_data: { email: 'fb@x.com' } }], null)).toBeNull();
    expect(provenEmail(undefined, null)).toBeNull();
  });
});

describe('unlinking Google / Facebook', () => {
  it('only while another way in stays', () => {
    expect(canUnlink(['phone', 'google'], 'google')).toBe(true);
    expect(canUnlink(['email', 'facebook'], 'facebook')).toBe(true);
    expect(canUnlink(['google', 'facebook'], 'google')).toBe(true);
    expect(canUnlink(['google'], 'google')).toBe(false);
  });
});

describe('new password', () => {
  it('sets it, signs this device in, and ends every other session', async () => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://sb.test');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
    const calls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (u) => {
      calls.push(String(u));
      if (String(u).includes('/token')) return new Response(JSON.stringify({ access_token: 'new-a', refresh_token: 'new-r' }), { status: 200 });
      return new Response(null, { status: 204 });
    });
    const s = await setPasswordAndSignIn('u1', '201001234567@phone.ehlaqly.app', 'newpass1');
    expect(updates).toEqual([{ password: 'newpass1' }]);
    expect(s).toEqual({ access_token: 'new-a', refresh_token: 'new-r' });
    expect(calls).toContain('http://sb.test/auth/v1/logout?scope=others');
  });
});
