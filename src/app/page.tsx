'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/lib/session';
import Landing from '@/components/Landing';
import CustomerShell from '@/components/CustomerShell';
import CustomerHome from '@/components/CustomerHome';
import { HOME_OF, readView } from '@/lib/auth';
import { usePrefs } from '@/components/PrefsProvider';

/** "/" — visitors see the landing page, customers their home, barbers go to their shop. */
export default function Root() {
  const { me } = useSession();
  const router = useRouter();
  const { prefs } = usePrefs();
  const [view, setViewState] = useState<string | null>(null);
  useEffect(() => { setViewState(readView()); }, []);
  // barbers go to their shop; the admin too, unless they switched to the customer view
  const other = me.role === 'barber' && me.loggedIn ? 'barber' : me.role === 'admin' && me.loggedIn && view !== 'customer' ? 'admin' : null;
  useEffect(() => { if (other) router.replace(HOME_OF[other]); }, [other, router]);
  // «أول صفحة لما تفتح» (Settings): once per app open
  useEffect(() => {
    if (!me.loggedIn || other || prefs.start === 'home') return;
    try { if (sessionStorage.getItem('ehlaqly:started')) return; sessionStorage.setItem('ehlaqly:started', '1'); } catch { return; }
    router.replace(prefs.start === 'explore' ? '/explore' : '/bookings');
  }, [me.loggedIn, other, prefs.start, router]);

  if (!me.loggedIn) return <Landing />;
  if (other) return null;
  return <CustomerShell><CustomerHome /></CustomerShell>;
}
