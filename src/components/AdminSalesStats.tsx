'use client';
// Booking Rules V4 7.3: numbers per salesperson. Registered, live, working and paid stay separate columns: a sign-up is
// not a sale. Every number comes from admin_sales_stats, which credits a shop to one person only.
import { useEffect, useState, type CSSProperties } from 'react';
import { call } from '@/lib/sb';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/lib/prefs-context';
import { Loading } from '@/components/ui';
import Icon from './Icon';

type Row = { id: string | null; name: string | null; total: boolean; leads: number; contacted: number; interested: number; joined: number; joined_paid: number;
  join_days: number | null; registered: number; live: number; working: number; paid: number; pay_days: number | null; late: number };
type Col = [keyof Row, string];
const SHOPS: Col[] = [['registered', 'اتسجل'], ['live', 'اشتراكه شغال'], ['working', 'بيستخدم'], ['paid', 'دفع'], ['pay_days', 'أيام لحد أول دفع'], ['late', 'متابعات متأخرة']];
const LEADS: Col[] = [['leads', 'محل اتضاف'], ['contacted', 'اتكلمنا معاه'], ['interested', 'مهتم'], ['joined', 'محله اتسجل'], ['joined_paid', 'دفع'], ['join_days', 'أيام لحد التسجيل']];
// on a phone the name wraps and stays in view while the numbers scroll
const WHO: CSSProperties = { top: 'auto', insetInlineStart: 0, whiteSpace: 'normal', minWidth: 96, maxWidth: 180 };

export default function AdminSalesStats() {
  const t = useT();
  const [days, setDays] = useState(30);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let live = true;
    setRows(null); setErr('');
    call<Row[]>('admin_sales_stats', { p_days: days }).then((r) => { if (live) setRows(r); }).catch((e) => { if (live) setErr((e as Error).message); });
    return () => { live = false; };
  }, [days]);
  const table = (title: string, cols: Col[]) => (
    <div className="table-wrap" role="region" aria-label={t(title)} tabIndex={0}><table className="table small">
      <thead><tr><th scope="col">{t('الموظف')}</th>{cols.map(([k, l]) => <th key={k} scope="col">{t(l)}</th>)}</tr></thead>
      <tbody>{rows!.map((r) => <tr key={r.total ? 'all' : r.id ?? 'none'}>
        <th scope="row" style={WHO}>{r.total ? t('كل الفريق') : r.id ? r.name ?? '—' : t('من غير مسؤول')}</th>
        {cols.map(([k]) => <td key={k} className={`num${k === 'late' && r.late ? ' err' : ''}`}>{r[k] === null ? '—' : r[k].toLocaleString(uiLocale())}</td>)}</tr>)}</tbody>
    </table></div>
  );
  return (
    <section className="card grid gap-3">
      <div className="between wrap">
        <h2 className="h3 row"><Icon name="chart" size={22} />{t('أرقام فريق المبيعات')}</h2>
        <select className="input sm" aria-label={t('الفترة')} value={days} onChange={(e) => setDays(Number(e.target.value))}>
          <option value={30}>{t('آخر 30 يوم')}</option><option value={90}>{t('آخر 90 يوم')}</option><option value={365}>{t('آخر سنة')}</option></select>
      </div>
      {err ? <p className="err" role="alert">{err}</p> : !rows ? <Loading /> : <>
        <h3 className="h4">{t('محلات اتسجلت في الفترة')}</h3>
        {table('محلات اتسجلت في الفترة', SHOPS)}
        <p className="small muted">{t('«بيستخدم» يعني عمل حجز أو فاتورة في آخر 30 يوم. «دفع» يعني دفع اشتراك واتأكد. المتابعات المتأخرة لحد النهارده، مش للفترة بس.')}</p>
        <h3 className="h4">{t('محلات ضفناها في الفترة قبل ما تسجل')}</h3>
        {table('محلات ضفناها في الفترة قبل ما تسجل', LEADS)}
        <p className="small muted">{t('كل محل محسوب لموظف واحد: المسؤول عنه دلوقتي في «متابعة المحلات»، ولو مفيش يبقى اللي كان بيتابعه قبل ما يسجل، ولو مفيش يبقى اللي سجّله لصاحبه. الأيام هي الرقم اللي في النص، مش المتوسط.')}</p>
      </>}
    </section>
  );
}
