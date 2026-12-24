'use client';
// Admin 4.0 (4.1أ): the short answers at the top of the home page. Each card opens its own report.
// A number that can't be read, or that was not counted yet, says «غير متاح»; it is never shown as 0.
import { useEffect, useState } from 'react';
import Icon, { type IconName } from '@/components/Icon';
import type { Activity } from '@/components/AdminActivity';
import type { InstallCounts } from '@/components/AdminInstalls';
import { SOURCE_NAMES, type Visits } from '@/components/AdminVisits';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/lib/prefs-context';
import { call } from '@/lib/sb';

type Books = { revenue_egp: number; expenses: number; profit_egp: number; expenses_by_category: { category: string; amount: number }[] };
type Sales = { total: boolean; registered: number; paid: number; late: number };
/** undefined = still loading, null = could not be read */
export type Loaded<T> = T | null | undefined;

const n = (x: number) => x.toLocaleString(uiLocale());

export default function AdminOverview({ from, to, activity, visits, installs, canBooks, canSales }: {
  from: string; to: string; activity: Loaded<Activity>; visits: Loaded<Visits>; installs: Loaded<InstallCounts>; canBooks: boolean; canSales: boolean;
}) {
  const t = useT();
  const [books, setBooks] = useState<Loaded<Books>>();
  const [sales, setSales] = useState<Loaded<Sales>>();
  useEffect(() => {
    if (!canBooks) return;
    let live = true;
    setBooks(undefined);
    void call<Books>('admin_books', { p_from: from, p_to: to }).then((r) => { if (live) setBooks(r ?? null); }).catch(() => { if (live) setBooks(null); });
    return () => { live = false; };
  }, [canBooks, from, to]);
  useEffect(() => {
    if (!canSales) return;
    let live = true;
    void call<Sales[]>('admin_sales_stats', { p_days: 30 })
      .then((r) => { if (live) setSales(r?.find((x) => x.total) ?? null); }).catch(() => { if (live) setSales(null); });
    return () => { live = false; };
  }, [canSales]);

  const card = (key: string, icon: IconName, href: string, label: string, source: Loaded<unknown>, value: number | null | undefined, note = '') => (
    <a key={key} href={href} className="kpi" data-overview={key}>
      <Icon name={icon} size={22} />
      <b className="num">{source === undefined ? '…' : value == null ? t('غير متاح') : n(value)}</b>
      <span>{label}</span>{value != null && note && <small className="muted">{note}</small>}
    </a>
  );
  const since = (x: Loaded<{ since: string | null }>) => !!x?.since && to >= x.since;   // before the first count the number is unknown
  const opened = activity?.customers && activity.barbers ? activity.customers.day + activity.barbers.day : null;
  const top = visits?.sources[0];
  const presses = since(installs) ? installs!.rows.filter((r) => r.kind !== 'pwa_installed').reduce((a, r) => a + r.n, 0) : null;
  const ads = books?.expenses_by_category.filter((x) => x.category === 'ads').reduce((a, x) => a + Number(x.amount), 0);

  return (
    <section className="card grid gap-2" aria-label={t('نظرة سريعة')}>
      <b>{t('نظرة سريعة')}</b>
      <div className="kpi-grid">
        {card('opened', 'users', '#admin-activity', t('حساب فتح احلقلي آخر يوم في الفترة'), activity, opened,
          opened == null ? '' : t('زباين {a} · حلاقين {b}', { a: n(activity!.customers!.day), b: n(activity!.barbers!.day) }))}
        {card('open_shops', 'store', '#admin-activity', t('محل مفتوح دلوقتي'), activity, activity?.shops.open, activity ? t('من {n} ظاهر للزباين', { n: n(activity.shops.live) }) : '')}
        {card('visitors', 'chart', '#admin-visits', t('جهاز زار الموقع في الفترة'), visits, since(visits) ? visits!.visitors : null,
          top ? t('أكتر مصدر: {source}', { source: t(SOURCE_NAMES[top.key] ?? top.key) }) : '')}
        {card('downloads', 'plus', '#admin-installs', t('ضغطة تحميل للتطبيق'), installs, presses, t('مش عدد التثبيت الفعلي'))}
        {canBooks && card('profit', 'cash', '#books', t('جنيه نتيجة التشغيل في الفترة'), books, books?.profit_egp,
          books ? t('محصّل {a} · مصروفات {b}', { a: n(books.revenue_egp), b: n(books.expenses) }) : '')}
        {canBooks && card('ads', 'receipt', '#books', t('جنيه مصروف إعلانات'), books, ads, t('المسجّل في السيستم بس'))}
        {canSales && card('sales', 'phone', '#crm?view=sales', t('محل سجّل آخر 30 يوم'), sales, sales?.registered,
          sales ? t('دفع {a} · متابعات متأخرة {b}', { a: n(sales.paid), b: n(sales.late) }) : '')}
      </div>
    </section>
  );
}
