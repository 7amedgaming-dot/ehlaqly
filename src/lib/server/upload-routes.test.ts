/** Refactor PR 6: chat photo links check the booking id, and a deleted shop takes no photos. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { POST as chatPhoto } from '@/app/api/booking-chat/image/route';
import { POST as imageUrl } from '@/app/api/booking-chat/image-url/route';
import { POST as shopPhoto } from '@/app/api/shop-photo/route';

const m = vi.hoisted(() => ({ rpc: vi.fn(), shopRow: vi.fn(), filters: [] as string[], upload: vi.fn(), requestUser: vi.fn() }));
vi.mock('@/app/api/booking-chat/user', () => ({ userClient: async () => ({ uid: 'u1', id: 'u1', db: { rpc: m.rpc } }) }));
vi.mock('@/lib/server/accounts', () => ({ requestUser: m.requestUser }));
vi.mock('@/lib/server/otp', () => {
  const query = () => {
    const q = {
      select: () => q,
      eq: (c: string, v: string) => { m.filters.push(`eq:${c}=${v}`); return q; },
      is: (c: string, v: unknown) => { m.filters.push(`is:${c}=${v}`); return q; },
      maybeSingle: async () => m.shopRow(m.filters),
    };
    return q;
  };
  return {
    allow: async () => true,
    admin: () => ({
      from: query,
      storage: { from: () => ({ upload: m.upload, getPublicUrl: () => ({ data: { publicUrl: 'https://x/p.png' } }), createSignedUrls: vi.fn() }) },
    }),
  };
});

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]);
const SHOP = '11111111-2222-3333-4444-555555555555';

beforeEach(() => {
  vi.resetAllMocks(); m.filters = [];
  m.requestUser.mockResolvedValue({ id: 'owner-1', email: null, anonymous: false });
  process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://db.test'; process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'anon';
});

describe('chat photo links', () => {
  it('a group that is not a booking id never reaches the database', async () => {
    const r = await imageUrl(new Request('http://localhost/', { method: 'POST', body: JSON.stringify({ group: "x' or 1=1", ids: [1] }) }));
    expect(await r.json()).toEqual({ urls: {} });
    expect(m.rpc).not.toHaveBeenCalled();
  });

  it('shows our own message only for a rule (P0001), never raw database text', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    m.rpc.mockResolvedValueOnce({ data: null, error: { code: '42883', message: 'function booking_chat_images does not exist' } });
    const r = await imageUrl(new Request('http://localhost/', { method: 'POST', body: JSON.stringify({ group: SHOP, ids: [1] }) }));
    expect(r.status).toBe(403);
    expect((await r.json()).error).toBe('مش مسموح.');
  });
});

describe('shop photos', () => {
  it('a rejected lifecycle identity never reaches shop lookup or storage', async () => {
    m.requestUser.mockResolvedValueOnce(null);
    const form = new FormData();
    form.set('shop', SHOP); form.set('file', new Blob([PNG]));
    const r = await shopPhoto(new Request('http://localhost/', { method: 'POST', headers: { authorization: 'Bearer t' }, body: form }));
    expect(r.status).toBe(401);
    expect(m.shopRow).not.toHaveBeenCalled();
    expect(m.upload).not.toHaveBeenCalled();
  });

  it('a deleted shop takes no photos', async () => {
    // the database finds no live shop: the route must have asked for deleted_at is null
    m.shopRow.mockImplementation(async (f: string[]) => ({ data: f.includes('is:deleted_at=null') ? null : { id: SHOP, owner_id: 'owner-1' }, error: null }));
    const form = new FormData();
    form.set('shop', SHOP); form.set('file', new Blob([PNG]));
    const r = await shopPhoto(new Request('http://localhost/', { method: 'POST', headers: { authorization: 'Bearer t' }, body: form }));
    expect(r.status).toBe(403);
    expect(m.upload).not.toHaveBeenCalled();
  });
});

describe('photos for a shop that waits for its owner', () => {
  const send = () => { const form = new FormData(); form.set('draft', SHOP); form.set('file', new Blob([PNG]));
    return shopPhoto(new Request('http://localhost/', { method: 'POST', headers: { authorization: 'Bearer t' }, body: form })); };
  it.each([[true, 200], [false, 403]])('the database says %s', async (answer, status) => {
    const ask = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(answer));
    m.upload.mockResolvedValue({ error: null });
    expect((await send()).status).toBe(status);
    expect(ask).toHaveBeenCalledWith('http://db.test/rest/v1/rpc/admin_shop_draft_editable', expect.objectContaining({ headers: expect.objectContaining({ Authorization: 'Bearer t' }) }));
    expect(m.upload).toHaveBeenCalledTimes(answer ? 1 : 0);
    if (answer) expect(m.upload.mock.calls[0][0]).toMatch(new RegExp(`^${SHOP}/`));
    ask.mockRestore();
  });
});

describe.each([['shop', shopPhoto], ['chat', chatPhoto]] as const)('%s image limits', (_, post) => {
  it.each([[2 * 1024 * 1024 + 1, 413], [32, 415]])('checks %i bytes before storage', async (size, status) => {
    const form = new FormData();
    const id = '11111111-2222-4333-8444-555555555555';
    for (const field of ['shop', 'group', 'client']) form.set(field, id);
    form.set('file', new Blob([new Uint8Array(size)], { type: 'image/png' }), 'photo.png');
    const response = await post(new Request('http://localhost/', { method: 'POST', headers: { authorization: 'Bearer t' }, body: form }));
    expect(response.status).toBe(status);
    expect(m.upload).not.toHaveBeenCalled();
    expect(m.rpc).not.toHaveBeenCalled();
  });
});
