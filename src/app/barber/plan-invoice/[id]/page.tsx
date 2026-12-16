'use client';
import { useParams } from 'next/navigation';
import { useT } from '@/lib/prefs-context';
import Icon from '@/components/Icon';
import { Loaded, useLoad } from '@/components/ui';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';
import { SITE } from '@/lib/site';

type Refund = { egp: number; method: string; ref: string | null; reason: string; at: string };
type PlanInvoice = {
  id: string; number: number; kind?: 'plan' | 'branches' | 'quota_addon'; branches?: string[]; created_at: string; settled_at: string | null; plan_name: string; plan_name_en: string | null;
  cycle: 'month' | 'year'; plan_change: 'upgrade' | 'downgrade' | null; period_start: string | null; period_end: string | null;
  egp: number; discount_pct: number; coupon: string | null; coupon_pct: number | null; coupon_amount: number | null;
  free_months: number | null; ref_credits: number; provider: string; payer_ref: string | null;
  shop: { name: string; area: string | null; owner: string | null }; refunds: Refund[]; refunded: number;
};

const day = (iso: string | null) => iso
  ? new Date(iso).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Cairo' }) : '—';
const n = (x: number) => x.toLocaleString(uiLocale());
const METHOD: Record<string, string> = { vodafone_cash: 'فودافون كاش', instapay: 'إنستاباي', coupon: 'كوبون', bank: 'تحويل بنكي', cash: 'كاش' };

/**
 * One paid plan invoice from احلقلي to the shop (R19.11). «اطبع / احفظ PDF» uses the browser's print,
 * where «Save as PDF» makes the PDF. The database decides who may open it: the owner or a payments admin.
 */
export default function PlanInvoicePage() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const state = useLoad(() => call<PlanInvoice>('plan_invoice', { p_invoice: id }), [id]);
  return (
    <main id="main" className="container grid gap-3" style={{ maxWidth: 760, paddingBlock: 24 }}>
      <Loaded state={state} loadingLabel={t('بنحمّل الفاتورة...')}>
        {(inv) => (
          <>
            <div className="between">
              <a className="btn sm ghost" href="/barber"><Icon name="chevron" size={16} />{t('رجوع')}</a>
              <button className="btn sm" onClick={() => window.print()}><Icon name="print" size={16} />{t('اطبع / احفظ PDF')}</button>
            </div>
            <article className="card print-area plan-invoice grid gap-3">
              <header className="between">
                <div className="grid">
                  <b className="h3">{t('احلقلي')}</b>
                  <span className="small muted" dir="ltr">{SITE.replace(/^https?:\/\//, '')}</span>
                </div>
                <div className="grid" style={{ textAlign: 'end' }}>
                  <b>{t('فاتورة اشتراك')}</b>
                  <span className="small">{t('رقم الفاتورة')}: <b dir="ltr">#{inv.number}</b></span>
                  <span className="small">{t('تاريخ الدفع')}: {day(inv.settled_at ?? inv.created_at)}</span>
                </div>
              </header>
              <section className="grid">
                <span className="small muted">{t('الفاتورة لـ')}</span>
                <b>{inv.shop.name}</b>
                {inv.shop.area && <span className="small">{inv.shop.area}</span>}
                {inv.shop.owner && <span className="small">{inv.shop.owner}</span>}
              </section>
              <table className="plan-invoice-lines">
                <tbody>
                  {inv.kind === 'branches' && <tr><th>{t('رسوم الفروع')}</th><td>{(inv.branches ?? []).join('، ')}</td></tr>}
                  <tr><th>{inv.kind === 'quota_addon' ? t('الإضافة') : t('الباقة')}</th><td>{inv.plan_name}{inv.kind === 'quota_addon' ? '' : ` · ${inv.cycle === 'month' ? t('شهر') : t('سنة')}`}
                    {inv.plan_change === 'upgrade' ? ` · ${t('ترقية')}` : inv.plan_change === 'downgrade' ? ` · ${t('تخفيض')}` : ''}</td></tr>
                  <tr><th>{t('المدة')}</th><td>{day(inv.period_start)} – {day(inv.period_end)}</td></tr>
                  {inv.discount_pct > 0 && <tr><th>{t('خصم')}</th><td>{n(inv.discount_pct)}%</td></tr>}
                  {inv.coupon && <tr><th>{t('كوبون')}</th><td dir="ltr">{inv.coupon}{inv.coupon_pct ? ` (${inv.coupon_pct}%)` : inv.coupon_amount ? ` (-${inv.coupon_amount})` : ''}</td></tr>}
                  {!!inv.free_months && <tr><th>{t('شهور ببلاش')}</th><td>{n(inv.free_months)}</td></tr>}
                  <tr><th>{t('طريقة الدفع')}</th><td>{t(METHOD[inv.provider] ?? inv.provider)}{inv.payer_ref ? <span dir="ltr"> · {inv.payer_ref}</span> : null}</td></tr>
                  <tr className="total"><th>{t('المدفوع')}</th><td><b>{n(inv.egp)} {t('جنيه')}</b></td></tr>
                  {inv.refunds.map((r, k) => (
                    <tr key={k}><th>{t('استرداد')} · {day(r.at)}</th><td>-{n(r.egp)} {t('جنيه')} · {t(METHOD[r.method] ?? r.method)} · {r.reason}</td></tr>
                  ))}
                  {inv.refunded > 0 && <tr className="total"><th>{t('الصافي')}</th><td><b>{n(inv.egp - inv.refunded)} {t('جنيه')}</b></td></tr>}
                </tbody>
              </table>
              <p className="small muted">{t('الفاتورة دي من احلقلي لصاحب المحل عن اشتراك الباقة، مش فاتورة لزبون.')}</p>
            </article>
          </>
        )}
      </Loaded>
    </main>
  );
}
