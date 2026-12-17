'use client';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { askConfirm, askText } from '@/components/Dialogs';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/lib/prefs-context';
import { call, callOr } from '@/lib/sb';

type Totals = { revenue: number; other: number; refunds: number; expenses: number; fees: number; result: number;
  treasuries: { key: string; name: string; kind: string; balance: number }[] };
type Open = { transfers: number; fixed_due: number; no_receipt: number; unassigned: number; negative: number };
type Status = { closed_until: string | null; super: boolean; next: { month: string; totals: Totals; open: Open; needs_note: boolean } | null;
  closes: { id: string; month: string; note: string; totals: Totals; closed_at: string; reopened_at: string | null; reopen_reason: string | null }[] };
const n = (x: number | string) => Number(x).toLocaleString(uiLocale(), { maximumFractionDigits: 2 });
const monthName = (m: string) => new Date(m + 'T00:00:00Z').toLocaleDateString(uiLocale(), { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** Closing a month of the platform's books: what the month came to, what is still open in it, and past closes. Only the super admin closes or reopens. */
export default function AdminPeriodClose({ revision, onChange }: { revision: number; onChange: () => void }) {
  const t = useT();
  const [s, setS] = useState<Status | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    // null: the server has no month close yet (before the migration); the reports still work
    void callOr<Status | null>('admin_period_status', {}, async () => null)
      .then((value) => { if (active) setS(value && Array.isArray(value.closes) ? value : null); })
      .catch((e) => { if (active) setErr((e as Error).message); });
    return () => { active = false; };
  }, [revision]);
  const run = async (job: () => Promise<unknown>) => {
    setBusy(true); setErr(null);
    try { await job(); onChange(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const close = async (next: NonNullable<Status['next']>) => {
    const month = monthName(next.month);
    const note = next.needs_note
      ? await askText(t('في {month} حاجات لسه مفتوحة. هتقفله ليه كده؟', { month }), { ok: t('اقفل الشهر'), required: true })
      : await askConfirm(t('تقفل {month}؟ بعدها محدش يقدر يسجّل أو يلغي حاجة بتاريخه.', { month }), { ok: t('اقفل الشهر') }) ? '' : null;
    if (note !== null) await run(() => call('admin_period_close', { p_month: next.month, p_note: note }));
  };
  const reopen = async (month: string) => {
    const reason = await askText(t('ليه هتفتح {month} تاني؟ السبب بيتسجل في السجل.', { month: monthName(month) }), { ok: t('افتح الشهر'), required: true });
    if (reason !== null) await run(() => call('admin_period_reopen', { p_month: month, p_reason: reason }));
  };
  if (!s) return err ? <p className="err" role="alert">{err}</p> : null;
  const last = s.closes.filter((c) => !c.reopened_at).map((c) => c.month).sort().at(-1);
  const row = (label: string, value: number) => <div className="between small"><span>{label}</span><b className="num" dir="ltr">{n(value)}</b></div>;
  const totals = (x: Totals) => <>
    {row(t('دخل الاشتراكات'), x.revenue)}
    {!!Number(x.other) && row(t('إيراد تاني'), x.other)}
    {row(t('جنيه مرتجعات'), x.refunds)}
    {row(t('جنيه مصاريف'), x.expenses)}
    {!!Number(x.fees) && row(t('رسوم التحويل'), x.fees)}
    {row(t('صافي الشهر'), x.result)}
    {x.treasuries.map((tr) => <div key={tr.key} className="between small muted"><span>{t('رصيد {name} آخر الشهر', { name: tr.kind === 'unassigned' ? t('غير محددة') : tr.name })}</span><span className="num" dir="ltr">{n(tr.balance)}</span></div>)}
  </>;
  const open = s.next?.open;
  return (
    <section className="grid gap-3" aria-label={t('تقفيل الشهر')}>
      <b className="row"><Icon name="lock" size={18} />{t('تقفيل الشهر')}</b>
      <p className="small muted">{s.closed_until ? t('الحسابات مقفولة لحد {day}.', { day: s.closed_until }) : t('مفيش شهر مقفول لسه.')}</p>
      {s.next && open ? <div className="card grid gap-2">
        <b>{monthName(s.next.month)}</b>
        {totals(s.next.totals)}
        {s.next.needs_note && <div className="note warn"><div className="grid gap-1">
          <b>{t('راجع دول قبل القفل')}</b>
          {open.transfers > 0 && <span>{t('تحويلات مستنية مراجعة: {n}', { n: n(open.transfers) })}</span>}
          {open.fixed_due > 0 && <span>{t('مصاريف ثابتة ما اتدفعتش: {n}', { n: n(open.fixed_due) })}</span>}
          {open.no_receipt > 0 && <span>{t('مصاريف من غير إيصال: {n}', { n: n(open.no_receipt) })}</span>}
          {open.unassigned > 0 && <span>{t('فيه فلوس في خزنة «غير محددة»')}</span>}
          {open.negative > 0 && <span>{t('خزائن رصيدها بالسالب: {n}', { n: n(open.negative) })}</span>}
        </div></div>}
        {s.super ? <button type="button" className="btn sm" disabled={busy} onClick={() => void close(s.next!)}>{busy ? t('جاري الحفظ...') : t('اقفل الشهر')}</button>
          : <p className="small muted">{t('قفل الشهر للمدير العام بس.')}</p>}
      </div> : <p className="small muted">{t('مفيش شهر جاهز للقفل دلوقتي. الشهر بيتقفل بعد ما يخلص.')}</p>}
      {err && <p className="err" role="alert">{err}</p>}
      {s.closes.map((c) => (
        <details key={c.id} className="small">
          <summary>{monthName(c.month)} · {c.reopened_at ? t('اتفتح تاني') : t('مقفول')}</summary>
          <div className="grid gap-1">
            {totals(c.totals)}
            {c.note && <span>{t('ملاحظة')}: {c.note}</span>}
            {c.reopen_reason && <span>{t('سبب الفتح: {v0}', { v0: c.reopen_reason })}</span>}
            {s.super && !c.reopened_at && c.month === last && <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void reopen(c.month)}>{t('افتح الشهر')}</button>}
          </div>
        </details>
      ))}
    </section>
  );
}
