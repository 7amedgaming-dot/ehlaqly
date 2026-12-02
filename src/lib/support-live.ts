'use client';
import { useEffect, useState } from 'react';
import { call, sbAvailable } from '@/lib/sb';
import { SUPPORT } from '@/lib/support';

export type Support = { whatsapp: string | null; email: string | null };

/**
 * احلقلي's support WhatsApp and e-mail, as the admin set them (support_contacts, master plan R24.3).
 * Read once per page load; until it arrives, or when the database can't be reached, the built-in
 * contacts in support.ts are used so the buttons never disappear.
 */
let cached: Support | null = null;
let pending: Promise<Support> | null = null;

export function loadSupport(): Promise<Support> {
  if (cached) return Promise.resolve(cached);
  if (!sbAvailable) return Promise.resolve(SUPPORT);
  pending ??= call<{ whatsapp?: string; email?: string }>('support_contacts')
    .then((s) => (cached = { whatsapp: s?.whatsapp?.replace(/\D/g, '') || null, email: s?.email || null }))
    .catch(() => { pending = null; return SUPPORT; });
  return pending;
}

/** Forget the read copy (after the admin saves new contacts). */
export function resetSupport() { cached = null; pending = null; }

export function useSupport(): Support {
  const [s, setS] = useState<Support>(cached ?? SUPPORT);
  useEffect(() => { let live = true; void loadSupport().then((x) => { if (live) setS(x); }); return () => { live = false; }; }, []);
  return s;
}
