import { beforeEach, describe, expect, it, vi } from 'vitest';

const f = vi.hoisted(() => ({ rpc: vi.fn(), allow: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('@/lib/server/otp', () => ({ clientIp: () => '203.0.113.9', allow: f.allow, admin: () => ({ rpc: f.rpc }) }));

import { POST } from './route';
const send = (body: unknown) => POST(new Request('https://example.invalid/api/lp', { method: 'POST', body: JSON.stringify(body) }));

describe('landing CTA counter route (LP3-01)', () => {
  beforeEach(() => { vi.resetAllMocks(); f.allow.mockResolvedValue(true); f.rpc.mockResolvedValue({ error: null }); });

  it('counts a known CTA and sends only kind and section to the database', async () => {
    const r = await send({ kind: 'register', section: 'hero', phone: '01001234567', email: 'a@b.c', ua: 'x' });
    expect(r.status).toBe(204);
    expect(f.rpc).toHaveBeenCalledWith('landing_cta_count', { p_kind: 'register', p_section: 'hero' });
  });

  it('refuses unknown kinds, bad sections and bad bodies without touching the database', async () => {
    for (const body of [{ kind: 'buy', section: 'hero' }, { kind: 'book', section: 'Hero!' }, { kind: 'book', section: 'made_up_name' }, { kind: 'book' }, 'x', null]) {
      expect((await send(body)).status).toBe(400);
    }
    expect(f.allow).not.toHaveBeenCalled();
    expect(f.rpc).not.toHaveBeenCalled();
  });

  it.each(['nav', 'hero', 'audience', 'journey', 'demo', 'marketing', 'download'])('counts the %s section', async (section) => {
    expect((await send({ kind: 'book', section })).status).toBe(204);
  });

  it('stops at the rate limit', async () => {
    f.allow.mockResolvedValue(false);
    expect((await send({ kind: 'book', section: 'hero' })).status).toBe(429);
    expect(f.rpc).not.toHaveBeenCalled();
  });

  it('counts a Web Vitals rating and nothing else', async () => {
    expect((await send({ metric: 'LCP', rating: 'good', value: 1234, url: '/x' })).status).toBe(204);
    expect(f.rpc).toHaveBeenCalledWith('landing_vital_count', { p_metric: 'LCP', p_rating: 'good' });
    for (const body of [{ metric: 'XYZ', rating: 'good' }, { metric: 'CLS', rating: 'bad' }]) expect((await send(body)).status).toBe(400);
  });
});
