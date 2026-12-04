import { afterEach, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET } from './route';

vi.mock('@/lib/server/otp', () => ({ allow: async () => true, clientIp: () => 'test' }));

afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it('leaves external discovery off with no Google key', async () => {
  vi.stubEnv('GOOGLE_MAPS_API_KEY', '');
  const fetchSpy = vi.fn();
  vi.stubGlobal('fetch', fetchSpy);
  expect(await (await GET(new NextRequest('http://localhost/?lat=30&lng=31'))).json()).toEqual({ state: 'off', places: [] });
  expect(fetchSpy).not.toHaveBeenCalled();
});

it.each([false, undefined])('keeps Google off unless the admin explicitly enables it (%s)', async (on) => {
  vi.stubEnv('GOOGLE_MAPS_API_KEY', 'test-key');
  vi.stubEnv('GOOGLE_NEARBY_ENABLED', '1');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://fixture.invalid');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon');
  const fetchSpy = vi.fn().mockResolvedValueOnce(Response.json({ google_nearby: { on } }));
  vi.stubGlobal('fetch', fetchSpy);
  expect(await (await GET(new NextRequest('http://localhost/?lat=30&lng=31'))).json()).toEqual({ state: 'off', places: [] });
  expect(fetchSpy).toHaveBeenCalledTimes(1);
});

it('keeps discovery off when server opt-in is disabled even with a key', async () => {
  vi.stubEnv('GOOGLE_MAPS_API_KEY', 'test-key');
  vi.stubEnv('GOOGLE_NEARBY_ENABLED', '0');
  const fetchSpy = vi.fn();
  vi.stubGlobal('fetch', fetchSpy);
  expect(await (await GET(new NextRequest('http://localhost/?lat=30&lng=31'))).json()).toEqual({ state: 'off', places: [] });
  expect(fetchSpy).not.toHaveBeenCalled();
});

it.each([[429, 'limited'], [503, 'unavailable']])('handles Google status %i without leaking response details', async (status, state) => {
  vi.stubEnv('GOOGLE_MAPS_API_KEY', 'test-key');
  vi.stubEnv('GOOGLE_NEARBY_ENABLED', '1');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://fixture.invalid');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_ANON_KEY', 'test-anon');
  const fetchSpy = vi.fn()
    .mockResolvedValueOnce(Response.json({ google_nearby: { on: true } }))
    .mockResolvedValueOnce(new Response('private upstream detail', { status }));
  vi.stubGlobal('fetch', fetchSpy);
  expect((await GET(new NextRequest('http://localhost/?lng=31'))).status).toBe(400);
  const result = await GET(new NextRequest('http://localhost/?lat=30&lng=31'));
  expect(await result.json()).toEqual({ state, places: [] });
  expect(result.headers.get('Cache-Control')).toBe('no-store');
  expect(fetchSpy).toHaveBeenCalledTimes(2);
});
