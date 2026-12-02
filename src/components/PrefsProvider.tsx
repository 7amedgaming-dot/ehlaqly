'use client';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useOptionalSession } from '@/lib/session';
import { applyPrefs, cleanPrefs, DEFAULT_PREFS, readPrefs, writePrefs, type Prefs } from '@/lib/prefs';
import { translate, type Vars } from '@/lib/i18n';
import { call, sbAvailable } from '@/lib/sb';

type Ctx = {
  prefs: Prefs;
  /** Changes some settings: applied at once, saved on this device and (signed in) to the account. */
  setPrefs: (patch: Partial<Prefs>) => void;
  /** Saved to the account? null = not signed in. */
  synced: boolean | null;
  /** Arabic text in the person's language; null / undefined give ''. */
  t: (ar: string | null | undefined, vars?: Vars) => string;
};
const PrefsCtx = createContext<Ctx | null>(null);

export function PrefsProvider({ children }: { children: ReactNode }) {
  const me = useOptionalSession()?.me ?? { loggedIn: false };
  const [prefs, setState] = useState<Prefs>(DEFAULT_PREFS);
  const [synced, setSynced] = useState<boolean | null>(null);
  const ref = useRef<Prefs>(DEFAULT_PREFS);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const commit = useCallback((p: Prefs) => { ref.current = p; setState(p); writePrefs(p); applyPrefs(p); }, []);

  // this device's copy first (the <head> script already painted it)
  useEffect(() => {
    commit(readPrefs());
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyPrefs(ref.current);
    mq.addEventListener('change', onChange);
    const onStorage = (e: StorageEvent) => { if (e.key === 'ehlaqly:prefs') { const p = readPrefs(); ref.current = p; setState(p); applyPrefs(p); } };
    window.addEventListener('storage', onStorage);
    return () => { mq.removeEventListener('change', onChange); window.removeEventListener('storage', onStorage); };
  }, [commit]);

  // signed in: the account's copy wins (it follows the person to other devices)
  useEffect(() => {
    if (!me.loggedIn || !sbAvailable) { setSynced(null); return; }
    let live = true;
    call<Record<string, unknown>>('my_settings').then((remote) => {
      if (!live) return;
      if (remote && Object.keys(remote).length) commit(cleanPrefs({ ...ref.current, ...remote }));
      setSynced(true);
    }).catch(() => { if (live) setSynced(false); });
    return () => { live = false; };
  }, [me.loggedIn, commit]);

  const setPrefs = useCallback((patch: Partial<Prefs>) => {
    const next = cleanPrefs({ ...ref.current, ...patch, notify: { ...ref.current.notify, ...(patch.notify ?? {}) } });
    commit(next);
    if (!me.loggedIn || !sbAvailable) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      call('settings_save', { p_prefs: ref.current }).then(() => setSynced(true)).catch(() => setSynced(false));
    }, 600);
  }, [commit, me.loggedIn]);

  const t = useCallback((ar: string | null | undefined, vars?: Vars) => translate(prefs.lang, ar, vars), [prefs.lang]);

  return <PrefsCtx.Provider value={{ prefs, setPrefs, synced, t }}>{children}</PrefsCtx.Provider>;
}

export function usePrefs(): Ctx {
  const c = useContext(PrefsCtx);
  if (c) return c;
  // outside the provider (tests, error pages): Arabic defaults
  return { prefs: DEFAULT_PREFS, setPrefs: () => {}, synced: null, t: (ar, vars) => translate('ar', ar, vars) };
}

/** Just the translator. */
export const useT = () => usePrefs().t;
