'use client';
// Booking Rules V4 3.3 and 3.4: active customers and barbers, quiet shops, retention and the way to a first booking (admin_activity).
// The records start on `since`; what they cannot answer comes back null and is shown as «غير متاح», never as 0.
import { useEffect, useState } from 'react';
import { useT } from '@/lib/prefs-context';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';

type Active = { day: number; week: number; month: number } | null;
type Activity = {
  since: string | null; customers: Active; barbers: Active; quiet_customers: number | null;
  shops: { live: number; open: number; bookable: number; quiet_7: number | null; quiet_14: number | null };
  retention: { day: number; of: number; back: number }[];
  journey: { joined: number; booked: number; finished: number }; rebook: { of: number; back: number };
};
const n = (x: number) => x.toLocaleString(uiLocale());

export default function AdminActivity({ from, to }: { from: string; to: string }) {
  const t = useT();
  const [a, setA] = useState<Activity | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setA(null); setFailed(false);
    void call<Activity>('admin_activity', { p_from: from, p_to: to })
      .then((r) => { if (active) { if (r?.shops) setA(r); else setFailed(true); } }).catch(() => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [from, to]);

  const known = (x: number | null | undefined) => (x == null ? t('غير متاح') : n(x));
  const share = (part: number, of: number) => (of ? t('{part} من {of} ({pct}%)', { part: n(part), of: n(of), pct: n(Math.round((part / of) * 100)) }) : t('غير متاح'));
  const box = (value: string, label: string) => <div key={label} className="kpi"><b className="num">{value}</b><span>{label}</span></div>;
  const row = (label: string, value: string) => <li key={label} className="between"><span>{label}</span><b className="num" style={{ whiteSpace: 'nowrap' }}>{value}</b></li>;

  return (
    <section className="card grid gap-3" aria-label={t('النشاط والرجوع')}>
      <b>{t('النشاط والرجوع')}</b>
      {!a ? <p className="muted small" role="status">{failed ? t('الأرقام مش متاحة دلوقتي.') : t('بنحسب الأرقام...')}</p> : <>
        <small className="muted">{a.since
          ? t('بنسجّل أيام الاستخدام من {day}. اللي قبل كده غير متاح، والأسبوع والشهر بيكملوا مع الوقت.', { day: new Date(`${a.since}T12:00:00Z`).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'long', year: 'numeric' }) })
          : t('لسه مفيش أيام استخدام مسجّلة.')}</small>
        {([[t('زباين فتحوا احلقلي'), a.customers], [t('حلاقين فتحوا احلقلي'), a.barbers]] as const).map(([title, x]) => (
          <div key={title} className="grid gap-2"><b className="small">{title}</b>
            <div className="kpi-grid">{box(known(x?.day), t('آخر يوم في الفترة'))}{box(known(x?.week), t('آخر 7 أيام في الفترة'))}{box(known(x?.month), t('آخر 30 يوم في الفترة'))}</div></div>
        ))}
        <div className="grid gap-2"><b className="small">{t('دلوقتي')}</b>
          <ul className="grid gap-2">
            {row(t('محلات مفتوحة'), share(a.shops.open, a.shops.live))}
            {row(t('محلات ينفع يتحجز فيها'), share(a.shops.bookable, a.shops.live))}
            {row(t('محلات محدش منها فتح التطبيق من 7 أيام'), known(a.shops.quiet_7))}
            {row(t('محلات محدش منها فتح التطبيق من 14 يوم'), known(a.shops.quiet_14))}
            {row(t('زباين ما فتحوش من 30 يوم'), known(a.quiet_customers))}
          </ul></div>
        <div className="grid gap-2"><b className="small">{t('الزباين اللي سجّلوا في الفترة')}</b>
          <ul className="grid gap-2">
            {row(t('سجّلوا'), n(a.journey.joined))}
            {row(t('طلبوا حجز'), share(a.journey.booked, a.journey.joined))}
            {row(t('حلقوا بحجز'), share(a.journey.finished, a.journey.joined))}
            {a.retention.map((r) => row(t('فتحوا تاني بعد {n} يوم بالظبط', { n: n(r.day) }), share(r.back, r.of)))}
          </ul></div>
        <ul className="grid gap-2">{row(t('حلقوا في الفترة ورجعوا حجزوا تاني'), share(a.rebook.back, a.rebook.of))}</ul>
      </>}
    </section>
  );
}
