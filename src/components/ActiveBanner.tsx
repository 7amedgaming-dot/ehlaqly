'use client';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/lib/prefs-context';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { hasSession, sbAvailable } from '@/lib/sb';
import { myBookings } from '@/lib/my-bookings';
import { useLive } from '@/lib/live';
import type { TicketStatus } from '@/lib/types';

type B = { request_id: string; shop: string; status: TicketStatus; tab: string; numbers: number[]; scheduled_at: string | null };
const TEXT: Record<string, string> = {
  requested: 'طلبك مستني تأكيد المحل', booked: 'ميعادك اتأكد', queued: 'إنت في الدور',
  called: 'دورك جه! الكرسي مستنيك', serving: 'بتحلق دلوقتي',
};

/** Home: the customer's current booking (real data), one tap to follow it. */
export default function ActiveBanner() {
  const t = useT();
  const [signed, setSigned] = useState(false);
  const [b, setB] = useState<B | null>(null);
  useEffect(() => { if (sbAvailable) void hasSession().then(setSigned); }, []);
  const load = useCallback(async () => {
    if (!signed) return;
    const list = await myBookings<B>().catch(() => []);
    setB(list.find((x) => x.tab === 'in_progress') ?? list.find((x) => x.tab === 'upcoming') ?? null);
  }, [signed]);
  useLive(load, [{ table: 'mine' }], 60000, signed);   // loads at once when signed in, then live
  if (!b) return null;
  const icon = b.status === 'called' ? 'bell' : b.status === 'serving' ? 'scissors' : b.status === 'requested' ? 'clock' : 'ticket';
  const sub = b.numbers.length ? `رقم #${b.numbers[0]}` : b.scheduled_at
    ? new Date(b.scheduled_at).toLocaleString(uiLocale(), { weekday: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' }) : '';
  return (
    <Link href={`/r/${b.request_id}`} className="banner">
      <span className="banner-ico" aria-hidden="true"><Icon name={icon} size={22} /></span>
      <div style={{ flex: 1 }}><b>{TEXT[b.status] ?? t('عندك حجز')}</b><span>{b.shop}{sub ? ` · ${sub}` : ''}</span></div>
      <Icon name="chevron" size={22} />
    </Link>
  );
}
