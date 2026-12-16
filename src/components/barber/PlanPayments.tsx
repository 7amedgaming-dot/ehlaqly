'use client';
import { useCallback, useEffect, useState } from 'react';
import { useT } from '@/lib/prefs-context';
import Icon from '@/components/Icon';
import { ErrorNote } from '@/components/ui';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';

type Row = { id: string; number: number | null; plan_name: string; kind?: 'plan' | 'branches' | 'quota_addon'; cycle: 'month' | 'year'; egp: number; provider: string;
  status: 'paid' | 'failed' | 'pending'; created_at: string; reject_reason: string | null; refunded: number };
type Page = { items: Row[]; more: boolean };

const day = (iso: string) => new Date(iso).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Cairo' });
const n = (x: number) => x.toLocaleString(uiLocale());
const METHOD: Record<string, string> = { vodafone_cash: 'فودافون كاش', instapay: 'إنستاباي', coupon: 'كوبون', bank: 'تحويل بنكي', cash: 'كاش' };

/** «مدفوعاتك»: every plan payment, newest first, with the printable invoice and what was refunded (R19.11). */
export default function PlanPayments({ shopId }: { shopId: string }) {
  const t = useT();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [more, setMore] = useState(false);
  const [err, setErr] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (before: string | null) => {
    setBusy(true); setErr(null);
    try {
      const p = await call<Page>('plan_payment_history', { p_shop: shopId, p_before: before, p_limit: 10 });
      setRows((r) => (before ? [...(r ?? []), ...p.items] : p.items));
      setMore(p.more);
    } catch (e) { setErr(e); } finally { setBusy(false); }
  }, [shopId]);
  useEffect(() => { void load(null); }, [load]);

  if (err && !rows) return <ErrorNote error={err} retry={() => void load(null)} />;
  if (!rows?.length) return null;
  return (
    <section className="grid gap-2">
      <h2 className="desk-h"><Icon name="receipt" size={20} />{t('مدفوعاتك')}</h2>
      {rows.map((i) => (
        <div key={i.id} className="qitem">
          <span className={`pill ${i.status === 'paid' ? 'ok' : i.status === 'pending' ? 'warn' : 'busy'}`}>
            {i.status === 'paid' ? t('اتأكد') : i.status === 'pending' ? t('بتتراجع') : t('اترفض')}
          </span>
          <div className="qmain">
            <b>{i.kind === 'branches' ? t('رسوم الفروع') : i.plan_name}{i.kind === 'quota_addon' ? '' : ` · ${i.cycle === 'month' ? t('شهر') : t('سنة')}`}{i.number ? ` · #${i.number}` : ''}</b>
            {n(i.egp)} {t('جنيه ·')} {t(METHOD[i.provider] ?? i.provider)} · {day(i.created_at)}
            {i.reject_reason ? ` · ${i.reject_reason}` : ''}
            {i.refunded > 0 && <span className="small"> · {t('رجعلك {n} جنيه', { n: n(i.refunded) })}</span>}
          </div>
          {i.status === 'paid' && (
            <a className="btn sm ghost" href={`/barber/plan-invoice/${i.id}`} target="_blank" rel="noopener">
              <Icon name="receipt" size={16} />{t('الفاتورة')}
            </a>
          )}
        </div>
      ))}
      {err != null && <ErrorNote error={err} />}
      {more && (
        <button className="btn sm ghost" disabled={busy} onClick={() => void load(rows[rows.length - 1].created_at)}>
          {busy ? t('لحظة...') : t('أقدم')}
        </button>
      )}
    </section>
  );
}
