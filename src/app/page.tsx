'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/lib/store';
import Landing from '@/components/Landing';
import CustomerShell from '@/components/CustomerShell';
import CustomerHome from '@/components/CustomerHome';

/** "/" — visitors see the landing page, customers their home, barbers go to their shop. */
export default function Root() {
  const { s } = useApp();
  const router = useRouter();
  const isBarber = s.me.loggedIn && s.me.role === 'barber';
  useEffect(() => { if (isBarber) router.replace('/shop'); }, [isBarber, router]);

  if (!s.me.loggedIn) return <Landing />;
  if (isBarber) return null;
  return <CustomerShell><CustomerHome /></CustomerShell>;
}
