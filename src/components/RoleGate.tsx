'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/lib/store';
import { HOME_OF } from '@/lib/auth';
import type { UserRole } from '@/lib/types';

/**
 * Opens a page only for its own system. Anyone else is sent to their own system, or to that
 * system's sign-in. This is the screen-level check; in production the database rules (RLS) are the
 * real protection, so changing the URL or browser values never shows another system's data.
 */
export default function RoleGate({ role, children }: { role: Exclude<UserRole, 'customer'>; children: React.ReactNode }) {
  const { s } = useApp();
  const router = useRouter();
  const me = s.me;
  const ok = me.loggedIn && me.role === role && (role !== 'barber' || (!!me.shopId && s.shops.some((x) => x.id === me.shopId)));
  useEffect(() => {
    if (ok) return;
    if (me.loggedIn && me.role && me.role !== role) router.replace(HOME_OF[me.role]);
    else router.replace(role === 'admin' ? '/admin/login' : '/login?as=barber&mode=signin');
  }, [ok, me.loggedIn, me.role, role, router]);
  return ok ? <>{children}</> : null;
}

/** Customer pages: a signed-in barber or admin goes to their own system instead. Guests may browse. */
export function CustomerOnly({ children }: { children: React.ReactNode }) {
  const { s } = useApp();
  const router = useRouter();
  const other = s.me.loggedIn && s.me.role !== 'customer' && s.me.role;
  useEffect(() => { if (other) router.replace(HOME_OF[other]); }, [other, router]);
  return other ? null : <>{children}</>;
}
