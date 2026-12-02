'use client';

import { useEffect, useState } from 'react';
import { useT } from '@/components/PrefsProvider';
import { ErrorNote, Loading } from '@/components/ui';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';

const sections = [
  ['receipts', 'فواتير المحل'],
  ['shop_customers', 'سجل الزباين'],
  ['acc_accounts', 'الحسابات'],
  ['acc_ledger', 'حركات الحسابات'],
  ['acc_shifts', 'ورديات الخزنة'],
  ['shop_expenses', 'المصاريف'],
  ['acc_period_closes', 'الفترات المقفولة'],
  ['shop_items', 'المنتجات والمشروبات'],
  ['stock_moves', 'حركات المخزون'],
  ['stock_counts', 'عمليات الجرد'],
  ['stock_expiry', 'صلاحية المخزون'],
  ['acc_suppliers', 'الموردين'],
  ['acc_purchases', 'فواتير الشراء'],
  ['acc_purchase_orders', 'أوامر الشراء'],
  ['acc_purchase_returns', 'مرتجعات الموردين'],
  ['acc_staff', 'ملفات العمال'],
  ['acc_staff_pay', 'إعدادات الأجور'],
  ['acc_staff_moves', 'حركات الأجور'],
  ['staff_payslips', 'قسائم الرواتب'],
  ['attendance', 'الحضور والانصراف'],
  ['staff_schedules', 'جداول العمال'],
  ['staff_leaves', 'إجازات العمال'],
  ['staff_advance_requests', 'طلبات السلف'],
] as const;

type Entry = Record<string, unknown>;
type ArchiveResponse = { records: Entry[]; more: boolean };
type ArchivePage = { key: string; data?: ArchiveResponse; error?: string };

const fields: Record<string, string> = {
  no: 'رقم الفاتورة', name: 'الاسم', worker_name: 'اسم العامل', item_name: 'الصنف', supplier_name: 'المورد',
  customer_name: 'اسم الزبون', total: 'الإجمالي', amount: 'المبلغ', due: 'المستحق', price: 'السعر',
  cost: 'التكلفة', qty: 'الكمية', stock: 'المخزون', status: 'الحالة', note: 'ملاحظات',
  created_at: 'التاريخ', at: 'التاريخ', paid_at: 'تاريخ الدفع', expires_on: 'تاريخ الصلاحية',
  in_at: 'وقت الحضور', out_at: 'وقت الانصراف', lines: 'البنود', items: 'البنود',
};

function scalar(value: unknown) {
  if (typeof value === 'number') return value.toLocaleString(uiLocale());
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value)) {
    return new Date(value).toLocaleString(uiLocale(), { timeZone: 'Africa/Cairo' });
  }
  return String(value);
}

function recordTitle(entry: Entry) {
  for (const key of ['no', 'name', 'worker_name', 'item_name', 'supplier_name']) {
    const value = entry[key];
    if (typeof value === 'number') return '#' + value.toLocaleString(uiLocale());
    if (typeof value === 'string' && value.trim()) return value;
  }
  for (const key of ['created_at', 'at', 'opened_at', 'closed_at', 'expires_on']) {
    const value = entry[key];
    if (typeof value === 'string') return new Date(value).toLocaleDateString(uiLocale(), { timeZone: 'Africa/Cairo' });
  }
  return '';
}

export default function ShopRecordArchive({ shopId }: { shopId: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [section, setSection] = useState<string>(sections[0][0]);
  const [page, setPage] = useState(0);
  const [retry, setRetry] = useState(0);
  const [result, setResult] = useState<ArchivePage | null>(null);
  const key = [shopId, section, page, retry].join('|');
  const current = result?.key === key ? result : null;

  useEffect(() => {
    if (!open) return;
    let active = true;
    void call<ArchiveResponse>('shop_record_archive', { p_shop: shopId, p_section: section, p_page: page })
      .then((data) => { if (active) setResult({ key, data }); })
      .catch((error: Error) => { if (active) setResult({ key, error: error.message }); });
    return () => { active = false; };
  }, [open, shopId, section, page, key]);

  return (
    <details className="card" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>{t('سجلات المحل للقراءة فقط')}</summary>
      {open && (
        <div className="grid gap-2 mt-3">
          <label className="field">
            <span>{t('نوع السجل')}</span>
            <select className="input" value={section} onChange={(event) => { setSection(event.target.value); setPage(0); }}>
              {sections.map(([id, label]) => <option key={id} value={id}>{t(label)}</option>)}
            </select>
          </label>
          {!current && <Loading label={t('بنحمّل السجل...')} />}
          {current?.error && (
            <>
              <ErrorNote error={current.error} />
              <button className="btn sm ghost" onClick={() => setRetry((count) => count + 1)}>{t('جرّب تاني')}</button>
            </>
          )}
          {current?.data && (
            <>
              {current.data.records.length === 0 && <p className="small muted">{t('مفيش سجلات هنا.')}</p>}
              {current.data.records.map((entry, index) => (
                <details key={[section, page, entry.id ?? index].join("-")} className="card">
                  <summary dir="auto">{recordTitle(entry) || t('سجل {number}', { number: (page * 20 + index + 1).toLocaleString(uiLocale()) })}</summary>
                  <dl className="grid gap-1 mt-2">
                    {Object.entries(entry).map(([field, value]) => (
                      <div key={field} className="grid gap-1">
                        <dt className="small muted">{t(fields[field] ?? field.replaceAll('_', ' '))}</dt>
                        <dd dir="auto" className="small break-words">{typeof value === 'object' && value != null
                          ? <pre dir="ltr" className="overflow-auto" tabIndex={0}>{JSON.stringify(value, null, 2)}</pre>
                          : scalar(value)}</dd>
                      </div>
                    ))}
                  </dl>
                </details>
              ))}
              <div className="row flex-wrap">
                {page > 0 && <button className="btn sm ghost" onClick={() => setPage(page - 1)}>{t('الصفحة السابقة')}</button>}
                {current.data.more && <button className="btn sm ghost" onClick={() => setPage(page + 1)}>{t('الصفحة التالية')}</button>}
              </div>
            </>
          )}
        </div>
      )}
    </details>
  );
}
