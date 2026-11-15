'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/lib/store';
import Landing from '@/components/Landing';
import CustomerShell from '@/components/CustomerShell';
import CustomerHome from '@/components/CustomerHome';
import { HOME_OF } from '@/lib/auth';

/** "/" — visitors see the landing page, customers their home, barbers go to their shop. */
export default function Root() {
  const { s } = useApp();
  const router = useRouter();
  const other = s.me.loggedIn && s.me.role !== 'customer' ? s.me.role : null;
  useEffect(() => { if (other) router.replace(HOME_OF[other]); }, [other, router]);

  if (!s.me.loggedIn) return <Landing />;
  if (other) return null;
  return <CustomerShell><CustomerHome /></CustomerShell>;
}
