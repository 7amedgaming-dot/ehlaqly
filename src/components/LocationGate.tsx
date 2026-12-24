'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { useOptionalSession, type Place } from '@/lib/session';
import { GPS_REFRESH_INTERVAL_MS, locationMoved, type GpsFail } from '@/lib/location';
import { blockedBy, findPlace, mayReadQuietly, readPlace, readStatus, watchPermission, type Blocked, type LocationStatus } from '@/lib/location-status';
import LocationSheet, { type LocationStep } from './LocationSheet';

/**
 * The location question of the customer app, in one place (one sheet at a time).
 * - Every new open checks the permission and the device's location service first, and asks only for a switch that is really off.
 *   Both on: no sheet at all; the saved place is shown at once and refreshed behind it.
 * - A slow GPS, a failed reading, no internet or a failed check is never a reason to ask.
 * - «مش دلوقتي» and choosing an area put it off for this open only (sessionStorage).
 * - Back from the settings it checks again by itself. Once both were on, switching one off asks again even in the same open.
 * - It asks only on the four main screens, never over a shop page or a booking.
 */
const LATER_KEY = 'ehlaqly:location-later';
/** «تصفح من غير موقع» chosen on purpose: never fill the place in without being asked. */
export const BROWSE_KEY = 'ehlaqly:browse-without-location';
const SCREENS = ['/', '/explore', '/bookings', '/account'];
const RADAR_MIN_MS = 1100;   // a stored reading answers at once; the radar should not just flash
const SUCCESS_MS = 1700;

const has = (store: () => Storage, key: string) => { try { return store().getItem(key) === '1'; } catch { return false; } };
const put = (store: () => Storage, key: string, on: boolean) => {
  try { if (on) store().setItem(key, '1'); else store().removeItem(key); } catch { /* storage unavailable */ }
};
const session = () => sessionStorage;
const local = () => localStorage;

type Gate = {
  /** The person tapped «استخدم موقعي». */
  start: () => void;
  /** Put off for this open: show the shops without a place. */
  later: boolean;
  /** Goes up each time a place is chosen in the sheet, so the list can start over from it. */
  chosen: number;
};
const GateCtx = createContext<Gate>({ start: () => {}, later: false, chosen: 0 });
export const useLocationGate = () => useContext(GateCtx);

export default function LocationGate({ children }: { children: ReactNode }) {
  const app = useOptionalSession();
  const path = usePathname();
  const place = app?.location ?? null;
  const setLocation = app?.setLocation;
  // the role first: a barber's app passes through here for a moment on its way to the desk
  const ready = !!app && app.introDone && app.startupRole !== 'pending' && SCREENS.includes(path);

  const [step, setStep] = useState<LocationStep | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<{ reason: GpsFail; status: LocationStatus } | null>(null);
  const [later, setLater] = useState(false);
  const [chosen, setChosen] = useState(0);
  useEffect(() => { setLater(has(session, LATER_KEY)); }, []);

  const now = useRef({ step, place });
  now.current = { step, place };
  const run = useRef(0);   // the current reading; closing or starting another one drops its answer
  const working = useRef(false);

  const putOff = useCallback((on: boolean) => { put(session, LATER_KEY, on); setLater(on); }, []);
  const close = useCallback(() => {
    run.current += 1;
    working.current = false;
    setBusy(false); setStep(null); setFailure(null);
  }, []);
  const dismiss = useCallback(() => {
    if (now.current.step !== 'success') putOff(true);
    close();
  }, [close, putOff]);

  const find = useCallback(async () => {
    if (!setLocation) return;
    const mine = ++run.current;
    const current = () => run.current === mine;
    working.current = true;
    setBusy(true);
    let since = 0;
    const r = await findPlace(() => { if (current() && !since) { since = Date.now(); setStep('locating'); } })
      .catch(() => ({ ok: false as const, reason: 'unavailable' as const, blocked: null, status: { permission: 'unknown', gps: null, sure: false } as LocationStatus }));
    if (since) await new Promise((done) => setTimeout(done, Math.max(0, RADAR_MIN_MS - (Date.now() - since))));
    if (!current()) return;
    working.current = false;
    setBusy(false);
    if (!r.ok) {
      setFailure({ reason: r.reason, status: r.status });
      setStep(r.blocked ?? 'weak');
      return;
    }
    setFailure(null);
    putOff(false);
    put(local, BROWSE_KEY, false);
    setLocation(r.lat, r.lng, 'مكانك دلوقتي', 'gps', r.accuracy);
    setChosen((n) => n + 1);
    setStep('success');
  }, [putOff, setLocation]);

  useEffect(() => {
    if (step !== 'success') return;
    const timer = setTimeout(close, SUCCESS_MS);
    return () => clearTimeout(timer);
  }, [step, close]);

  useEffect(() => {
    if (!ready || !setLocation) return;
    let active = true;
    let checking = false;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const idle = () => active && !working.current && document.visibilityState === 'visible';

    const ask = (why: Blocked) => {
      if (has(session, LATER_KEY) || now.current.step) return;
      // another sheet is up (new terms, rating…): wait for it
      if (document.querySelector('.sheet-back')) { clearTimeout(retry); retry = setTimeout(() => void check(), 1500); return; }
      setStep(why);
    };
    const check = async () => {
      if (checking || !idle()) return;
      checking = true;
      try {
        const status = await readStatus();
        if (!idle()) return;
        const why = blockedBy(status);
        const open = now.current.step;
        if (open) {   // the sheet waits for a switch: maybe the person just came back from the settings
          if (open !== 'permission' && open !== 'gps') return;
          if (!why && status.permission === 'granted') void find();
          else if (why && why !== open) setStep(why);
          return;
        }
        if (why) { ask(why); return; }
        const here = now.current.place;
        const wanted = here ? here.source === 'gps' : !has(local, BROWSE_KEY);
        if (status.gps) putOff(false);
        if (!wanted || !mayReadQuietly(status, !!here)) return;
        const r = await readPlace();
        if (!idle() || now.current.step) return;
        if (!r.ok) { if (r.blocked) ask(r.blocked); return; }
        putOff(false);
        const from: Place | null = now.current.place;
        if (from ? from.source === 'gps' && locationMoved(from, r) : wanted) {
          setLocation(r.lat, r.lng, from?.label ?? 'مكانك دلوقتي', 'gps', r.accuracy);
        }
      } finally { checking = false; }
    };
    const run = () => void check();
    run();
    const timer = setInterval(() => { if (now.current.place?.source === 'gps') run(); }, GPS_REFRESH_INTERVAL_MS);
    const unwatch = watchPermission(run);
    document.addEventListener('visibilitychange', run);
    window.addEventListener('online', run);
    return () => {
      active = false;
      clearTimeout(retry);
      clearInterval(timer);
      unwatch();
      document.removeEventListener('visibilitychange', run);
      window.removeEventListener('online', run);
    };
  }, [ready, find, putOff, setLocation]);

  const gate = useMemo<Gate>(() => ({
    // someone who already allowed it goes straight to the radar
    start: () => { void readStatus().then((s) => { setStep(blockedBy(s) ?? 'locating'); void find(); }); },
    later, chosen,
  }), [find, later, chosen]);
  return (
    <GateCtx.Provider value={gate}>
      {children}
      {step && ready && <LocationSheet step={step} busy={busy} failure={failure} selected={place?.label}
        onFind={() => void find()} onClose={dismiss}
        onManual={() => { run.current += 1; working.current = false; setBusy(false); setStep('area'); }}
        onArea={(a) => {
          setLocation?.(a.lat, a.lng, a.name, 'area');
          put(local, BROWSE_KEY, false);
          setChosen((n) => n + 1);
          dismiss();
        }} />}
    </GateCtx.Provider>
  );
}
