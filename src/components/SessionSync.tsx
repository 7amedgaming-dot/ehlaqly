'use client';
import { useEffect } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useSession } from '@/lib/session';
import { myProfile, sb, sbAvailable, whoami } from '@/lib/sb';

/**
 * Keeps this device's sign-in mirror (read by the home page, the bottom bar and the role gates) in line
 * with the REAL Supabase session. Signed in on this device → marked signed in with the right role, even
 * on a new phone; signed out → marked signed out.
 * Opening the app on the home page takes a signed-in barber to their desk and the admin to the panel
 * (once per visit, so they can still come back to the home page).
 */
export default function SessionSync() {
  const { me, signIn, signOut } = useSession();
  const loggedIn = me.loggedIn;
  const role = me.role;
  const pathname = usePathname();
  const router = useRouter();

  useEffect(() => {
    if (!loggedIn || pathname !== '/') return;
    const to = role === 'barber' ? '/barber' : role === 'admin' ? '/admin' : null;
    if (!to) return;
    try { if (sessionStorage.getItem('ehlaqly:routed') === '1') return; sessionStorage.setItem('ehlaqly:routed', '1'); } catch { return; }
    router.replace(to);
  }, [loggedIn, role, pathname, router]);

  useEffect(() => {
    if (!sbAvailable) return;
    let alive = true;
    const sync = async () => {
      const { data } = await sb().auth.getSession();
      if (!alive) return;
      if (!data.session) { if (loggedIn) signOut(); return; }
      if (loggedIn) return;
      const [who, prof] = await Promise.all([whoami().catch(() => null), myProfile().catch(() => null)]);
      if (!alive || !who) return;
      const r = who.is_admin ? 'admin' : prof?.role === 'barber' ? 'barber' : 'customer';
      signIn({ role: r, name: prof?.full_name ?? '', phone: prof?.phone ?? '' });
    };
    void sync();
    const { data: sub } = sb().auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') void sync(); });
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, [loggedIn, signIn, signOut]);

  return null;
}
