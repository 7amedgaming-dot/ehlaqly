import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { userClient } from './user';

const m = vi.hoisted(() => ({
  requestUser: vi.fn(),
  createClient: vi.fn(),
}));
vi.mock('@/lib/server/accounts', () => ({
  requestUser: m.requestUser,
}));
vi.mock('@supabase/supabase-js', () => ({
  createClient: m.createClient,
}));

describe('booking-chat userClient (#356)', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://db.test');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'fixture-anon');
    m.createClient.mockReturnValue({ rpc: vi.fn() });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('rejects deleted, suspended, or invalid callers via requestUser before creating a client', async () => {
    m.requestUser.mockResolvedValue(null);
    const req = new Request('http://localhost/', { headers: { authorization: 'Bearer stale-token' } });
    expect(await userClient(req)).toBeNull();
    expect(m.requestUser).toHaveBeenCalledWith(req);
    expect(m.createClient).not.toHaveBeenCalled();
  });

  it('returns a caller-scoped client for an active user', async () => {
    m.requestUser.mockResolvedValue({ id: 'active-user', email: null, anonymous: false });
    const req = new Request('http://localhost/', { headers: { authorization: 'Bearer live-token' } });
    const res = await userClient(req);
    expect(res?.uid).toBe('active-user');
    expect(m.createClient).toHaveBeenCalledTimes(1);
  });
});
