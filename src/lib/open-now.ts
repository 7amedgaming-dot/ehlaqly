/** Admin 4.0 (4.2أ): anonymous «open now» counts. Only the kind of user leaves the browser, once per five minutes. */
export const OPEN_KINDS = ['customer', 'barber', 'visitor'] as const;
export type OpenKind = typeof OPEN_KINDS[number];

const SLOT_MS = 5 * 60_000;   // the same five minutes as open_now_count()
const KEY = 'ehlaqly:open';
export const openSlot = (now: number) => Math.floor(now / SLOT_MS);

/** The kind from the device's own copy of the session (session.tsx). Null = the admin team, which is not counted. */
export function openKind(saved: string | null): OpenKind | null {
  let me: { loggedIn?: unknown; role?: unknown } | undefined;
  try { me = (JSON.parse(saved ?? 'null') as { me?: typeof me } | null)?.me; } catch { /* broken: signed out */ }
  if (!me?.loggedIn) return 'visitor';
  return me.role === 'admin' ? null : me.role === 'barber' ? 'barber' : 'customer';
}

/** Counts this device while Ehlaqly is on its screen, once per five minutes for all its tabs. Returns the clean-up. */
export function watchOpen(): () => void {
  const count = () => {
    if (document.visibilityState !== 'visible' || location.pathname.startsWith('/admin')) return;
    try {
      const slot = String(openSlot(Date.now()));
      if (localStorage.getItem(KEY) === slot) return;
      const kind = openKind(localStorage.getItem('ehlaqly:app'));
      if (!kind) return;
      localStorage.setItem(KEY, slot);
      navigator.sendBeacon?.('/api/open', JSON.stringify({ kind }));
    } catch { /* storage blocked: not counted, rather than counted every time */ }
  };
  // a short wait first, so the session is restored and a page closed at once is not «open»
  const first = setTimeout(count, 10_000), every = setInterval(count, 60_000);
  document.addEventListener('visibilitychange', count);
  return () => { clearTimeout(first); clearInterval(every); document.removeEventListener('visibilitychange', count); };
}
