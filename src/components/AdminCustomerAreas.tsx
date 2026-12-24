'use client';
// Admin 4.0 (4.5ب): customers by governorate and city, from the shops they booked with (admin_customer_areas). Grouped
// only: the database sends no number for a place with 1 to 4 customers.
import { useEffect, useState } from 'react';
import { useT } from '@/lib/prefs-context';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';

type Row = { gov: string | null; gov_en: string | null; city: string | null; city_en: string | null; live: number; customers: number | null };
const n = (x: number) => x.toLocaleString(uiLocale());
const isEn = () => uiLocale().startsWith('en');

export default function AdminCustomerAreas() {
  const t = useT();
  const [rows, setRows] = useState<Row[] | null | undefined>();   // undefined = loading, null = could not be read
  useEffect(() => {
    let active = true;
    void call<Row[]>('admin_customer_areas').then((r) => { if (active) setRows(Array.isArray(r) ? r : null); }).catch(() => { if (active) setRows(null); });
    return () => { active = false; };
  }, []);
  const place = (r: Row) => [isEn() ? r.gov_en : r.gov, (isEn() && r.city_en) || r.city].filter(Boolean).join(' · ') || t('مش متحدد');
  return (
    <section className="card grid gap-2" aria-label={t('الزباين بالمنطقة')}>
      <b>{t('الزباين بالمنطقة')}</b>
      <small className="muted">{t('زباين طلبوا حجز في آخر 90 يوم، حسب مكان المحل اللي حجزوا فيه. مش بنعرض مكان الزبون.')}</small>
      {!rows ? <p className="muted small" role="status">{rows === null ? t('الأرقام مش متاحة دلوقتي.') : t('بنحسب الأرقام...')}</p>
        : !rows.length ? <p className="muted small" role="status">{t('لسه مفيش حجوزات ولا محلات ظاهرة.')}</p>
        : <div className="table-wrap" tabIndex={0}><table>
          <thead><tr><th>{t('المنطقة')}</th><th>{t('زباين')}</th><th>{t('محلات ظاهرة')}</th></tr></thead>
          <tbody>{rows.map((r) => <tr key={`${r.gov}|${r.city}`}><td>{place(r)}</td>
            <td className="num">{r.customers == null ? t('أقل من 5') : n(r.customers)}</td><td className="num">{n(r.live)}</td></tr>)}</tbody>
        </table></div>}
    </section>
  );
}
