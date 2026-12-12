import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { expect, it, vi } from 'vitest';

const source = readFileSync(new URL('../../public/sw.js', import.meta.url), 'utf8');

function worker() {
  const events = new Map<string, (event: unknown) => void>();
  const network = vi.fn();
  const staticCache = {
    match: vi.fn(async (_request: unknown) => undefined as Response | undefined),
    put: vi.fn(async () => {}),
    addAll: vi.fn(async () => {}),
  };
  const caches = {
    open: vi.fn(async () => staticCache),
    keys: vi.fn(async () => ['ehlaqly-pages-v3', 'ehlaqly-static-v4', 'ehlaqly-static-v5', 'ehlaqly-static-v6', 'other-app']),
    delete: vi.fn(async () => true),
  };
  const claim = vi.fn(async () => {});
  runInNewContext(source, {
    caches, fetch: network, URL, Response, Headers,
    self: {
      location: { origin: 'https://ehlaqly.test' },
      clients: { claim },
      addEventListener: (name: string, handler: (event: unknown) => void) => events.set(name, handler),
    },
  });
  const fetchEvent = (path: string, mode: string, method = 'GET') => {
    const reply = vi.fn<(response: Promise<Response>) => void>();
    const request = { url: 'https://ehlaqly.test' + path, mode, method };
    events.get('fetch')!({ request, respondWith: reply, waitUntil: vi.fn() });
    return { reply, request };
  };
  return { events, claim, caches, staticCache, network, fetchEvent };
}

it('purges the legacy navigation cache before controlling existing tabs', async () => {
  const { events, caches, claim } = worker();
  const waitUntil = vi.fn<(task: Promise<void>) => void>();
  events.get('activate')!({ waitUntil });
  await waitUntil.mock.calls[0][0];
  expect(caches.delete.mock.calls).toEqual([['ehlaqly-pages-v3'], ['ehlaqly-static-v4'], ['ehlaqly-static-v5']]);
  expect(claim).toHaveBeenCalledOnce();
});

it('serves live pages from the network and only shows the safe offline page after loss of connection', async () => {
  const { network, staticCache, fetchEvent } = worker();
  const page = new Response('live booking page');
  const offline = new Response('offline fallback');
  network.mockResolvedValueOnce(page).mockRejectedValueOnce(new Error('Offline'));
  staticCache.match.mockResolvedValue(offline);
  const fresh = fetchEvent('/bookings', 'navigate');
  expect(await fresh.reply.mock.calls[0][0]).toBe(page);
  expect(network).toHaveBeenCalledWith(fresh.request, { cache: 'no-store' });
  expect(staticCache.put).not.toHaveBeenCalled();
  const fallback = fetchEvent('/bookings', 'navigate');
  expect(await fallback.reply.mock.calls[0][0]).toBe(offline);
  expect(staticCache.match.mock.calls).toEqual([['/offline.html']]);
});

it('keeps API reads and mutations out of the offline worker', () => {
  const { fetchEvent } = worker();
  expect(fetchEvent('/api/nearby', 'cors').reply).not.toHaveBeenCalled();
  expect(fetchEvent('/bookings', 'navigate', 'POST').reply).not.toHaveBeenCalled();
});

it('enables saved names by the requested navigation, independent of the fallback document URL', async () => {
  const { network, staticCache, fetchEvent } = worker();
  network.mockRejectedValue(new Error('Offline'));
  staticCache.match.mockImplementation(async () => new Response('<body>Offline</body>'));
  const discover = fetchEvent('/explore', 'navigate');
  const desk = fetchEvent('/barber', 'navigate');
  expect(await (await discover.reply.mock.calls[0][0]).text()).toContain('data-offline-discovery');
  expect(await (await desk.reply.mock.calls[0][0]).text()).not.toContain('data-offline-discovery');
  expect(staticCache.put).not.toHaveBeenCalled();
});
