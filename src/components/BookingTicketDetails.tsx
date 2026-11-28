'use client';

import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { usePrefs } from '@/components/PrefsProvider';
import Icon from '@/components/Icon';
import { ticketCustomerName, ticketMap, ticketUrl } from './ticket-details';

export default function BookingTicketDetails({ id, customer, people, shop, area, lat, lng, appointment, turn }: {
  id: string; customer: string; people: number; shop: string; area?: string; lat: number | null; lng: number | null;
  appointment: string | null; turn: number | null;
}) {
  const { t, prefs } = usePrefs();
  const locale = prefs.lang === 'ar' ? 'ar-EG' : 'en-GB';
  const [qr, setQr] = useState<string | null>(null);
  const link = ticketUrl(id);
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(link, { width: 248, margin: 4, color: { dark: '#000000', light: '#ffffff' } })
      .then((src) => { if (active) setQr(src); }).catch(() => { if (active) setQr(null); });
    return () => { active = false; };
  }, [link]);
  const map = ticketMap(lat, lng);
  return (
    <section className="card grid gap-3" aria-label={t('تذكرة الحجز')}>
      {appointment ? <b>{new Date(appointment).toLocaleString(locale, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' })}</b>
        : turn !== null && turn > 0 ? <b>{t('دورك رقم #{number}', { number: turn.toLocaleString(locale) })}</b> : null}
      <div className="grid gap-1">
        <b>{ticketCustomerName(customer, people)}</b>
        <span>{shop}{area && ` · ${area}`}</span>
        {map && <a className="row" href={map} target="_blank" rel="noreferrer" style={{ justifySelf: 'start' }}><Icon name="pin" size={18} />{t('افتح الخريطة')}</a>}
      </div>
      {qr && <a href={link} style={{ justifySelf: 'center', padding: 4, background: '#fff', borderRadius: 8 }} aria-label={t('لينك تذكرة الحجز')}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={qr} alt={t('رمز تذكرة الحجز')} width={248} height={248} style={{ maxWidth: '100%', height: 'auto', display: 'block' }} />
      </a>}
    </section>
  );
}
