'use client';

import { usePrefs } from '@/lib/prefs-context';
import { fmtCode } from '@/lib/i18n';
import Icon from '@/components/Icon';
import { ticketCustomerName, ticketMap } from './ticket-details';

export default function BookingTicketDetails({ reference, bookingNo, customer, people, shop, shopCode, area, lat, lng, appointment, turn }: {
  reference: string; bookingNo?: number | null; customer: string; people: number; shop: string; shopCode?: number | null; area?: string; lat: number | null; lng: number | null;
  appointment: string | null; turn: number | null;
}) {
  const { t, prefs } = usePrefs();
  const locale = prefs.lang === 'ar' ? 'ar-EG' : 'en-GB';
  const map = ticketMap(lat, lng);
  return (
    <section className="card customer-ticket" aria-label={t('تذكرة الحجز')}>
      <div className={bookingNo == null ? 'grid gap-1' : 'customer-ticket-turn'}><span>{t('رقم الحجز')}</span>
        <strong className="num break-all" dir="ltr">{bookingNo?.toLocaleString(locale) ?? reference}</strong></div>
      {turn !== null && turn > 0 && <div className="customer-ticket-turn"><span>{t('رقم الدور')}</span><strong className="num">{turn.toLocaleString(locale)}</strong></div>}
      {appointment && <b>{new Date(appointment).toLocaleString(locale, { weekday: 'long', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' })}</b>}
      <div className="grid gap-1">
        <b>{ticketCustomerName(customer, people)}</b>
        <span>{shop}{area && ` · ${area}`}</span>
        {shopCode != null && <span className="small muted">{t('كود المحل {code}', { code: fmtCode(shopCode) })}</span>}
        {map && <a className="row" href={map} target="_blank" rel="noreferrer" style={{ justifySelf: 'start' }}><Icon name="pin" size={18} />{t('افتح الخريطة')}</a>}
      </div>
    </section>
  );
}
