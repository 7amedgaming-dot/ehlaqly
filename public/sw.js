/*
 * احلقلي service worker.
 * - Opens fast: the app's built files (/_next/static, hashed, never change) are kept on the phone.
 * - Live pages and API responses are never stored by the worker. Offline navigations show the fallback.
 * - Drafts stay in the browser's existing draft storage; the worker never queues an action.
 * - Ready for notifications ("leave now", "your turn"): shows a push message and opens the right page on tap.
 * Bump VERSION when this file changes.
 */
const VERSION = 'v6';
const STATIC = `ehlaqly-static-${VERSION}`;
const PRECACHE = ['/offline.html', '/offline-nearby.js', '/icons/icon-192.png', '/icon.svg', '/manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(STATIC).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

async function clearLegacyCaches() {
  const keys = await caches.keys();
  await Promise.all(keys.filter((key) => key.startsWith('ehlaqly-') && key !== STATIC).map((key) => caches.delete(key)));
}

self.addEventListener('activate', (event) => {
  event.waitUntil(clearLegacyCaches().then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  // Built files have a hash in their name: keep them, they never change.
  if (url.pathname === '/offline-nearby.js' || url.pathname.startsWith('/_next/static/') || url.pathname.startsWith('/icons/')) {
    event.respondWith((async () => {
      const cache = await caches.open(STATIC);
      const cached = await cache.match(req);
      if (cached) return cached;
      const response = await fetch(req);
      if (response.ok) await cache.put(req, response.clone()).catch(() => {});
      return response;
    })());
    return;
  }

  // Do not replay a live page from either Cache Storage or the browser HTTP cache.
  if (req.mode === 'navigate') {
    // A request still running in the previous worker can recreate its cache after activation.
    event.waitUntil(clearLegacyCaches().catch(() => {}));
    event.respondWith(
      fetch(req, { cache: 'no-store' }).catch(async () => {
        const cache = await caches.open(STATIC);
        const fallback = await cache.match('/offline.html');
        if (!fallback) return Response.error();
        if (!['/', '/explore'].includes(url.pathname)) return fallback;
        const headers = new Headers(fallback.headers);
        headers.delete('content-encoding');
        headers.delete('content-length');
        const html = (await fallback.text()).replace('<body>', '<body data-offline-discovery>');
        return new Response(html, { headers });
      }),
    );
  }
});

/* ---------- notifications ---------- */
self.addEventListener('push', (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch { data = { body: event.data && event.data.text() }; }
  const title = data.title || 'احلقلي';
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || '',
    icon: '/icons/icon-192.png',
    badge: '/icons/icon-192.png',
    dir: 'rtl',
    lang: 'ar',
    tag: data.tag || 'ehlaqly',
    renotify: true,
    silent: data.quiet === true,
    vibrate: data.buzz === false ? [] : [200, 100, 200],
    data: { url: data.url || '/bookings' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const target = new URL((event.notification.data && event.notification.data.url) || '/bookings', self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((wins) => {
      const open = wins.find((w) => w.url.startsWith(self.location.origin));
      if (open) { open.focus(); return open.navigate(target); }
      return self.clients.openWindow(target);
    }),
  );
});
