'use client';
/**
 * The prefs context and its hooks. The provider that fills it is `src/components/PrefsProvider.tsx`.
 * Kept apart from the provider so `src/lib/session.tsx` can read the translator without importing the
 * provider (which reads the session): that was the only circular import in the app.
 */
import { createContext, useContext } from 'react';
import { DEFAULT_PREFS, type Prefs } from './prefs';
import { translate, type Vars } from './i18n';

export type PrefsValue = {
  prefs: Prefs;
  appearanceLocked?: boolean;
  /** احلقلي's maintenance message while that switch is on (read with the look, in one app_flags call). */
  maintenance?: string | null;
  /** The Ehlaqly AI switches that are on for this account (`ai_admin`, `ai_barber`, `ai_customer`). */
  ai?: string[];
  /** Changes some settings: applied at once, saved on this device and (signed in) to the account. */
  setPrefs: (patch: Partial<Prefs>) => void;
  /** Saved to the account? null = not signed in. */
  synced: boolean | null;
  /** Arabic text in the person's language; null / undefined give ''. */
  t: (ar: string | null | undefined, vars?: Vars) => string;
};

export const PrefsCtx = createContext<PrefsValue | null>(null);

// outside the provider (tests, error pages, the boot screen): Arabic defaults
const FALLBACK: PrefsValue = { prefs: DEFAULT_PREFS, setPrefs: () => {}, synced: null, t: (ar, vars) => translate('ar', ar, vars) };

export function usePrefs(): PrefsValue {
  return useContext(PrefsCtx) ?? FALLBACK;
}

/** Just the translator. */
export const useT = () => usePrefs().t;
