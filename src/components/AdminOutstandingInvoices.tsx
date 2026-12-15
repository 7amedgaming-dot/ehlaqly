'use client';

import { useState } from 'react';
import Icon from '@/components/Icon';
import AdminReportExport from '@/components/AdminReportExport';
import { useT } from '@/lib/prefs-context';
import { uiLocale } from '@/lib/i18n';

export type OutstandingInvoice = { id: string; shop: string; plan: string; egp: number; created_at: string; submitted: boolean; days: number };
type Proof = 'all' | 'submitted' | 'missing';

/** The existing admin_books RPC returns currently pending invoices, independent of the report period.
 * This is a read-only follow-up list, not a receivables ledger or evidence of money received.
 */
export default function AdminOutstandingInvoices({ invoices }: { invoices: OutstandingInvoice[] }) {
  const t = useT();
  const [search, setSearch] = useState('');
  const [proof, setProof] = useState<Proof>('all');
  const [sort, setSort] = useState<'oldest' | 'newest'>('oldest');
  const q = search.trim().toLocaleLowerCase();
  const rows = invoices.filter(x => (proof === 'all' || x.submitted === (proof === 'submitted')) &&
    (!q || [x.shop, x.plan, x.id].some(v => v.toLocaleLowerCase().includes(q))))
    .sort((a,b) => (sort === 'oldest' ? 1 : -1) * (Date.parse(a.created_at) - Date.parse(b.created_at)) || a.id.localeCompare(b.id));
  const n = (x: number) => x.toLocaleString(uiLocale(), { maximumFractionDigits: 2 });
  const day = (x: string) => new Date(x).toLocaleDateString(uiLocale(), { timeZone: 'Africa/Cairo' });
  const status = (x: OutstandingInvoice) => t(x.submitted ? 'إثبات تحويل مرسل' : 'بدون إثبات تحويل');
  const title = t('متابعة الفواتير المعلقة');
  const scope = t('لقطة حالية للفواتير المعلقة، مستقلة عن الفترة المالية المختارة.');
  return <section className="grid gap-2" aria-label={title}>
    <b className="row"><Icon name="alert" size={18} />{title}</b>
    <small className="muted">{scope} {t('إرسال الإثبات لا يعني تحصيل المبلغ، والفاتورة المعلقة ليست مديونية مؤكدة.')}</small>
    <div className="kpi-grid">
      <div className="kpi"><b className="num">{n(invoices.length)}</b><span>{t('فواتير معلقة')}</span></div>
      <div className="kpi"><b className="num">{n(invoices.filter(x => x.submitted).length)}</b><span>{t('إثبات تحويل مرسل')}</span></div>
      <div className="kpi"><b className="num">{n(invoices.filter(x => !x.submitted).length)}</b><span>{t('بدون إثبات تحويل')}</span></div>
    </div>
    <input className="input" type="search" aria-label={t('ابحث في الفواتير المعلقة')} placeholder={t('ابحث في الفواتير المعلقة')} value={search} onChange={e => setSearch(e.target.value)} />
    <div className="two-inputs">
      <select className="input" aria-label={t('حالة إثبات التحويل')} value={proof} onChange={e => setProof(e.target.value as Proof)}>
        <option value="all">{t('الكل')}</option><option value="submitted">{t('إثبات تحويل مرسل')}</option><option value="missing">{t('بدون إثبات تحويل')}</option>
      </select>
      <select className="input" aria-label={t('الترتيب')} value={sort} onChange={e => setSort(e.target.value as 'oldest' | 'newest')}>
        <option value="oldest">{t('الأقدم أولًا')}</option><option value="newest">{t('الأحدث أولًا')}</option>
      </select>
    </div>
    <small className="muted" role="status">{t('نتائج الفلتر: {value}', { value: n(rows.length) })}</small>
    {rows.length ? <>
      <AdminReportExport title={title} period={scope} file="ehlaqly-pending-invoices" sections={[{
        title, headers: [t('المرجع'), t('المحل'), t('الباقة'), t('جنيه'), t('تاريخ إنشاء الفاتورة'), t('حالة إثبات التحويل')],
        rows: rows.map(x => [x.id, x.shop, x.plan, x.egp, day(x.created_at), status(x)]),
      }]} />
      {rows.map(x => <article key={x.id} className="admin-shop grid gap-1" data-pending-invoice={x.id}>
        <div className="between wrap"><b>{x.shop}</b><b className="num">{n(x.egp)} {t('ج')}</b></div>
        <span className="small">{x.plan} · <time dateTime={x.created_at}>{day(x.created_at)}</time></span>
        <span className="small muted">{status(x)}</span>
      </article>)}
    </> : <p className="muted small">{t('مفيش فواتير معلقة مطابقة.')}</p>}
  </section>;
}
