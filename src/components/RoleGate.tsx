'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useOptionalSession, useSession } from '@/lib/session';
import { HOME_OF, canOpen } from '@/lib/auth';
import type { UserRole } from '@/lib/types';

/**
 * Opens a page only for its own system. Anyone else is sent to their own system, or to that
 * system's sign-in. This is the screen-level check; the database rules (RLS + function checks) are the
 * real protection, so changing the URL or browser values never shows another system's data.
 */
export default function RoleGate({ role, children }: { role: Exclude<UserRole, 'customer'>; children: React.ReactNode }) {
  const { me } = useSession();
  const router = useRouter();
  const ok = canOpen(me.role, me.loggedIn, role);   // the owner's admin account opens every system
  useEffect(() => {
    if (ok) return;
    if (me.loggedIn && me.role && me.role !== role) router.replace(HOME_OF[me.role]);
    else router.replace(role === 'admin' ? `/admin/login${location.hash}` : '/login?as=barber&mode=signin');
  }, [ok, me.loggedIn, me.role, role, router]);
  return ok ? <>{children}</> : null;
}

/**
 * Customer pages: a signed-in barber goes to their own system instead. Guests and the admin may browse.
 * «?preview=1» lets a barber look at their own shop / profile page as a customer sees it (the database
 * decides what the page may load; the page shows a «دي معاينة» bar and no booking).
 */
export function CustomerOnly({ children }: { children: React.ReactNode }) {
  // public shop pages paint before the saved state loads (no session yet): show them as to a guest until it does
  const me = useOptionalSession()?.me ?? { loggedIn: false, role: null };
  const router = useRouter();
  const preview = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('preview') === '1';
  const other = !preview && !canOpen(me.role, me.loggedIn, 'customer') && me.role;
  useEffect(() => { if (other) router.replace(HOME_OF[other]); }, [other, router]);
  return other ? null : <>{children}</>;
}
