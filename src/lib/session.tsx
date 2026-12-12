'use client';
import { useT } from '@/lib/prefs-context';
/**
 * The little bit of app state that lives on this device:
 * - `me`: a mirror of the REAL Supabase session (signed in? which role? name, phone), kept in line by
 *   SessionSync. Screens read it to pick the right page right away, before any network call.
 *   It is never trusted for data: the database rules (RLS + function checks) are the real protection.
 * - `location`: where the customer wants to look for barbers (their GPS position, an area they picked, or a spot on
 *   the map), or null: no location means no distances. Never a made-up default (Location System 2.0).
 *
 * Saved in localStorage and shared between open tabs (storage event).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import type { LocationSource } from './location';
import type { UserRole } from './types';
import { canPaintBeforeSession } from './session-boot';

export type StartupRole = UserRole | 'guest' | 'pending' | 'offline';
export type Me = { loggedIn: boolean; role: UserRole | null; name: string; phone: string };
export type Place = { lat: number; lng: number; label: string; source: LocationSource; accuracy?: number | null; at?: number };
type Saved = { v: 1; me: Me; location: Place | null; locationSet: boolean };

const KEY = 'ehlaqly:app';
const SIGNED_OUT: Me = { loggedIn: false, role: null, name: '', phone: '' };

const fresh = (): Saved => ({ v: 1, me: { ...SIGNED_OUT }, location: null, locationSet: false });

function validPlace(p: unknown): p is Place {
  const x = p as Place | null;
  return !!x && typeof x.label === 'string' && Number.isFinite(x.lat) && Number.isFinite(x.lng) && Math.abs(x.lat) <= 90 && Math.abs(x.lng) <= 180;
}

/** A saved state from before 2.0 kept the old default (Maadi) even with no choice: that is no location. */
function upgrade(s: Saved): Saved {
  if (!s.locationSet || !validPlace(s.location)) return { ...s, location: null, locationSet: false };
  const src = s.location.source;
  if (src === 'gps' || src === 'area' || src === 'map') return s;
  return { ...s, location: { ...s.location, source: s.location.label === 'مكانك دلوقتي' ? 'gps' : 'area' } };
}

/** Read the saved state, or start fresh. */
function load(): Saved {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as Saved;
      if (s?.v === 1 && s.me) return upgrade(s);
    }
  } catch { /* storage unavailable or broken: start fresh */ }
  return fresh();
}

interface Ctx {
  me: Me;
  startupRole: StartupRole;
  introDone: boolean;
  setIntroDone: (done: boolean) => void;
  setStartupRole: (value: StartupRole) => void;
  /** null = no location chosen: show no distances. */
  location: Place | null;
  locationSet: boolean;
  /** Mark this device signed in (after the real Supabase sign-in succeeded). */
  signIn: (me: Omit<Me, 'loggedIn'>) => void;
  /** Mark this device signed out (call sb().auth.signOut() first). */
  signOut: () => void;
  /** Returns an error message, or null. source: gps (exact), area or map (approximate). */
  setLocation: (lat: number, lng: number, label?: string, source?: LocationSource, accuracy?: number | null) => string | null;
  /** Browse without a location. */
  clearLocation: () => void;
}
const AppCtx = createContext<Ctx | null>(null);
// Public login may paint before storage loads, but its sign-in action must always be real.
const SignInCtx = createContext<Ctx['signIn'] | null>(null);

export function AppProvider({ children, extra }: { children: ReactNode; extra?: ReactNode }) {
  const [introDone, setIntroDone] = useState(false);
  const [startupRole, setStartupRole] = useState<StartupRole>('pending');
  const [state, setState] = useState<Saved | null>(null);
  const ref = useRef<Saved | null>(null);

  const commit = useCallback((next: Saved) => {
    ref.current = next;
    setState(next);
    try { localStorage.setItem(KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
  }, []);

  useEffect(() => {
    const init = load();
    ref.current = init;
    setState(init);
    // another tab signed in/out or changed the location
    const onStorage = (e: StorageEvent) => {
      if (e.key !== KEY || !e.newValue) return;
      try {
        const s = JSON.parse(e.newValue) as Saved;
        if (s?.v === 1 && s.me) { const u = upgrade(s); ref.current = u; setState(u); }
      } catch { /* ignore */ }
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, []);

  const signIn = useCallback((me: Omit<Me, 'loggedIn'>) => {
    const cur = ref.current ?? fresh();
    commit({ ...cur, me: { loggedIn: true, role: me.role, name: me.name, phone: me.phone } });
  }, [commit]);

  const signOut = useCallback(() => {
    const cur = ref.current ?? fresh();
    commit({ ...cur, me: { ...SIGNED_OUT } });
  }, [commit]);

  const setLocation = useCallback((lat: number, lng: number, label = 'مكانك دلوقتي', source: LocationSource = 'gps', accuracy: number | null = null) => {
    if (!(Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return 'المكان مش مظبوط.';
    const cur = ref.current ?? fresh();
    commit({ ...cur, location: { lat, lng, label, source, accuracy, at: Date.now() }, locationSet: true });
    return null;
  }, [commit]);
  const clearLocation = useCallback(() => {
    const cur = ref.current ?? fresh();
    commit({ ...cur, location: null, locationSet: false });
  }, [commit]);

  // one value per real change, so a re-render of this provider does not re-render every consumer
  const value = useMemo<Ctx | null>(() => state && {
    me: state.me, startupRole, setStartupRole, introDone, setIntroDone, location: state.location, locationSet: state.locationSet,
    signIn, signOut, setLocation, clearLocation,
  }, [state, startupRole, introDone, signIn, signOut, setLocation, clearLocation]);

  return (
    <AppCtx.Provider value={value}>
      <SignInCtx.Provider value={signIn}>
        <BootGate ready={!!state}>
          {children}
          {state && extra}
        </BootGate>
      </SignInCtx.Provider>
    </AppCtx.Provider>
  );
}

/**
 * Shows the boot screen until the saved state loads. Public pages for Google (area and shop pages) render on the
 * server without it: the context is null until it loads (useOptionalSession). Reads the path here, not in
 * AppProvider, so navigating re-renders only this gate and not every session consumer.
 */
function BootGate({ ready, children }: { ready: boolean; children: ReactNode }) {
  const t = useT();
  const pathname = usePathname();
  const open = canPaintBeforeSession(pathname);
  if (!ready && !open) {
    return (
      <div className="boot" aria-busy="true">
        <span className="pole" aria-hidden="true" />
        <span>{t('احلقلي')}</span>
      </div>
    );
  }
  return <>{children}</>;
}

/** The session, or null on pages rendered before it loads (public area pages on the server). */
export const useOptionalSession = () => useContext(AppCtx);

export function useSession() {
  const c = useContext(AppCtx);
  if (!c) throw new Error('useSession must be used inside AppProvider');
  return c;
}

/** Public login action, available even before the saved display state loads. */
export function useSessionSignIn() {
  const signIn = useContext(SignInCtx);
  if (!signIn) throw new Error('useSessionSignIn must be used inside AppProvider');
  return signIn;
}
