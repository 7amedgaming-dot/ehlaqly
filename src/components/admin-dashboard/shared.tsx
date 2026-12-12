'use client';
import { uiLocale } from '@/lib/i18n';
import { useEffect, useState } from 'react';
import { sbAvailable, whoami } from '@/lib/sb';

export const n = (x: number | null | undefined) => (x ?? 0).toLocaleString(uiLocale());

export const day = (iso: string) => new Date(iso).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', timeZone: 'Africa/Cairo' });

/** Renders children only for the real admin account. */
export function useAdmin() {
  const [ok, setOk] = useState<boolean | null>(null);
  useEffect(() => { if (!sbAvailable) { setOk(false); return; } void whoami().then((me) => setOk(!!me?.is_admin)).catch(() => setOk(false)); }, []);
  return ok;
}
