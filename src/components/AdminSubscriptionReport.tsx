'use client';
// Admin 4.0 (4.6ب): free period to paying, renewals, why shops left and the break-even point (admin_subscription_report).
// Counts are always shown next to a percent, and nothing to count says so instead of 0%.
import { useEffect, useState } from 'react';
import { useT } from '@/lib/prefs-context';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';

type Report = { trial: { paid: number; left: number }; renewal: { renewed: number; waiting: number; lost: number };
  ended: number; no_reason: number; reasons: { reason: string; n: number }[];
  fixed_monthly: number; paying: number; break_even: { plan: string; egp: number; shops: number | null }[] };
const n = (x: number) => Number(x).toLocaleString(uiLocale(), { maximumFractionDigits: 2 });

export default function AdminSubscriptionReport({ from, to, revision }: { from: string; to: string; revision: number }) {
  const t = useT();
  const key = `${from}|${to}|${revision}`;
  const [got, setGot] = useState<{ key: string; data: Report | null } | null>(null);   // data null = could not be read
  useEffect(() => {
    let active = true;
    void call<Report>('admin_subscription_report', { p_from: from, p_to: to })
      .then((data) => { if (active) setGot({ key, data: data?.trial ? data : null }); }).catch(() => { if (active) setGot({ key, data: null }); });
    return () => { active = false; };
  }, [from, to, key]);
  const r = got?.key === key ? got.data : undefined;
  const rate = (good: number, bad: number) => (good + bad
    ? t('{good} من {all} ({pct}%)', { good: n(good), all: n(good + bad), pct: n(Math.round((good / (good + bad)) * 100)) }) : '—');
  return (
    <section className="grid gap-3" aria-label={t('الاشتراكات ونقطة التعادل')}>
      <b>{t('الاشتراكات ونقطة التعادل')}</b>
      {!r ? <p className="muted small" role="status">{r === null ? t('الأرقام مش متاحة دلوقتي.') : t('بنحسب الأرقام...')}</p> : <>
        <div className="kpi-grid">
          <div className="kpi" data-kpi="trial"><b className="num">{rate(r.trial.paid, r.trial.left)}</b><span>{t('دفعوا بعد الفترة المجانية')}</span>
            {r.trial.paid + r.trial.left === 0 && <small className="muted">{t('مفيش فترة مجانية خلصت في المدة دي.')}</small>}</div>
          <div className="kpi" data-kpi="renewal"><b className="num">{rate(r.renewal.renewed, r.renewal.lost)}</b><span>{t('جددوا اشتراكهم')}</span>
            {r.renewal.waiting > 0 ? <small className="muted">{t('{n} لسه في المهلة ومش محسوبين', { n: n(r.renewal.waiting) })}</small>
              : r.renewal.renewed + r.renewal.lost === 0 && <small className="muted">{t('مفيش اشتراك مدفوع خلص في المدة دي.')}</small>}</div>
          <div className="kpi" data-kpi="paying"><b className="num">{n(r.paying)}</b><span>{t('محلات بتدفع دلوقتي')}</span></div>
        </div>
        <div className="grid gap-1"><b>{t('ليه المحلات وقفت ({n} خلص اشتراكها دلوقتي)', { n: n(r.ended) })}</b>
          {r.reasons.map((x) => <div key={x.reason} className="between small"><span>{t(x.reason)}</span><b className="num">{n(x.n)}</b></div>)}
          {r.no_reason > 0 && <div className="between small"><span className="muted">{t('من غير سبب متسجّل')}</span><b className="num">{n(r.no_reason)}</b></div>}
          <small className="muted">{t('السبب بيكتبه الفريق من «متابعة المحلات».')}</small></div>
        <div className="grid gap-1"><b>{t('نقطة التعادل')}</b>
          {Number(r.fixed_monthly) > 0 ? <>
            <small className="muted">{t('المصاريف الثابتة {egp} ج في الشهر. ده عدد المحلات اللي يغطيها لو كلهم على باقة واحدة بسعرها الشهري الكامل، من غير مصاريف المرة الواحدة.', { egp: n(r.fixed_monthly) })}</small>
            {r.break_even.map((x) => <div key={x.plan} className="between small"><span>{x.plan} · <span className="num">{n(x.egp)}</span> {t('ج')}</span>
              <b className="num">{x.shops == null ? '—' : t('{n} محل', { n: n(x.shops) })}</b></div>)}
          </> : <p className="muted small">{t('سجّل المصاريف الثابتة شهريًا من «المصاريف» عشان نحسبها.')}</p>}</div>
      </>}
    </section>
  );
}
