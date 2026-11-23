'use client';
/**
 * The little bit of app state that lives on this device:
 * - `me`: a mirror of the REAL Supabase session (signed in? which role? name, phone), kept in line by
 *   SessionSync. Screens read it to pick the right page right away, before any network call.
 *   It is never trusted for data: the database rules (RLS + function checks) are the real protection.
 * - `location`: where the customer wants to look for barbers (their GPS position or an area they picked).
 *
 * Saved in localStorage and shared between open tabs (storage event). Replaces the old demo store
 * (`ehlaqly:state`); the useful parts of an old saved state are carried over once.
 */
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { HOME } from './catalog';
import type { UserRole } from './types';

export type Me = { loggedIn: boolean; role: UserRole | null; name: string; phone: string };
export type Place = { lat: number; lng: number; label: string };
type Saved = { v: 1; me: Me; location: Place; locationSet: boolean };

const KEY = 'ehlaqly:app';
const OLD_KEY = 'ehlaqly:state';
const SIGNED_OUT: Me = { loggedIn: false, role: null, name: '', phone: '' };
const ROLES: UserRole[] = ['customer', 'barber', 'admin'];

const fresh = (): Saved => ({ v: 1, me: { ...SIGNED_OUT }, location: { ...HOME }, locationSet: false });

function validPlace(p: unknown): p is Place {
  const x = p as Place | null;
  return !!x && typeof x.label === 'string' && Math.abs(x.lat) <= 90 && Math.abs(x.lng) <= 180;
}

/** Read the saved state, or carry over the useful parts of the old demo store once. */
function load(): Saved {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = JSON.parse(raw) as Saved;
      if (s?.v === 1 && s.me && validPlace(s.location)) return s;
    }
  } catch { /* storage unavailable or broken: start fresh */ }
  const next = fresh();
  try {
    const old = localStorage.getItem(OLD_KEY);
    if (old) {
      const o = JSON.parse(old) as { me?: { loggedIn?: boolean; role?: UserRole | null; name?: string; phone?: string; location?: unknown; locationSet?: boolean } };
      const m = o.me;
      if (m) {
        const role = m.role && ROLES.includes(m.role) ? m.role : null;
        if (m.loggedIn && role) next.me = { loggedIn: true, role, name: String(m.name ?? ''), phone: String(m.phone ?? '') };
        if (validPlace(m.location)) { next.location = m.location; next.locationSet = !!m.locationSet; }
      }
      localStorage.removeItem(OLD_KEY);
    }
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch { /* storage unavailable */ }
  return next;
}

interface Ctx {
  me: Me;
  location: Place;
  locationSet: boolean;
  /** Mark this device signed in (after the real Supabase sign-in succeeded). */
  signIn: (me: Omit<Me, 'loggedIn'>) => void;
  /** Mark this device signed out (call sb().auth.signOut() first). */
  signOut: () => void;
  /** Returns an error message, or null. */
  setLocation: (lat: number, lng: number, label?: string) => string | null;
}
const AppCtx = createContext<Ctx | null>(null);

export function AppProvider({ children, extra }: { children: ReactNode; extra?: ReactNode }) {
  const pathname = usePathname();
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
        if (s?.v === 1 && s.me && validPlace(s.location)) { ref.current = s; setState(s); }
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

  const setLocation = useCallback((lat: number, lng: number, label = 'مكانك دلوقتي') => {
    if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return 'المكان مش مظبوط.';
    const cur = ref.current ?? fresh();
    commit({ ...cur, location: { lat, lng, label }, locationSet: true });
    return null;
  }, [commit]);

  // Public pages for Google (area pages) render on the server without the saved state.
  if (!state && (pathname?.startsWith('/area/') || pathname === '/app')) return <>{children}</>;
  if (!state) {
    return (
      <div className="boot" aria-busy="true">
        <span className="pole" aria-hidden="true" />
        <span>احلقلي</span>
      </div>
    );
  }
  return (
    <AppCtx.Provider value={{ me: state.me, location: state.location, locationSet: state.locationSet, signIn, signOut, setLocation }}>
      {children}
      {extra}
    </AppCtx.Provider>
  );
}

export function useSession() {
  const c = useContext(AppCtx);
  if (!c) throw new Error('useSession must be used inside AppProvider');
  return c;
}
