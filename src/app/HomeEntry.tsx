'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useOptionalSession } from '@/lib/session';
import Landing from '@/components/Landing';
import CustomerShell from '@/components/CustomerShell';
import CustomerHome from '@/components/CustomerHome';
import { nativeApp } from '@/lib/native';
import { HOME_OF, readView } from '@/lib/auth';
import { usePrefs } from '@/lib/prefs-context';

const isInstalled = () => nativeApp() || window.matchMedia('(display-mode: standalone)').matches;

/** "/" — visitors see the landing page, customers their home, barbers go to their shop. */
export default function Root() {
  const session = useOptionalSession();
  const me = session?.me;
  const startupRole = session?.startupRole ?? 'pending';
  const introDone = session?.introDone ?? false;
  const router = useRouter();
  const { prefs } = usePrefs();
  // coming from another page the session is already here: read these at once, or the landing flashes before the home
  const [view, setViewState] = useState<string | null>(() => (session ? readView() : null));
  const [installed, setInstalled] = useState(() => !!session && isInstalled());
  useEffect(() => {
    setViewState(readView());
    setInstalled(isInstalled());
  }, []);
  // barbers go to their shop; the admin too, unless they switched to the customer view
  const other = startupRole === 'barber' ? 'barber' : startupRole === 'admin' && view !== 'customer' ? 'admin' : null;
  useEffect(() => { if (other && introDone) router.replace(HOME_OF[other]); }, [introDone, other, router]);
  // «أول صفحة لما تفتح» (Settings): once per app open
  useEffect(() => {
    if (!introDone || startupRole !== 'customer' || other || prefs.start === 'home') return;
    try { if (sessionStorage.getItem('ehlaqly:started')) return; sessionStorage.setItem('ehlaqly:started', '1'); } catch { return; }
    router.replace(prefs.start === 'explore' ? '/explore' : '/bookings');
  }, [introDone, startupRole, other, prefs.start, router]);

  // Before storage restoration, render only the public landing, never the account home.
  if (!session) return <Landing />;
  if (!installed && !(me?.loggedIn && me.role === 'customer') && startupRole !== 'customer' && view !== 'customer' && !other) return <Landing />;
  if (other) return null;
  return <CustomerShell><CustomerHome /></CustomerShell>;
}
