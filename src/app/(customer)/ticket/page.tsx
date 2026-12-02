'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useT } from '@/components/PrefsProvider';

import { Loading } from '@/components/ui';
/** Old «دوري» address (older notifications and home-screen shortcuts open it): goes to «حجوزاتي». */
export default function TicketRedirect() {
  const t = useT();
  const router = useRouter();
  useEffect(() => { router.replace('/bookings'); }, [router]);
  return <div className="c-pad"><Loading label="بنفتح حجوزاتك..." /></div>;
}
