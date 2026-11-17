'use client';
import { useEffect } from 'react';
import { useApp } from '@/lib/store';
import { login, logout } from '@/lib/actions';
import { myProfile, sb, sbAvailable, whoami } from '@/lib/sb';

/**
 * Keeps the app's sign-in state (still read by a few older screens: the home page, the bottom bar,
 * role gates) in line with the REAL Supabase session. Signed in on this device → marked signed in
 * with the right role, even on a new phone; signed out → marked signed out.
 */
export default function SessionSync() {
  const { s, dispatch } = useApp();
  const loggedIn = s.me.loggedIn;

  useEffect(() => {
    if (!sbAvailable) return;
    let alive = true;
    const sync = async () => {
      const { data } = await sb().auth.getSession();
      if (!alive) return;
      if (!data.session) { if (loggedIn) dispatch((st) => { logout(st); return null; }); return; }
      if (loggedIn) return;
      const [me, prof] = await Promise.all([whoami().catch(() => null), myProfile().catch(() => null)]);
      if (!alive || !me) return;
      const role = me.is_admin ? 'admin' : prof?.role === 'barber' ? 'barber' : 'customer';
      dispatch((st) => {
        if (role === 'customer') login(st, { name: prof?.full_name ?? '', phone: prof?.phone ?? '' });
        else Object.assign(st.me, { loggedIn: true, role, name: prof?.full_name ?? '', phone: prof?.phone ?? '' });
        return null;
      });
    };
    void sync();
    const { data: sub } = sb().auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_IN' || ev === 'SIGNED_OUT') void sync(); });
    return () => { alive = false; sub.subscription.unsubscribe(); };
  }, [loggedIn, dispatch]);

  return null;
}
