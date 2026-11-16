'use client';
import { useEffect, useRef } from 'react';

/**
 * Refreshes live data every `ms` while the page is on screen. Stops while the tab/app is in the
 * background (no wasted database calls), and refreshes at once when it comes back. With `hiddenMs`
 * it keeps going in the background, slower (the barber desk must still ring for new requests).
 * Calls never overlap: a slow answer skips the next tick instead of piling up.
 */
export function usePoll(load: () => unknown, ms: number, enabled = true, hiddenMs?: number) {
  const fn = useRef(load);
  fn.current = load;
  useEffect(() => {
    if (!enabled) return;
    let busy = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    const run = async () => {
      if (busy) return;
      busy = true;
      try { await fn.current(); } catch { /* the page shows its own error */ } finally { busy = false; }
    };
    const start = (every: number) => { if (timer) clearInterval(timer); timer = setInterval(run, every); };
    const stop = () => { if (timer) { clearInterval(timer); timer = null; } };
    const onVis = () => {
      if (document.hidden) { if (hiddenMs) start(hiddenMs); else stop(); }
      else { void run(); start(ms); }
    };
    void run();
    if (!document.hidden) start(ms); else if (hiddenMs) start(hiddenMs);
    document.addEventListener('visibilitychange', onVis);
    return () => { stop(); document.removeEventListener('visibilitychange', onVis); };
  }, [ms, enabled, hiddenMs]);
}
