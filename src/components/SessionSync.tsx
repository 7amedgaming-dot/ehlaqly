'use client';
import { useEffect } from 'react';
import { useSession } from '@/lib/session';
import { cairoToday } from '@/lib/admin-period';
import { call, sb, sbAvailable } from '@/lib/sb';

/** Restore the role from Supabase and keep the local display state in sync. */
export default function SessionSync() {
  const { signIn, signOut, setStartupRole } = useSession();

  useEffect(() => {
    if (!sbAvailable) { setStartupRole('guest'); return; }
    const client = sb();
    let active = true;
    let revision = 0;
    let pending: ReturnType<typeof setTimeout> | undefined;
    // One record per account per day, and only while somebody is really using the app (activity_ping).
    let user = '';
    let pinged = '';
    let retryAt = 0;
    const ping = () => {
      const key = `${user}:${cairoToday()}`;
      if (!user || key === pinged || document.visibilityState !== 'visible' || Date.now() < retryAt) return;
      pinged = key;
      void call('activity_ping').catch(() => { pinged = ''; retryAt = Date.now() + 5 * 60_000; });
    };
    const clear = () => {
      revision += 1;
      user = '';
      setStartupRole('guest');
      signOut();
    };
    const sync = async () => {
      const current = ++revision;
      try {
        const { data, error } = await client.auth.getSession();
        if (!active || current !== revision) return;
        if (error) { setStartupRole('offline'); return; }
        const uid = data.session?.user.id;
        if (!uid) { clear(); return; }
        const [who, profile] = await Promise.all([
          call<{ id: string; role: string | null; is_admin: boolean }>('whoami'),
          client.from('profiles').select('full_name, phone, role').eq('id', uid).maybeSingle(),
        ]);
        if (!active || current !== revision || !who || who.id !== uid) return;
        user = uid;
        ping();
        const nextRole = who.is_admin ? 'admin' : (who.role ?? profile.data?.role) === 'barber' ? 'barber' : 'customer';
        setStartupRole(nextRole);
        signIn({ role: nextRole, name: profile.data?.full_name ?? '', phone: profile.data?.phone ?? '' });
      } catch { if (active && current === revision) setStartupRole('offline'); }
    };
    const schedule = () => {
      clearTimeout(pending);
      pending = setTimeout(() => void sync(), 0);
    };
    const { data: sub } = client.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') { clearTimeout(pending); clear(); }
      if (event === 'SIGNED_IN' || event === 'USER_UPDATED') schedule();
    });
    schedule();
    window.addEventListener('online', schedule);
    document.addEventListener('visibilitychange', ping);
    document.addEventListener('pointerdown', ping, { passive: true });
    return () => {
      active = false;
      clearTimeout(pending);
      sub.subscription.unsubscribe();
      window.removeEventListener('online', schedule);
      document.removeEventListener('visibilitychange', ping);
      document.removeEventListener('pointerdown', ping);
    };
  }, [signIn, signOut, setStartupRole]);

  return null;
}
