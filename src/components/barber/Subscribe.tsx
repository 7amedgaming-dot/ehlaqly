'use client';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { latinDigits } from '@/lib/format';
import { call } from '@/lib/sb';
import { deskAllows } from '@/lib/desk-access';
import { useT } from '@/components/PrefsProvider';
import { TIER_LABEL } from '@/lib/catalog';

type Quote = { discount_pct: number; egp: number | null; egp_full: number | null; first_month?: boolean };
type Plan = { key: string; name: string; tier: 1 | 2 | 3; mode: string; monthly_tickets: number | null; month: Quote; year: Quote };
type Targets = { vodafone?: string; instapay?: string; instapay_link?: string; name?: string };
type Invoice = { id: string; plan: string; plan_name: string; cycle: 'month' | 'year'; egp: number; provider: 'vodafone_cash' | 'instapay';
  submitted_at: string | null; status: string; created_at: string; reject_reason?: string | null; period_end?: string | null };
type Status = { state: string; sub: { plan: string; cycle: string; status: string; trial_ends_at: string | null; period_end: string | null } | null;
  pending: Invoice | null; last: Invoice[] | null; targets: Targets };

const day = (iso: string) => new Date(iso).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Cairo' });
const n = (x: number) => x.toLocaleString('ar-EG');
const METHOD = { vodafone_cash: 'فودافون كاش', instapay: 'إنستاباي' } as const;

/**
 * الاشتراك: the owner picks a plan (50% off at launch), month or year, and pays احلقلي by
 * Vodafone Cash or InstaPay. After sending the transfer details, the admin confirms and the plan starts.
 */
export default function Subscribe({ shopId, onChange }: { shopId: string; onChange?: () => void }) {
  const translate = useT();
  const [method, setMethod] = useState<Invoice['provider'] | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [st, setSt] = useState<Status | null>(null);
  const [cycle, setCycle] = useState<'month' | 'year'>('month');
  const [pick, setPick] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const [p, s] = await Promise.all([call<Plan[]>('plans_public', { p_shop: shopId }), call<Status>('plan_status', { p_shop: shopId })]);
      setPlans(p); setSt(s);
      setPick((x) => x ?? s.sub?.plan ?? p[0]?.key ?? null);
    } catch (e) { setErr((e as Error).message); }
  }, [shopId]);
  useEffect(() => { void load(); }, [load]);

  if (!plans || !st) return <div className="empty">{err ?? 'بنحمّل الباقات...'}</div>;

  const order = async (method: 'vodafone_cash' | 'instapay') => {
    if (!pick) return;
    setBusy(true); setErr(null);
    try { await call('plan_order', { p_shop: shopId, p_plan: pick, p_cycle: cycle, p_method: method }); setMethod(null); await load(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  const pending = st.pending;
  const updateOrder = async (kind: 'change' | 'cancel' | 'method') => {
    if (!pending) return;
    setBusy(true); setErr(null);
    try {
      const args = { p_shop: shopId, p_invoice: pending.id };
      if (kind === 'method') {
        await call('plan_order_method', { ...args, p_method: pending.provider === 'instapay' ? 'vodafone_cash' : 'instapay' });
      } else {
        await call('plan_order_cancel', args);
        if (kind === 'change') { setPick(pending.plan); setCycle(pending.cycle); }
      }
      setConfirmCancel(false);
      await load();
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  const t = st.targets ?? {};
  const chosen = plans.find((p) => p.key === pick);
  const q = chosen?.[cycle];

  return (
    <div className="grid gap-3">
      <StateLine st={st} plans={plans} />
      {pending?.submitted_at ? (
        <div className="note ok"><Icon name="clock" size={20} />
          <span><b>{translate('بنراجع دفعتك')}</b><br />{translate(pending.plan_name)} · {n(pending.egp)}{' '}{translate('جنيه بـ')}{METHOD[pending.provider]}. أول ما نتأكد إن الفلوس وصلت، الباقة هتشتغل ويوصلك إشعار.</span></div>
      ) : pending ? (
        <>
          <PayNow key={pending.id + pending.provider} inv={pending} targets={t} changing={busy}
            onSent={() => { void load(); onChange?.(); }} onMethod={() => updateOrder('method')} onAction={updateOrder}
            confirmCancel={confirmCancel} setConfirmCancel={setConfirmCancel} />
        </>
      ) : chosen && q && method ? (
        <section className="card grid gap-2">
          <h2 className="desk-h">{translate('راجع طلب الاشتراك')}</h2>
          <p>{translate(chosen.name)} · {translate(cycle === 'month' ? 'شهري' : 'سنوي')} · {n(q.egp!)} {translate('جنيه')}</p>
          {q.first_month && q.discount_pct > 0 && <p>{offerText(q, translate)}</p>}
          <p>{translate(METHOD[method])}</p>
          <div className="row">
            <button type="button" className="btn" disabled={busy} onClick={() => void order(method)}>{translate('أكّد')}</button>
            <button type="button" className="btn ghost" disabled={busy} onClick={() => { setMethod(null); setErr(null); }}>{translate('رجوع')}</button>
          </div>
        </section>
      ) : (
        <>
          <div className="range-seg" role="tablist" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <button role="tab" aria-selected={cycle === 'month'} className={cycle === 'month' ? 'on' : ''} onClick={() => setCycle('month')}>{translate('شهري')}</button>
            <button role="tab" aria-selected={cycle === 'year'} className={cycle === 'year' ? 'on' : ''} onClick={() => setCycle('year')}>{translate('سنوي')}</button>
          </div>
          <div className="plan-cards">
            {plans.map((p) => {
              const qq = p[cycle];
              return (
                <button key={p.key} type="button" className={`plan-card${pick === p.key ? ' on' : ''}`} onClick={() => setPick(p.key)} aria-pressed={pick === p.key}>
                  {p.month.first_month && p.month.discount_pct > 0 && <span className="plan-off">{offerText(p.month, translate)}</span>}
                  <span className="small muted">{TIER_LABEL[p.tier]}</span>
                  <b className="plan-name">{translate(p.name)}</b>
                  <span className="plan-price">
                    {qq.egp != null ? <><b className="num">{n(qq.egp)}</b>{' '}{translate('جنيه')}</> : 'السعر غير متاح حاليًا'}
                    <span className="small muted"> / {cycle === 'month' ? 'شهر' : 'سنة'}</span>
                  </span>
                  {p.month.egp_full != null && p.year.egp != null && (
                    <span className="small muted">{translate('شهري {month} · سنوي {year} جنيه', { month: n(p.month.egp_full), year: n(p.year.egp) })}<br />
                      {translate('وفّر {saving} جنيه بالسنة', { saving: n(12 * p.month.egp_full - p.year.egp) })}</span>
                  )}
                  <span className="small">{p.monthly_tickets ? `لحد ${n(p.monthly_tickets)} عميل من احلقلي في الشهر` : 'عملاء من غير حد'}</span>
                  <span className="small muted">{p.mode === 'simple' ? 'الطلبات على موبايلك وتكلّم الزبون' : 'سيستم كامل: كراسي ودور وقبول تلقائي'}</span>
                  {pick === p.key && <span className="tick"><Icon name="check" size={14} /></span>}
                </button>
              );
            })}
          </div>
          <Features plans={plans} />
          {chosen && q && (
            <section className="card grid gap-3">
              <h2 className="desk-h"><Icon name="wallet" size={22} />{q.egp != null ? `ادفع ${n(q.egp)} جنيه بـ` : 'طرق الدفع'}</h2>
              <div className="pay-methods">
                <button className="pay-method" disabled={busy || q.egp == null || !t.vodafone} onClick={() => setMethod('vodafone_cash')}><b>{translate('فودافون كاش')}</b>{!t.vodafone && <span className="small muted">{translate('قريبًا')}</span>}</button>
                <button className="pay-method" disabled={busy || q.egp == null || !(t.instapay || t.instapay_link)} onClick={() => setMethod('instapay')}><b>{translate('إنستاباي')}</b>{!(t.instapay || t.instapay_link) && <span className="small muted">{translate('قريبًا')}</span>}</button>
              </div>
              {q.egp == null && <p className="note warn"><span>{translate('سعر الاشتراك بالجنيه لسه ما اتحددش. كلّم الدعم.')}</span></p>}
            </section>
          )}
        </>
      )}
      {err && <p className="err" role="alert">{err}</p>}
      {st.last?.length ? (
        <section className="grid gap-2">
          <h2 className="desk-h"><Icon name="receipt" size={20} />{translate('مدفوعاتك')}</h2>
          {st.last.map((i) => (
            <div key={i.id} className="qitem"><span className={`pill ${i.status === 'paid' ? 'ok' : 'busy'}`}>{i.status === 'paid' ? 'اتأكد' : 'اترفض'}</span>
              <div className="qmain"><b>{translate(i.plan_name)} · {i.cycle === 'month' ? 'شهر' : 'سنة'}</b>{n(i.egp)} جنيه · {METHOD[i.provider as keyof typeof METHOD] ?? i.provider} · {day(i.created_at)}{i.reject_reason ? ` · ${i.reject_reason}` : ''}</div></div>
          ))}
        </section>
      ) : null}
    </div>
  );
}

const FEATURES = [
  ['requests', 'طلبات الحجز'], ['queue', 'دور وكراسي'], ['pos', 'الكاشير'],
  ['report', 'تقارير المبيعات'], ['invoices', 'الفواتير'], ['customers', 'دفتر الزباين'],
  ['custom', 'تخصيص لوحة المحل'],
] as const;

function Features({ plans }: { plans: Plan[] }) {
  const t = useT();
  return <div className="card overflow-x-auto">
    <table className="w-full text-center">
      <caption className="font-bold">{t('مقارنة الباقات')}</caption>
      <thead><tr><th scope="col">{t('الميزة')}</th>{plans.map((p) => <th key={p.key} scope="col">{t(p.name)}</th>)}</tr></thead>
      <tbody>{FEATURES.map(([key, label]) => (
        <tr key={key}><th scope="row">{t(label)}</th>{plans.map((p) => {
          const enabled = deskAllows(p, key);
          return <td key={p.key}><span aria-hidden="true">{enabled ? '✓' : '✗'}</span><span className="sr-only">{t(enabled ? 'متاح' : 'غير متاح')}</span></td>;
        })}</tr>
      ))}</tbody>
    </table>
  </div>;
}

function StateLine({ st, plans }: { st: Status; plans: Plan[] }) {
  const t = useT();
  const name = plans.find((p) => p.key === st.sub?.plan)?.name ?? '';
  if (st.state === 'trial' && st.sub?.trial_ends_at) return <p className="note"><Icon name="gift" size={18} /><span>{t('أول شهر ببلاش (شغّال دلوقتي) لحد {date}.', { date: day(st.sub.trial_ends_at) })}</span></p>;
  if (st.state === 'active' && st.sub?.period_end) return <p className="note ok"><Icon name="check" size={18} /><span>باقتك «{name}» شغالة لحد {day(st.sub.period_end)}. تقدر تجدد من دلوقتي وهتتحسب بعد ما الحالية تخلص.</span></p>;
  if (st.state === 'ended' || st.state === 'none') return <p className="note warn"><Icon name="alert" size={18} /><span>مفيش اشتراك شغال، فالمحل مش ظاهر للزباين. اختار باقة وادفع عشان ترجع.</span></p>;
  return null;
}

function offerText(q: Quote, t: ReturnType<typeof useT>) {
  return q.discount_pct === 50
    ? t('أول شهر مدفوع بنص السعر')
    : t('خصم {pct}٪ على أول شهر مدفوع', { pct: n(q.discount_pct) });
}

/** Payment instructions for an order: the amount, where to send it, then the sender details. */
function PayNow({ inv, targets, onSent, onMethod, onAction, changing, confirmCancel, setConfirmCancel }: {
  inv: Invoice; targets: Targets; onSent: () => void; onMethod: () => void;
  onAction: (kind: 'change' | 'cancel') => void; changing: boolean;
  confirmCancel: boolean; setConfirmCancel: (value: boolean) => void;
}) {
  const translate = useT();
  const t = useT();
  const [payer, setPayer] = useState('');
  const [ref, setRef] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (x: string) => { void navigator.clipboard?.writeText(x).then(() => { setCopied(x); setTimeout(() => setCopied(null), 2000); }); };
  const vf = inv.provider === 'vodafone_cash';
  const send = async () => {
    setBusy(true); setErr(null);
    try { await call('plan_payment_sent', { p_invoice: inv.id, p_payer: payer, p_ref: ref }); onSent(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="wallet" size={22} />حوّل {n(inv.egp)}{' '}{translate('جنيه بـ')}{METHOD[inv.provider]}</h2>
      <span className="small muted">{t(inv.plan_name)} · {inv.cycle === 'month' ? 'شهر' : 'سنة'}</span>
      <ol className="grid gap-2 pay-steps">
        {vf ? (
          <li>حوّل <b className="num">{n(inv.egp)}</b> جنيه على رقم فودافون كاش:
            <div className="copy-row"><b className="num" dir="ltr">{targets.vodafone}</b><button className="btn sm ghost" onClick={() => copy(targets.vodafone!)}>{copied === targets.vodafone ? translate('اتنسخ') : translate('انسخ')}</button></div>
            {targets.name && <span className="small muted">{translate('باسم:')}{' '}{targets.name}</span>}
            <a className="btn ghost" href={`tel:*9*7*${targets.vodafone}*${inv.egp}%23`}><Icon name="phone" size={18} />{translate('حوّل بالكود من موبايل فودافون')}</a>
          </li>
        ) : (
          <li>حوّل <b className="num">{n(inv.egp)}</b> جنيه بإنستاباي على:
            {targets.instapay && <div className="copy-row"><b dir="ltr">{targets.instapay}</b><button className="btn sm ghost" onClick={() => copy(targets.instapay!)}>{copied === targets.instapay ? translate('اتنسخ') : translate('انسخ')}</button></div>}
            {targets.name && <span className="small muted">{translate('باسم:')}{' '}{targets.name}</span>}
            {targets.instapay_link && <a className="btn ghost" href={targets.instapay_link} target="_blank" rel="noreferrer"><Icon name="external" size={18} />{translate('افتح إنستاباي وادفع')}</a>}
          </li>
        )}
        <li>بعد ما تحوّل، اكتب هنا {vf ? 'الرقم اللي حوّلت منه' : 'اسمك أو رقمك في إنستاباي'} ورقم العملية:</li>
      </ol>
      <label className="field"><span className="small muted">{vf ? 'رقم فودافون كاش اللي حوّلت منه' : 'الاسم أو الرقم اللي حوّلت منه'}</span>
        <input className="input" dir="ltr" inputMode={vf ? "tel" : "text"} value={payer} maxLength={60} onChange={(e) => setPayer(latinDigits(e.target.value))} placeholder={vf ? '01xxxxxxxxx' : ''} /></label>
      <label className="field"><span className="small muted">{translate('رقم العملية (من رسالة التحويل)')}</span>
        <input className="input" dir="ltr" inputMode="numeric" value={ref} maxLength={80} onChange={(e) => setRef(latinDigits(e.target.value))} /></label>
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn lg" disabled={busy || changing || confirmCancel} onClick={send}><Icon name="check" size={22} />{busy ? translate('بنبعت...') : translate('حوّلت، ابعت للمراجعة')}</button>
      <div className="row flex-wrap">
        <button className="link-btn small" disabled={busy || changing || confirmCancel} onClick={onMethod}>{t('ادفع بـ{method} بدل كده', { method: t(METHOD[vf ? 'instapay' : 'vodafone_cash']) })}</button>
        <button className="link-btn small" disabled={busy || changing || confirmCancel} onClick={() => onAction('change')}>{t('غيّر الباقة')}</button>
        {confirmCancel ? <>
          <span>{t('متأكد إنك عايز تلغي الطلب؟')}</span>
          <button className="btn sm" disabled={changing} onClick={() => onAction('cancel')}>{t('أكّد الإلغاء')}</button>
          <button className="btn sm ghost" disabled={changing} onClick={() => setConfirmCancel(false)}>{t('رجوع')}</button>
        </> : <button className="link-btn small" disabled={busy || changing} onClick={() => setConfirmCancel(true)}>{t('إلغي الطلب')}</button>}
      </div>
    </section>
  );
}
