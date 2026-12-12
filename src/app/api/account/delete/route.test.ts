import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST } from './route';

const m = vi.hoisted(() => ({
  getUser: vi.fn(),
  signOut: vi.fn(),
  allow: vi.fn(),
  retireAuthLogin: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock('@/lib/server/otp', () => ({
  admin: () => ({ auth: { getUser: m.getUser, admin: { signOut: m.signOut } } }),
  allow: m.allow,
}));
vi.mock('@/lib/server/account-delete', () => ({
  retireAuthLogin: m.retireAuthLogin,
}));

const post = (token: string | null = 'live-token') =>
  new NextRequest('http://localhost/api/account/delete', {
    method: 'POST',
    headers: token ? { authorization: 'Bearer ' + token } : {},
  });

describe('POST /api/account/delete (#356)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://db.test');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'fixture-anon');
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'fixture-service');
    vi.stubGlobal('fetch', m.fetch);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    m.getUser.mockResolvedValue({ data: { user: { id: 'cust-1' } } });
    m.allow.mockResolvedValue(true);
    m.fetch.mockResolvedValue(new Response('{}', { status: 200 }));
    m.retireAuthLogin.mockResolvedValue(true);
    m.signOut.mockResolvedValue({ error: null });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('soft-deletes the auth login and signs out globally after delete_my_account succeeds', async () => {
    const res = await POST(post());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ deleted: true });
    expect(m.retireAuthLogin).toHaveBeenCalledWith(expect.anything(), 'cust-1');
    expect(m.signOut).toHaveBeenCalledWith('live-token', 'global');
  });

  it('does not retire the login if delete_my_account refuses', async () => {
    m.fetch.mockResolvedValue(new Response(JSON.stringify({ code: 'P0001', message: 'رفض' }), { status: 400 }));
    const res = await POST(post());
    expect(res.status).toBe(400);
    expect(m.retireAuthLogin).not.toHaveBeenCalled();
  });

  it('returns 502 when auth soft-delete fails so the caller can safely retry', async () => {
    m.retireAuthLogin.mockResolvedValue(false);
    const res = await POST(post());
    expect(res.status).toBe(502);
    expect(m.signOut).not.toHaveBeenCalled();
  });
});
