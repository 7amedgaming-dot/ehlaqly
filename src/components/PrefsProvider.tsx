'use client';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useOptionalSession } from '@/lib/session';
import { applyPrefs, cleanPrefs, DEFAULT_PREFS, readPrefs, writePrefs, type Prefs } from '@/lib/prefs';
import { englishReady, loadEnglish, translate, type Vars } from '@/lib/i18n';
import { call, sbAvailable } from '@/lib/sb';
import { APPEARANCE_FLAG, cacheAppearance, cachedAppearance, effectiveAppearance, readAppearance, type Appearance } from '@/lib/appearance-policy';
import { PrefsCtx, type PrefsValue } from '@/lib/prefs-context';
import GlassLight from './GlassLight';

/** Fills the prefs context. Read it with `usePrefs` / `useT` from `@/lib/prefs-context`. */
export function PrefsProvider({ children }: { children: ReactNode }) {
  const loggedIn = useOptionalSession()?.me.loggedIn ?? false;
  const [prefs, setState] = useState<Prefs>(DEFAULT_PREFS);
  const [synced, setSynced] = useState<boolean | null>(null);
  const ref = useRef<Prefs>(DEFAULT_PREFS);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [appearance, setAppearance] = useState<Appearance | null>(null);
  const appearanceRef = useRef<Appearance | null>(null);
  const [maintenance, setMaintenance] = useState<string | null>(null);
  const [aiOn, setAiOn] = useState('');   // the names joined, so an unchanged minute check renders nothing
  useEffect(() => {
    if (!sbAvailable) return;
    let live = true, pending = false;
    const refresh = async () => {
      if (pending || document.visibilityState === 'hidden') return;
      pending = true;
      try {
        const flags = await call<Record<string, unknown>>('app_flags');
        if (live) {
          const m = flags?.maintenance as { on?: boolean; message?: string } | undefined;
          setAiOn(Object.keys(flags ?? {}).filter((k) => k.startsWith('ai_') && (flags[k] as { on?: boolean } | null)?.on).sort().join(','));
          setMaintenance(m?.on ? m.message ?? null : null);
          const policy = readAppearance(flags?.[APPEARANCE_FLAG]);
          appearanceRef.current = policy; setAppearance(policy); cacheAppearance(policy);
          applyPrefs(effectiveAppearance(ref.current, policy));
        }
      } catch { /* retain the last successfully fetched policy while offline */ }
      finally { pending = false; }
    };
    void refresh();
    const interval = setInterval(() => void refresh(), 60_000);
    window.addEventListener('online', refresh);
    window.addEventListener('focus', refresh);
    window.addEventListener('ehlaqly:appearance-changed', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => { live = false; clearInterval(interval);
      window.removeEventListener('online', refresh); window.removeEventListener('focus', refresh);
      window.removeEventListener('ehlaqly:appearance-changed', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [loggedIn]);

  const commit = useCallback((p: Prefs) => { ref.current = p; setState(p); writePrefs(p); applyPrefs(effectiveAppearance(p, appearanceRef.current)); }, []);

  // this device's copy first (the <head> script already painted it)
  useEffect(() => {
    const cached = cachedAppearance();
    appearanceRef.current = cached; setAppearance(cached);
    commit(readPrefs());
    const mq = matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => applyPrefs(effectiveAppearance(ref.current, appearanceRef.current));
    mq.addEventListener('change', onChange);
    const onStorage = (e: StorageEvent) => { if (e.key === 'ehlaqly:prefs') { const p = readPrefs(); ref.current = p; setState(p); applyPrefs(effectiveAppearance(p, appearanceRef.current)); } };
    window.addEventListener('storage', onStorage);
    return () => { mq.removeEventListener('change', onChange); window.removeEventListener('storage', onStorage); };
  }, [commit]);

  // signed in: the account's copy wins (it follows the person to other devices)
  useEffect(() => {
    if (!loggedIn || !sbAvailable) { setSynced(null); return; }
    let live = true;
    call<Record<string, unknown>>('my_settings').then((remote) => {
      if (!live) return;
      if (remote && Object.keys(remote).length) commit(cleanPrefs({ ...ref.current, ...remote }));
      setSynced(true);
    }).catch(() => { if (live) setSynced(false); });
    return () => { live = false; };
  }, [loggedIn, commit]);

  const setPrefs = useCallback((patch: Partial<Prefs>) => {
    const allowed = appearanceRef.current ? { ...patch, theme: ref.current.theme, style: ref.current.style } : patch;
    const next = cleanPrefs({ ...ref.current, ...allowed, notify: { ...ref.current.notify, ...(patch.notify ?? {}) } });
    commit(next);
    if (!loggedIn || !sbAvailable) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      call('settings_save', { p_prefs: ref.current }).then(() => setSynced(true)).catch(() => setSynced(false));
    }, 600);
  }, [commit, loggedIn]);

  // English: load the dictionary the first time it is needed, then make a new t so screens re-render in English
  const [enReady, setEnReady] = useState(englishReady);
  useEffect(() => {
    if (prefs.lang !== 'en' || enReady) return;
    let live = true;
    loadEnglish().then(() => { if (live) setEnReady(true); }).catch(() => { /* offline: stays Arabic, retried on the next change */ });
    return () => { live = false; };
  }, [prefs.lang, enReady]);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- enReady makes a new t once English arrives
  const t = useCallback((ar: string | null | undefined, vars?: Vars) => translate(prefs.lang, ar, vars), [prefs.lang, enReady]);

  // one value per real change, so a re-render of this provider does not re-render every consumer
  const value = useMemo<PrefsValue>(() => ({ prefs: effectiveAppearance(prefs, appearance), appearanceLocked: !!appearance, maintenance, ai: aiOn.split(','), setPrefs, synced, t }), [prefs, appearance, maintenance, aiOn, setPrefs, synced, t]);
  return <PrefsCtx.Provider value={value}><GlassLight on={value.prefs.style === 'glass'} />{children}</PrefsCtx.Provider>;
}
