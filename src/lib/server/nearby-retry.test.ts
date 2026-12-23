import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/lib/server/otp', () => ({ allow: async () => true, clientIp: () => '1.1.1.1' }));
import { GET } from '@/app/api/nearby/route';

const fetchMock = vi.fn();
const ok = () => Response.json({ located: false, radius: null, total: 0, offset: 0, shops: [] });
const ask = () => GET(new NextRequest('https://ehlaqly.test/api/nearby'));

describe('GET /api/nearby when the database stalls', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.test');
    vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'anon');
    vi.stubEnv('GOOGLE_MAPS_API_KEY', '');
    vi.stubGlobal('fetch', fetchMock.mockReset());
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it('asks once more after a timeout or a network error', async () => {
    fetchMock.mockResolvedValueOnce(new Response('', { status: 500 })).mockResolvedValueOnce(ok());
    expect((await ask()).status).toBe(200);
    fetchMock.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(ok());
    expect((await ask()).status).toBe(200);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('stops after the second failure', async () => {
    fetchMock.mockImplementation(async () => new Response('', { status: 500 }));
    expect((await ask()).status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('does not repeat a request the database refused', async () => {
    fetchMock.mockImplementation(async () => new Response('', { status: 400 }));
    expect((await ask()).status).toBe(502);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
