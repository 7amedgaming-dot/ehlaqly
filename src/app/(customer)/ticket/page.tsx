'use client';
import { useT } from '@/components/PrefsProvider';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';

/** Old «دوري» address (older notifications and home-screen shortcuts open it): goes to «حجوزاتي». */
export default function TicketRedirect() {
  const t = useT();
  const router = useRouter();
  useEffect(() => { router.replace('/bookings'); }, [router]);
  return <div className="c-pad"><div className="empty" aria-busy="true">{t('بنفتح حجوزاتك...')}</div></div>;
}
