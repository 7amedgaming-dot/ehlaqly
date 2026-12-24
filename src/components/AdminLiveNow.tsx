'use client';
// Admin 4.0 (4.2أ): how many devices have Ehlaqly open now, and the last hour. Numbers only, never who (owner 2026-12-24).
import { useEffect, useState } from 'react';
import Icon, { type IconName } from '@/components/Icon';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/lib/prefs-context';
import { call } from '@/lib/sb';

type Live = { until: string; open: { customers: number; barbers: number; visitors: number } | null; hour: { bookings: number; finished: number; customers: number; shops: number } };

export default function AdminLiveNow() {
  const t = useT();
  const [live, setLive] = useState<Live | null | undefined>();   // undefined = loading, null = could not be read
  useEffect(() => {
    let on = true;
    const load = () => {
      if (document.visibilityState !== 'visible') return;
      void call<Live>('admin_live_now').then((r) => { if (on) setLive(r?.hour ? r : null); }).catch(() => { if (on) setLive(null); });
    };
    load();
    const every = setInterval(load, 60_000);
    document.addEventListener('visibilitychange', load);
    return () => { on = false; clearInterval(every); document.removeEventListener('visibilitychange', load); };
  }, []);
  const n = (x: number) => x.toLocaleString(uiLocale());
  const card = (key: string, icon: IconName, label: string, value: number | undefined) => (
    <div key={key} className="kpi" data-live={key}>
      <Icon name={icon} size={22} /><b className="num">{live === undefined ? '…' : value == null ? t('غير متاح') : n(value)}</b><span>{label}</span>
    </div>
  );
  return (
    <section className="card grid gap-2" aria-label={t('فاتح دلوقتي')}>
      <b>{t('فاتح دلوقتي')}</b>
      <div className="kpi-grid">
        {card('customers', 'users', t('زبون فاتح احلقلي'), live?.open?.customers)}
        {card('barbers', 'scissors', t('حلاق فاتح احلقلي'), live?.open?.barbers)}
        {card('visitors', 'eye', t('زائر من غير حساب'), live?.open?.visitors)}
      </div>
      {live && <span className="small" data-live="hour">{t('آخر ساعة: {a} طلب حجز · {b} حلاقة خلصت · {c} زبون جديد · {d} محل جديد',
        { a: n(live.hour.bookings), b: n(live.hour.finished), c: n(live.hour.customers), d: n(live.hour.shops) })}</span>}
      <small className="muted">{t('أعداد بس، من غير أسماء.')}{live?.open && ` ${t('آخر 5 دقايق كاملة، لحد {time}.',
        { time: new Date(live.until).toLocaleTimeString(uiLocale(), { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' }) })}`}</small>
    </section>
  );
}
