'use client';

import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import AdminReportExport, { type ReportSection } from '@/components/AdminReportExport';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';

const n = (x: number) => x.toLocaleString(uiLocale());
const day = (iso: string) => new Date(iso).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', timeZone: 'Africa/Cairo' });

/* ============================================================ numbers */
type Stats = {
  days: number; shops: number; shops_live: number; shops_pending: number; shops_trial: number; shops_paying: number; shops_new: number;
  customers: number; customers_new: number; bookings: number; accepted: number; rejected: number; finished: number; no_shows: number;
  home_requests: number; revenue_month_egp: number; revenue_period_egp: number; payments_waiting: number;
  by_day: { day: string; bookings: number; finished: number }[]; by_area: { area: string; n: number }[];
};
export default function AdminStats() {
  const t = useT();
  const [days, setDays] = useState(14);
  const [s, setS] = useState<Stats | null>(null);
  const [failedDays, setFailedDays] = useState<number | null>(null);
  useEffect(() => {
    let active = true;
    void call<Stats>('admin_stats', { p_days: days }).then((stats) => {
      if (active) { setS(stats); setFailedDays(null); }
    }).catch(() => { if (active) setFailedDays(days); });
    return () => { active = false; };
  }, [days]);
  const title = t('الأرقام');
  const header = (
    <div className="between">
      <h2 className="h3 row"><Icon name="chart" size={22} />{title}</h2>
      <div className="range-seg" style={{ gridTemplateColumns: 'repeat(3, auto)' }}>
        {[7, 14, 30].map((d) => <button key={d} aria-pressed={days === d} className={days === d ? 'on' : ''} onClick={() => setDays(d)}>{n(d)} {t('يوم')}</button>)}
      </div>
    </div>
  );
  if (s?.days !== days || failedDays === days) return (
    <section className="grid gap-3">
      {header}
      <div className="empty" role="status">{failedDays === days ? t('الأرقام مش متاحة دلوقتي.') : t('بنحسب الأرقام...')}</div>
    </section>
  );
  const acceptRate = s.bookings ? Math.round((s.accepted / s.bookings) * 100) : 0;
  const noShowRate = s.finished + s.no_shows ? Math.round((s.no_shows / (s.finished + s.no_shows)) * 100) : 0;
  const max = Math.max(1, ...s.by_day.map((d) => d.bookings));
  const sections: ReportSection[] = [
    { title: t('الملخص'), headers: [t('المؤشر'), t('القيمة')], rows: [
      [t('كل المحلات'), s.shops], [t('محلات ظاهرة للزباين'), s.shops_live], [t('محلات مستنية التفعيل'), s.shops_pending],
      [t('في الشهر المجاني'), s.shops_trial], [t('محل دافع'), s.shops_paying], [t('محل جديد'), s.shops_new],
      [t('كل الزباين'), s.customers], [t('زباين جدد'), s.customers_new], [t('الحجوزات'), s.bookings],
      [t('اتقبل'), s.accepted], [t('اترفض'), s.rejected], [t('حلاقة خلصت'), s.finished], [t('غياب'), s.no_shows],
      [t('نسبة القبول (%)'), acceptRate], [t('نسبة الغياب (%)'), noShowRate], [t('طلبات الحلاقة في البيت'), s.home_requests],
      [t('جنيه اشتراكات الشهر ده'), s.revenue_month_egp], [t('دخل الفترة بالجنيه'), s.revenue_period_egp],
      [t('دفعة مستنية تأكيد'), s.payments_waiting],
    ] },
    { title: t('الحجوزات كل يوم'), headers: [t('اليوم'), t('الحجوزات'), t('حلاقة خلصت')], rows: s.by_day.map((d) => [d.day, d.bookings, d.finished]) },
    { title: t('المحلات حسب المنطقة'), headers: [t('المنطقة'), t('المحلات')], rows: s.by_area.map((a) => [a.area, a.n]) },
  ];
  return (
    <section className="grid gap-3">
      {header}
      <AdminReportExport title={title} period={t('آخر {days} يوم', { days: n(days) })} file={`ehlaqly-stats-${days}d`} sections={sections} />
      <div className="kpi-grid">
        <div className="kpi"><Icon name="store" size={22} /><b className="num">{n(s.shops_live)}</b><span>{t('محل ظاهر للزباين (من')} {n(s.shops)})</span></div>
        <div className={`kpi${s.shops_pending ? ' warn' : ''}`}><Icon name="clock" size={22} /><b className="num">{n(s.shops_pending)}</b><span>{t('محل مستني التفعيل')}</span></div>
        <div className="kpi"><Icon name="gift" size={22} /><b className="num">{n(s.shops_trial)}</b><span>{t('في الشهر المجاني')}</span></div>
        <div className="kpi"><Icon name="wallet" size={22} /><b className="num">{n(s.shops_paying)}</b><span>{t('محل دافع')}</span></div>
        <div className="kpi"><Icon name="cash" size={22} /><b className="num">{n(s.revenue_month_egp)}</b><span>{t('جنيه اشتراكات الشهر ده')}</span></div>
        <div className={`kpi${s.payments_waiting ? ' warn' : ''}`}><Icon name="bell" size={22} /><b className="num">{n(s.payments_waiting)}</b><span>{t('دفعة مستنية تأكيد')}</span></div>
        <div className="kpi"><Icon name="users" size={22} /><b className="num">{n(s.customers)}</b><span>{t('زبون (+')}{n(s.customers_new)} {t('جديد)')}</span></div>
        <div className="kpi"><Icon name="ticket" size={22} /><b className="num">{n(s.bookings)}</b><span>{t('طلب حجز · اتقبل')} {n(acceptRate)}%</span></div>
        <div className="kpi"><Icon name="check" size={22} /><b className="num">{n(s.finished)}</b><span>{t('حلاقة خلصت')}</span></div>
        <div className={`kpi${noShowRate > 15 ? ' warn' : ''}`}><Icon name="alert" size={22} /><b className="num">{n(noShowRate)}%</b><span>{t('نسبة الغياب')}</span></div>
        <div className="kpi"><Icon name="plus" size={22} /><b className="num">{n(s.shops_new)}</b><span>{t('محل جديد')}</span></div>
      </div>
      {s.by_day.length > 0 && (
        <section className="card grid gap-2">
          <b>{t('الحجوزات كل يوم')}</b>
          <div className="day-bars">
            {s.by_day.map((d) => (
              <div key={d.day} className="day-bar" title={t('{bookings} طلب · {finished} خلص', { bookings: d.bookings, finished: d.finished })}>
                <span className="num small">{n(d.bookings)}</span>
                <i style={{ height: `${Math.max(6, (d.bookings / max) * 100)}%` }} />
                <span className="small muted num">{day(d.day + 'T12:00:00')}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      {s.by_area.length > 0 && (
        <section className="card grid gap-2">
          <b>{t('المحلات حسب المنطقة')}</b>
          {s.by_area.map((a) => <div key={a.area} className="between"><span>{a.area}</span><b className="num">{n(a.n)}</b></div>)}
        </section>
      )}
    </section>
  );
}
