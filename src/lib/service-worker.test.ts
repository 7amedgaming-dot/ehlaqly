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
    keys: vi.fn(async () => ['ehlaqly-pages-v3', 'ehlaqly-static-v5', 'other-app']),
    delete: vi.fn(async () => true),
  };
  const claim = vi.fn(async () => {});
  const showNotification = vi.fn(async (_title: string, _options: Record<string, unknown>) => {});
  runInNewContext(source, {
    caches, fetch: network, URL, Response,
    self: {
      location: { origin: 'https://ehlaqly.test' },
      clients: { claim },
      registration: { showNotification },
      addEventListener: (name: string, handler: (event: unknown) => void) => events.set(name, handler),
    },
  });
  const fetchEvent = (path: string, mode: string, method = 'GET') => {
    const reply = vi.fn<(response: Promise<Response>) => void>();
    const request = { url: 'https://ehlaqly.test' + path, mode, method };
    events.get('fetch')!({ request, respondWith: reply, waitUntil: vi.fn() });
    return { reply, request };
  };
  return { events, claim, caches, staticCache, network, fetchEvent, showNotification };
}

it('purges the legacy navigation cache before controlling existing tabs', async () => {
  const { events, caches, claim } = worker();
  const waitUntil = vi.fn<(task: Promise<void>) => void>();
  events.get('activate')!({ waitUntil });
  await waitUntil.mock.calls[0][0];
  expect(caches.delete.mock.calls).toEqual([['ehlaqly-pages-v3']]);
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

it('never asks for a vibration on a silent notification: the browser would show nothing at all', () => {
  const { events, showNotification } = worker();
  const options = (data: object) => {
    events.get('push')!({ data: { json: () => ({ title: 'دورك', ...data }) }, waitUntil: vi.fn() });
    return showNotification.mock.lastCall![1];
  };
  for (const buzz of [true, false]) {
    expect(options({ quiet: true, buzz })).toMatchObject({ silent: true });
    expect(options({ quiet: true, buzz })).not.toHaveProperty('vibrate');
  }
  expect(options({ quiet: false, buzz: false })).toMatchObject({ vibrate: [] });
  expect(options({})).toMatchObject({ vibrate: [200, 100, 200] });
});
