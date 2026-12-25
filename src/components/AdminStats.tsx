'use client';

import { isValidElement, useEffect, useRef, useState, type ReactNode } from 'react';
import { cleanAdminKpiLayout, moveAdminKpi, toggleAdminKpi, type AdminKpiKey, type AdminKpiLayout } from '@/lib/admin-kpi-layout';
import Icon from '@/components/Icon';
import { useT } from '@/lib/prefs-context';
import AdminReportExport, { type ReportSection } from '@/components/AdminReportExport';
import AdminNumberSources from '@/components/AdminNumberSources';
import AdminAiUsage from '@/components/AdminAiUsage';
import AdminGoals from '@/components/AdminGoals';
import AdminHomeReport from '@/components/AdminHomeReport';
import AdminLiveNow from '@/components/AdminLiveNow';
import AdminOverview, { type Loaded } from '@/components/AdminOverview';
import AdminActivity, { type Activity } from '@/components/AdminActivity';
import AdminSignupSources from '@/components/AdminSignupSources';
import AdminOtpUsage from '@/components/AdminOtpUsage';
import AdminInstalls, { type InstallCounts } from '@/components/AdminInstalls';
import AdminVisits, { type Visits } from '@/components/AdminVisits';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';
import { adminBucketLabel, adminPeriodDates, cairoToday, type AdminBucket } from '@/lib/admin-period';

const n = (x: number) => x.toLocaleString(uiLocale());
const KPI_LAYOUT_KEY = 'ehlaqly:admin-kpi-layout';
/* ============================================================ numbers */
type Stats = {
  from: string; to: string; previous: Record<string, number>;
  days: number; shops: number; shops_live: number; shops_pending: number; shops_trial: number; shops_paying: number; shops_new: number;
  customers: number; customers_new: number; bookings: number; accepted: number; rejected: number; finished: number; no_shows: number;
  revenue_month_egp: number; revenue_period_egp: number; payments_waiting: number;
  // A3.10: undefined until the migration is applied, so the money cards hide instead of showing a wrong 0.
  bucket?: AdminBucket; platform_collected_egp?: number; platform_expected_egp?: number; platform_waiting_egp?: number; shop_sales_egp?: number;
  by_day: { day: string; bookings: number; finished: number }[]; by_area: { area: string; n: number }[];
};
export default function AdminStats({ canPayments = false, canShops = false, canAccounts = false, canBookings = false, canBooks = false, canSales = false }: { canPayments?: boolean; canShops?: boolean; canAccounts?: boolean; canBookings?: boolean; canBooks?: boolean; canSales?: boolean }) {
  const t = useT();
  const [layout, setLayout] = useState(() => cleanAdminKpiLayout(null));
  useEffect(() => {
    // this device's copy first, then the account's own; a change made before it arrives wins
    try { setLayout(cleanAdminKpiLayout(JSON.parse(localStorage.getItem(KPI_LAYOUT_KEY) ?? 'null'))); } catch { /* use defaults */ }
    void call<AdminKpiLayout | null>('admin_kpi_layout').then((saved) => {
      if (!Array.isArray(saved?.order) || edited.current) return;
      const mine = cleanAdminKpiLayout(saved);
      setLayout(mine);
      try { localStorage.setItem(KPI_LAYOUT_KEY, JSON.stringify(mine)); } catch { /* storage unavailable */ }
    }).catch(() => { /* the device's copy stays */ });
  }, []);
  const edited = useRef(false);
  const saving = useRef<Promise<unknown>>(Promise.resolve());   // one after the other, so the last change is the one kept
  const [saveFailed, setSaveFailed] = useState(false);
  const saveLayout = (next: AdminKpiLayout) => {
    edited.current = true;
    setLayout(next);
    try { localStorage.setItem(KPI_LAYOUT_KEY, JSON.stringify(next)); } catch { /* storage unavailable */ }
    saving.current = saving.current.then(() => call('admin_kpi_layout_save', { p_layout: next })).then(() => setSaveFailed(false), () => setSaveFailed(true));
  };
  const [preset, setPreset] = useState('14');
  const [range, setRange] = useState<[string, string]>(() => adminPeriodDates('14', cairoToday()));
  const [s, setS] = useState<Stats | null>(null);
  const [readAt, setReadAt] = useState<Date | null>(null);
  const rangeKey = `${range[0]}:${range[1]}`;
  const [failedRange, setFailedRange] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    setFailedRange(null);
    void call<Stats>('admin_stats', { p_from: range[0], p_to: range[1] }).then((stats) => {
      if (active) { setS(stats); setReadAt(new Date()); setFailedRange(null); }
    }).catch(() => { if (active) setFailedRange(rangeKey); });
    return () => { active = false; };
  }, [range, rangeKey]);
  // read once here: the short answers at the top and the full sections below show the same numbers
  const [activity, setActivity] = useState<Loaded<Activity>>();
  const [visits, setVisits] = useState<Loaded<Visits>>();
  const [installs, setInstalls] = useState<Loaded<InstallCounts>>();
  useEffect(() => {
    let live = true;
    const args = { p_from: range[0], p_to: range[1] };
    void call<Activity>('admin_activity', args).then((r) => { if (live) setActivity(r?.shops ? r : null); }).catch(() => { if (live) setActivity(null); });
    void call<Visits>('admin_site_visits', args)
      .then((r) => { if (live) setVisits(Array.isArray(r?.devices) && Array.isArray(r.sources) ? r : null); }).catch(() => { if (live) setVisits(null); });
    void call<InstallCounts>('admin_install_counts', args).then((r) => { if (live) setInstalls(Array.isArray(r?.rows) ? r : null); }).catch(() => { if (live) setInstalls(null); });
    return () => { live = false; };
  }, [range]);
  const changeRange = (next: [string, string]) => { setActivity(undefined); setVisits(undefined); setInstalls(undefined); setRange(next); };
  const overview = <><AdminLiveNow /><AdminOverview from={range[0]} to={range[1]} activity={activity} visits={visits} installs={installs} canBooks={canBooks} canSales={canSales} /></>;
  const title = t('الأرقام');
  const header = (
    <div className="between">
      <h2 className="h3 row"><Icon name="chart" size={22} />{title}</h2>
      <div className="row" style={{ flexWrap: 'wrap', justifyContent: 'flex-end' }}>
        <select aria-label={t('الفترة')} value={preset} onChange={(e) => { setPreset(e.target.value); if (e.target.value !== 'custom') changeRange(adminPeriodDates(e.target.value, cairoToday())); }}>
          {(['today','yesterday','7','14','30','3m','6m','year','all','custom'] as const).map((key) => <option key={key} value={key}>{t(({today:'النهارده',yesterday:'أمس','7':'آخر 7 أيام','14':'آخر 14 يوم','30':'آخر 30 يوم', '3m':'آخر 3 شهور','6m':'آخر 6 شهور',year:'السنة دي',all:'كل الوقت',custom:'فترة مخصصة'} as Record<string,string>)[key])}</option>)}
        </select>
        {preset === 'custom' && <><input aria-label={t('من تاريخ')} type="date" value={range[0]} max={range[1]} onChange={(e) => { if (e.target.value) changeRange([e.target.value, range[1]]); }} /><input aria-label={t('لحد تاريخ')} type="date" value={range[1]} min={range[0]} max={cairoToday()} onChange={(e) => { if (e.target.value) changeRange([range[0], e.target.value]); }} /></>}
      </div>
    </div>
  );
  if (s?.from !== range[0] || s?.to !== range[1] || failedRange === rangeKey) return (
    <section className="grid gap-3">
      {header}
      {overview}
      <div className="empty" role="status">{failedRange === rangeKey ? t('الأرقام مش متاحة دلوقتي.') : t('بنحسب الأرقام...')}</div>
    </section>
  );
  const acceptRate = s.bookings ? Math.round((s.accepted / s.bookings) * 100) : 0;
  const noShowRate = s.finished + s.no_shows ? Math.round((s.no_shows / (s.finished + s.no_shows)) * 100) : 0;
  const compared = (key: string, current: number) => {
    const previous = s.previous?.[key] ?? 0;
    if (previous === 0) return t('الفترة السابقة: {value}', { value: n(previous) });
    const change = Math.round(((current - previous) / previous) * 100);
    return `${change > 0 ? '+' : ''}${n(change)}% ${t('مقارنة بالفترة اللي قبلها')}`;
  };
  const max = Math.max(1, ...s.by_day.map((d) => d.bookings));
  const bucket: AdminBucket = s.bucket ?? 'day';
  const chartTitle = t(({ day: 'الحجوزات كل يوم', week: 'الحجوزات كل أسبوع', month: 'الحجوزات كل شهر' } as const)[bucket]);
  const money = s.platform_collected_egp !== undefined;
  const moneyRows: [string, number][] = money ? [
    [t('دخل احلقلي المحصّل في الفترة (جنيه)'), s.platform_collected_egp ?? 0],
    [t('فواتير اشتراك لسه مدفوعتش (جنيه)'), s.platform_expected_egp ?? 0],
    [t('منها بعتوا إثبات تحويل (جنيه)'), s.platform_waiting_egp ?? 0],
    [t('مبيعات المحلات نفسها (مش دخل احلقلي)'), s.shop_sales_egp ?? 0],
  ] : [];
  const sections: ReportSection[] = [
    { title: t('الملخص'), headers: [t('المؤشر'), t('القيمة')], rows: [
      [t('كل المحلات'), s.shops], [t('محلات ظاهرة للزباين'), s.shops_live], [t('محلات مستنية التفعيل'), s.shops_pending],
      [t('في الفترة المجانية'), s.shops_trial], [t('محل دافع'), s.shops_paying], [t('محل جديد'), s.shops_new],
      [t('كل الزباين'), s.customers], [t('زباين جدد'), s.customers_new], [t('الحجوزات'), s.bookings],
      [t('اتقبل'), s.accepted], [t('اترفض'), s.rejected], [t('حلاقة خلصت'), s.finished], [t('غياب'), s.no_shows],
      [t('نسبة القبول (%)'), acceptRate], [t('نسبة الغياب (%)'), noShowRate],
      [t('جنيه اشتراكات الشهر ده'), s.revenue_month_egp], [t('دخل الفترة بالجنيه'), s.revenue_period_egp],
      [t('دفعة مستنية تأكيد'), s.payments_waiting], ...moneyRows,
    ] },
    { title: chartTitle, headers: [t('الفترة'), t('الحجوزات'), t('حلاقة خلصت')], rows: s.by_day.map((d) => [d.day, d.bookings, d.finished]) },
    { title: t('المحلات حسب المنطقة'), headers: [t('المنطقة'), t('المحلات')], rows: s.by_area.map((a) => [a.area, a.n]) },
  ];
  const cards: Record<AdminKpiKey, { label: string; node: ReactNode }> = {
    live: { label: t('محلات ظاهرة للزباين'), node: (<div key="live" data-kpi="live" className="kpi"><Icon name="store" size={22} /><b className="num">{n(s.shops_live)}</b><span>{t('محل ظاهر للزباين (من')} {n(s.shops)})</span><small className="muted">{t('دلوقتي')}</small></div>) },
    pending: { label: t('محل مستني التفعيل'), node: (<div key="pending" data-kpi="pending" className={`kpi${s.shops_pending ? ' warn' : ''}`}><Icon name="clock" size={22} /><b className="num">{n(s.shops_pending)}</b><span>{t('محل مستني التفعيل')}</span><small className="muted">{t('دلوقتي')}</small></div>) },
    trial: { label: t('في الفترة المجانية'), node: (<div key="trial" data-kpi="trial" className="kpi"><Icon name="gift" size={22} /><b className="num">{n(s.shops_trial)}</b><span>{t('في الفترة المجانية')}</span><small className="muted">{t('دلوقتي')}</small></div>) },
    paying: { label: t('محل دافع'), node: (<div key="paying" data-kpi="paying" className="kpi"><Icon name="wallet" size={22} /><b className="num">{n(s.shops_paying)}</b><span>{t('محل دافع')}</span><small className="muted">{t('دلوقتي')}</small></div>) },
    monthRevenue: { label: t('جنيه اشتراكات الشهر ده'), node: (<div key="monthRevenue" data-kpi="monthRevenue" className="kpi"><Icon name="cash" size={22} /><b className="num">{n(s.revenue_month_egp)}</b><span>{t('جنيه اشتراكات الشهر ده')}</span></div>) },
    payments: { label: t('دفعة مستنية تأكيد'), node: (<div key="payments" data-kpi="payments" className={`kpi${s.payments_waiting ? ' warn' : ''}`}><Icon name="bell" size={22} /><b className="num">{n(s.payments_waiting)}</b><span>{t('دفعة مستنية تأكيد')}</span><small className="muted">{t('دلوقتي')}</small></div>) },
    customers: { label: t('زباين جدد'), node: (<div key="customers" data-kpi="customers" className="kpi"><Icon name="users" size={22} /><b className="num">{n(s.customers_new)}</b><span>{t('زبون جديد (الإجمالي {total})', { total: n(s.customers) })}</span><small className="muted">{compared('customers_new', s.customers_new)}</small></div>) },
    bookings: { label: t('الحجوزات'), node: (<div key="bookings" data-kpi="bookings" className="kpi"><Icon name="ticket" size={22} /><b className="num">{n(s.bookings)}</b><span>{t('طلب حجز · اتقبل')} {n(acceptRate)}%</span><small className="muted">{compared('bookings', s.bookings)}</small></div>) },
    finished: { label: t('حلاقة خلصت'), node: (<div key="finished" data-kpi="finished" className="kpi"><Icon name="check" size={22} /><b className="num">{n(s.finished)}</b><span>{t('حلاقة خلصت')}</span></div>) },
    noShow: { label: t('نسبة الغياب'), node: (<div key="noShow" data-kpi="noShow" className={`kpi${noShowRate > 15 ? ' warn' : ''}`}><Icon name="alert" size={22} /><b className="num">{n(noShowRate)}%</b><span>{t('نسبة الغياب')}</span></div>) },
    newShops: { label: t('محل جديد'), node: (<div key="newShops" data-kpi="newShops" className="kpi"><Icon name="plus" size={22} /><b className="num">{n(s.shops_new)}</b><span>{t('محل جديد')}</span><small className="muted">{compared('shops_new', s.shops_new)}</small></div>) },
  };
  const interval = `&from=${range[0]}&to=${range[1]}`;
  const targets: Partial<Record<AdminKpiKey, string>> = {
    ...(canPayments ? { payments: '#payments?view=waiting', monthRevenue: '#payments?view=month-paid' } : {}),
    ...(canShops ? { pending: '#shops?view=pending', live: '#shops?view=live', trial: '#shops?view=trial', paying: '#shops?view=paying', newShops: '#shops?view=new' + interval } : {}),
    ...(canAccounts ? { customers: '#accounts' } : {}),
    ...(canBookings ? { bookings: '#bookings?view=app' + interval, finished: '#bookings?view=finished' + interval, noShow: '#bookings?view=no-show' + interval } : {}),
  };
  const cardNode = (key: AdminKpiKey) => {
    const node = cards[key].node;
    const href = targets[key];
    if (!href || !isValidElement<{ className: string; children: ReactNode }>(node)) return node;
    return <a key={key} data-kpi={key} href={href} className={node.props.className}>{node.props.children}</a>;
  };
  return (
    <section className="grid gap-3">
      {header}
      {overview}
      {readAt && <small className="muted" data-read-at>{t('آخر تحديث: {time}', { time: readAt.toLocaleTimeString(uiLocale(), { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' }) })}</small>}
      <AdminNumberSources canBooks={canBooks} canSales={canSales} />
      <AdminReportExport title={title} period={`${range[0]} – ${range[1]}`} file={`ehlaqly-stats-${range[0]}-${range[1]}`} sections={sections} />
      <details className="card grid gap-2">
        <summary className="row" style={{ cursor: 'pointer', minHeight: 44 }}><Icon name="sliders" size={20} /><b>{t('تخصيص الكروت')}</b></summary>
        <small className="muted">{t('التخصيص محفوظ لحسابك على كل أجهزتك؛ التقارير بتفضل كاملة.')}</small>
        {saveFailed && <p className="err" role="alert"><span>{t('ما اتحفظش على حسابك. الترتيب محفوظ على الجهاز ده بس.')}</span></p>}
        <div className="grid gap-1">
          {layout.order.map((key, index) => (
            <div key={key} className="between wrap" style={{ gap: 8 }}>
              <label className="row" style={{ minHeight: 44 }}><input type="checkbox" checked={!layout.hidden.includes(key)} onChange={() => saveLayout(toggleAdminKpi(layout, key))} />{cards[key].label}</label>
              <span className="row">
                <button type="button" className="btn sm ghost" style={{ minHeight: 44, minWidth: 44 }} aria-label={t('طلّع {name} لفوق', { name: cards[key].label })} disabled={index === 0} onClick={() => saveLayout(moveAdminKpi(layout, key, -1))}><Icon name="chevronUp" size={18} /></button>
                <button type="button" className="btn sm ghost" style={{ minHeight: 44, minWidth: 44 }} aria-label={t('نزّل {name} لتحت', { name: cards[key].label })} disabled={index === layout.order.length - 1} onClick={() => saveLayout(moveAdminKpi(layout, key, 1))}><Icon name="chevronDown" size={18} /></button>
              </span>
            </div>
          ))}
        </div>
        <button type="button" className="btn ghost" onClick={() => saveLayout(cleanAdminKpiLayout(null))}>{t('رجّع الترتيب الأصلي')}</button>
      </details>
      {layout.hidden.length < layout.order.length ? (
        <div className="kpi-grid" data-admin-kpis>
          {layout.order.filter(key => !layout.hidden.includes(key)).map(cardNode)}
        </div>
      ) : <p className="muted small" role="status">{t('كل الكروت مخفية. افتح التخصيص عشان ترجعها.')}</p>}
      {money && (
        <section className="card grid gap-2" aria-label={t('الفلوس')}>
          <b>{t('فلوس احلقلي')}</b>
          <div className="kpi-grid">
            {canPayments ? <a className="kpi" href={'#payments?view=period-paid' + interval}><Icon name="cash" size={22} /><b className="num">{n(s.platform_collected_egp ?? 0)}</b><span>{t('جنيه اتحصّل في الفترة')}</span><small className="muted">{compared('platform_collected_egp', s.platform_collected_egp ?? 0)}</small></a> : <div className="kpi"><Icon name="cash" size={22} /><b className="num">{n(s.platform_collected_egp ?? 0)}</b><span>{t('جنيه اتحصّل في الفترة')}</span><small className="muted">{compared('platform_collected_egp', s.platform_collected_egp ?? 0)}</small></div>}
            <div className={`kpi${s.platform_expected_egp ? ' warn' : ''}`}><Icon name="clock" size={22} /><b className="num">{n(s.platform_expected_egp ?? 0)}</b><span>{t('جنيه فواتير لسه مدفوعتش')}</span><small className="muted">{t('منها {value} بعتوا إثبات', { value: n(s.platform_waiting_egp ?? 0) })}</small>{canPayments && <a className="small underline" href="#payments?view=waiting">{t('مراجعة المدفوعات')} · {t('كل الوقت')}</a>}</div>
          </div>
          <b>{t('مبيعات المحلات')}</b>
          <div className="kpi-grid">
            <div className="kpi"><Icon name="store" size={22} /><b className="num">{n(s.shop_sales_egp ?? 0)}</b><span>{t('جنيه باعتها المحلات في الفترة')}</span><small className="muted">{t('فلوس المحلات، مش دخل احلقلي')}</small></div>
          </div>
        </section>
      )}
      {s.by_day.length > 0 && (
        <section className="card grid gap-2">
          <b>{chartTitle}</b>
          <div className="day-bars" tabIndex={0}>
            {s.by_day.map((d) => (
              <div key={d.day} className="day-bar" title={t('{bookings} طلب · {finished} خلص', { bookings: d.bookings, finished: d.finished })}>
                <span className="num small">{n(d.bookings)}</span>
                <i style={{ height: `${Math.max(6, (d.bookings / max) * 100)}%` }} />
                <span className="small muted num">{adminBucketLabel(d.day, bucket, uiLocale())}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      <AdminHomeReport id="admin-goals" title={t('أهداف الشهر')}><AdminGoals /></AdminHomeReport>
      {s.by_area.length > 0 && (
        <AdminHomeReport id="admin-areas" title={t('المحلات حسب المنطقة')}>
          <div className="grid gap-2">{s.by_area.map((a) => <div key={a.area} className="between"><span>{a.area}</span><b className="num">{n(a.n)}</b></div>)}</div>
        </AdminHomeReport>
      )}
      <AdminHomeReport id="admin-activity" title={t('النشاط والرجوع')}><AdminActivity a={activity} /></AdminHomeReport>
      <AdminHomeReport id="admin-signups" title={t('المحلات الجديدة جت منين')}><AdminSignupSources from={range[0]} to={range[1]} /></AdminHomeReport>
      <AdminHomeReport id="admin-visits" title={t('زيارات الموقع')}><AdminVisits from={range[0]} to={range[1]} data={visits} /></AdminHomeReport>
      <AdminHomeReport id="admin-installs" title={t('تحميل التطبيق')}><AdminInstalls from={range[0]} to={range[1]} counts={installs} /></AdminHomeReport>
      <AdminHomeReport id="admin-codes" title={t('أكواد التحقق')}><AdminOtpUsage from={range[0]} to={range[1]} /></AdminHomeReport>
      <AdminHomeReport id="admin-ai" title={t('استخدام حمادة')}><AdminAiUsage from={range[0]} to={range[1]} /></AdminHomeReport>
    </section>
  );
}
