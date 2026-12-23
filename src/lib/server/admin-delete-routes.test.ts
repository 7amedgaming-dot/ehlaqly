/** Refactor part 10: destructive admin routes, with all external effects mocked. */
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as purge } from '@/app/api/admin/purge-shop/route';
import { POST as remove } from '@/app/api/admin/delete-account/route';

const m = vi.hoisted(() => ({
  requestUser: vi.fn(), allow: vi.fn(), removePhotos: vi.fn(), finish: vi.fn(), fetch: vi.fn(),
}));
vi.mock('@/lib/server/accounts', () => ({
  requestUser: m.requestUser,
}));
vi.mock('@/lib/server/otp', () => ({
  admin: () => ({}), allow: m.allow,
}));
vi.mock('@/lib/server/account-delete', () => ({
  draftFolders: async () => ['draft-1'], removeShopPhotos: m.removePhotos, finishAccountDeletion: m.finish,
}));

const TARGET = '11111111-2222-3333-4444-555555555555';
const ACTOR = '22222222-3333-4444-5555-666666666666';
const post = (body: unknown, token: string | null = 'fixture-token') =>
  new NextRequest('http://localhost/', {
    method: 'POST',
    headers: token ? { authorization: 'Bearer ' + token } : {},
    body: JSON.stringify(body),
  });
const routes = [
  { name: 'purge shop', handler: purge, field: 'shop', rpc: 'admin_purge_shop' },
  { name: 'delete account', handler: remove, field: 'user', rpc: 'admin_delete_account' },
] as const;

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'http://db.test');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'fixture-anon');
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'fixture-service');
  vi.stubGlobal('fetch', m.fetch);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  m.requestUser.mockResolvedValue({ id: ACTOR, email: null, anonymous: false });
  m.allow.mockResolvedValue(true);
  m.removePhotos.mockResolvedValue(true);
  m.finish.mockResolvedValue({ login: true, photosLeft: false });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

function noCleanup() {
  expect(m.removePhotos).not.toHaveBeenCalled();
  expect(m.finish).not.toHaveBeenCalled();
}

for (const r of routes) {
  describe(r.name, () => {
    const body = { [r.field]: TARGET };
    it('requires authentication before making a destructive request', async () => {
      expect((await r.handler(post(body, null))).status).toBe(401);
      expect(m.requestUser).not.toHaveBeenCalled();
      expect(m.fetch).not.toHaveBeenCalled();
      noCleanup();
    });
    it('rejects an invalid, deleted, or suspended session', async () => {
      m.requestUser.mockResolvedValue(null);
      expect((await r.handler(post(body))).status).toBe(401);
      expect(m.fetch).not.toHaveBeenCalled();
      noCleanup();
    });
    it('enforces the rate limit before the data step', async () => {
      m.allow.mockResolvedValue(false);
      expect((await r.handler(post(body))).status).toBe(429);
      expect(m.fetch).not.toHaveBeenCalled();
      noCleanup();
    });
    it('rejects a malformed target', async () => {
      expect((await r.handler(post({ [r.field]: 'not-a-uuid' }))).status).toBe(400);
      expect(m.fetch).not.toHaveBeenCalled();
      noCleanup();
    });
    it('delegates permissions to the caller-scoped RPC and stops on refusal', async () => {
      m.fetch.mockResolvedValue(Response.json({ code: 'P0001', message: 'رفض', hint: 'not_allowed' }, { status: 400 }));
      const res = await r.handler(post(body));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: 'رفض', code: 'not_allowed' });
      expect(m.fetch).toHaveBeenCalledWith('http://db.test/rest/v1/rpc/' + r.rpc, {
        method: 'POST',
        headers: { apikey: 'fixture-anon', Authorization: 'Bearer fixture-token', 'Content-Type': 'application/json' },
        body: JSON.stringify({ ['p_' + r.field]: TARGET }),
      });
      noCleanup();
    });
    it('does not leak raw database errors or run privileged cleanup after failure', async () => {
      m.fetch.mockResolvedValue(Response.json({ code: 'XX000', message: 'private server detail' }, { status: 500 }));
      const res = await r.handler(post(body));
      expect(res.status).toBe(502);
      expect(await res.text()).not.toContain('private server detail');
      noCleanup();
    });
    it('stops when the caller-scoped RPC cannot be reached', async () => {
      m.fetch.mockRejectedValue(new Error('network'));
      expect((await r.handler(post(body))).status).toBe(502);
      noCleanup();
    });
  });
}

describe('successful data step and privileged cleanup', () => {
  it('purge reports remaining photos and never runs account deletion', async () => {
    m.fetch.mockResolvedValue(Response.json({ id: TARGET, name: 'test', bookings_cancelled: 0 }));
    m.removePhotos.mockResolvedValue(false);
    const res = await purge(post({ shop: TARGET }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ deleted: true, photosLeft: true, id: TARGET });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(m.removePhotos).toHaveBeenCalledWith(expect.anything(), [TARGET, 'draft-1']);
    expect(m.finish).not.toHaveBeenCalled();
  });
  it('account deletion reports partial failure if the login cannot be disabled', async () => {
    const result = { already: false, shops: [], photos: [] };
    m.fetch.mockResolvedValue(Response.json(result));
    m.finish.mockResolvedValue({ login: false, photosLeft: true });
    const res = await remove(post({ user: TARGET }));
    expect(res.status).toBe(502);
    expect(await res.json()).toMatchObject({ partial: true });
    expect(m.finish).toHaveBeenCalledWith(expect.anything(), TARGET, result);
  });
  it('account deletion reports successful retry without claiming missing photos were removed', async () => {
    const result = { already: true, shops: [], photos: [] };
    m.fetch.mockResolvedValue(Response.json(result));
    m.finish.mockResolvedValue({ login: true, photosLeft: true });
    const res = await remove(post({ user: TARGET }));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ deleted: true, already: true, photosLeft: true });
    expect(res.headers.get('cache-control')).toBe('no-store');
  });
});
