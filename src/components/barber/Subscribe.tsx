'use client';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { TIER_LABEL } from '@/lib/catalog';
import { latinDigits, onlyPhone } from '@/lib/format';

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
    try { await call('plan_order', { p_shop: shopId, p_plan: pick, p_cycle: cycle, p_method: method }); await load(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  const pending = st.pending;
  const t = st.targets ?? {};
  const chosen = plans.find((p) => p.key === pick);
  const q = chosen?.[cycle];

  return (
    <div className="grid gap-3">
      <StateLine st={st} plans={plans} />
      {pending?.submitted_at ? (
        <div className="note ok"><Icon name="clock" size={20} />
          <span><b>بنراجع دفعتك</b><br />{pending.plan_name} · {n(pending.egp)} جنيه بـ{METHOD[pending.provider]}. أول ما نتأكد إن الفلوس وصلت، الباقة هتشتغل ويوصلك إشعار.</span></div>
      ) : pending ? (
        <PayNow inv={pending} targets={t} onSent={() => { void load(); onChange?.(); }} onCancel={async () => { await call('plan_order', { p_shop: shopId, p_plan: pending.plan, p_cycle: pending.cycle, p_method: pending.provider === 'instapay' ? 'vodafone_cash' : 'instapay' }).catch(() => {}); void load(); }} />
      ) : (
        <>
          <p className="note"><Icon name="gift" size={18} /><span><b>عرض الافتتاح:</b> أول شهر ببلاش، وأول شهر تدفعه بنص السعر، وبعد كده السعر العادي. السنوي بتمن ١٠ شهور.</span></p>
          <div className="range-seg" role="tablist" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <button role="tab" aria-selected={cycle === 'month'} className={cycle === 'month' ? 'on' : ''} onClick={() => setCycle('month')}>شهري</button>
            <button role="tab" aria-selected={cycle === 'year'} className={cycle === 'year' ? 'on' : ''} onClick={() => setCycle('year')}>سنوي (شهرين ببلاش)</button>
          </div>
          <div className="plan-cards">
            {plans.map((p) => {
              const qq = p[cycle];
              return (
                <button key={p.key} type="button" className={`plan-card${pick === p.key ? ' on' : ''}`} onClick={() => setPick(p.key)} aria-pressed={pick === p.key}>
                  {qq.first_month && qq.discount_pct > 0 && qq.egp_full != null && <span className="plan-off">أول شهر مدفوع بنص السعر</span>}
                  <span className="small muted">{TIER_LABEL[p.tier]}</span>
                  <b className="plan-name">{p.name}</b>
                  <span className="plan-price">
                    {qq.egp != null ? <><b className="num">{n(qq.egp)}</b> جنيه</> : 'السعر غير متاح حاليًا'}
                    <span className="small muted"> / {cycle === 'month' ? 'شهر' : 'سنة'}</span>
                  </span>
                  {qq.discount_pct > 0 && qq.egp_full != null && <s className="small muted num">{n(qq.egp_full)} جنيه</s>}
                  <span className="small">{p.monthly_tickets ? `لحد ${n(p.monthly_tickets)} عميل من احلقلي في الشهر` : 'عملاء من غير حد'}</span>
                  <span className="small muted">{p.mode === 'simple' ? 'الطلبات على موبايلك وتكلّم الزبون' : 'سيستم كامل: كراسي ودور وقبول تلقائي'}</span>
                  {pick === p.key && <span className="tick"><Icon name="check" size={14} /></span>}
                </button>
              );
            })}
          </div>
          {chosen && q && (
            <section className="card grid gap-3">
              <h2 className="desk-h"><Icon name="wallet" size={22} />{q.egp != null ? `ادفع ${n(q.egp)} جنيه بـ` : 'طرق الدفع'}</h2>
              <div className="pay-methods">
                <button className="pay-method" disabled={busy || q.egp == null || !t.vodafone} onClick={() => order('vodafone_cash')}><Icon name="phone" size={22} /><b>فودافون كاش</b>{!t.vodafone && <span className="small muted">قريبًا</span>}</button>
                <button className="pay-method" disabled={busy || q.egp == null || !(t.instapay || t.instapay_link)} onClick={() => order('instapay')}><Icon name="wallet" size={22} /><b>إنستاباي</b>{!(t.instapay || t.instapay_link) && <span className="small muted">قريبًا</span>}</button>
              </div>
              {q.egp == null && <p className="note warn"><span>سعر الاشتراك بالجنيه لسه ما اتحددش. كلّم الدعم.</span></p>}
            </section>
          )}
        </>
      )}
      {err && <p className="err" role="alert">{err}</p>}
      {st.last?.length ? (
        <section className="grid gap-2">
          <h2 className="desk-h"><Icon name="receipt" size={20} />مدفوعاتك</h2>
          {st.last.map((i) => (
            <div key={i.id} className="qitem"><span className={`pill ${i.status === 'paid' ? 'ok' : 'busy'}`}>{i.status === 'paid' ? 'اتأكد' : 'اترفض'}</span>
              <div className="qmain"><b>{i.plan_name} · {i.cycle === 'month' ? 'شهر' : 'سنة'}</b>{n(i.egp)} جنيه · {METHOD[i.provider as keyof typeof METHOD] ?? i.provider} · {day(i.created_at)}{i.reject_reason ? ` · ${i.reject_reason}` : ''}</div></div>
          ))}
        </section>
      ) : null}
    </div>
  );
}

function StateLine({ st, plans }: { st: Status; plans: Plan[] }) {
  const name = plans.find((p) => p.key === st.sub?.plan)?.name ?? '';
  if (st.state === 'trial' && st.sub?.trial_ends_at) return <p className="note"><Icon name="gift" size={18} /><span>إنت في الشهر المجاني ({name}) لحد {day(st.sub.trial_ends_at)}. اشترك قبل ما يخلص عشان المحل يفضل ظاهر للزباين، وأول شهر تدفعه بنص السعر.</span></p>;
  if (st.state === 'active' && st.sub?.period_end) return <p className="note ok"><Icon name="check" size={18} /><span>باقتك «{name}» شغالة لحد {day(st.sub.period_end)}. تقدر تجدد من دلوقتي وهتتحسب بعد ما الحالية تخلص.</span></p>;
  if (st.state === 'ended' || st.state === 'none') return <p className="note warn"><Icon name="alert" size={18} /><span>مفيش اشتراك شغال، فالمحل مش ظاهر للزباين. اختار باقة وادفع عشان ترجع.</span></p>;
  return null;
}

/** Payment instructions for an order: the amount, where to send it, then the sender details. */
function PayNow({ inv, targets, onSent, onCancel }: { inv: Invoice; targets: Targets; onSent: () => void; onCancel: () => void }) {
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
      <h2 className="desk-h"><Icon name="wallet" size={22} />حوّل {n(inv.egp)} جنيه بـ{METHOD[inv.provider]}</h2>
      <span className="small muted">{inv.plan_name} · {inv.cycle === 'month' ? 'شهر' : 'سنة'}</span>
      <ol className="grid gap-2 pay-steps">
        {vf ? (
          <li>حوّل <b className="num">{n(inv.egp)}</b> جنيه على رقم فودافون كاش:
            <div className="copy-row"><b className="num" dir="ltr">{targets.vodafone}</b><button className="btn sm ghost" onClick={() => copy(targets.vodafone!)}>{copied === targets.vodafone ? 'اتنسخ' : 'انسخ'}</button></div>
            {targets.name && <span className="small muted">باسم: {targets.name}</span>}
            <a className="btn ghost" href={`tel:*9*7*${targets.vodafone}*${inv.egp}%23`}><Icon name="phone" size={18} />حوّل بالكود من موبايل فودافون</a>
          </li>
        ) : (
          <li>حوّل <b className="num">{n(inv.egp)}</b> جنيه بإنستاباي على:
            {targets.instapay && <div className="copy-row"><b dir="ltr">{targets.instapay}</b><button className="btn sm ghost" onClick={() => copy(targets.instapay!)}>{copied === targets.instapay ? 'اتنسخ' : 'انسخ'}</button></div>}
            {targets.name && <span className="small muted">باسم: {targets.name}</span>}
            {targets.instapay_link && <a className="btn ghost" href={targets.instapay_link} target="_blank" rel="noreferrer"><Icon name="external" size={18} />افتح إنستاباي وادفع</a>}
          </li>
        )}
        <li>بعد ما تحوّل، اكتب هنا {vf ? 'الرقم اللي حوّلت منه' : 'اسمك أو رقمك في إنستاباي'} ورقم العملية:</li>
      </ol>
      <label className="field"><span className="small muted">{vf ? 'رقم فودافون كاش اللي حوّلت منه' : 'الاسم أو الرقم اللي حوّلت منه'}</span>
        <input className="input num" dir="ltr" inputMode={vf ? 'tel' : 'text'} value={payer} maxLength={60}
          onChange={(e) => setPayer(vf ? onlyPhone(e.target.value, 16) : latinDigits(e.target.value))} placeholder={vf ? '01xxxxxxxxx' : ''} /></label>
      <label className="field"><span className="small muted">رقم العملية (من رسالة التحويل)</span>
        <input className="input num" dir="ltr" inputMode="numeric" value={ref} maxLength={80} onChange={(e) => setRef(latinDigits(e.target.value))} /></label>
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn lg" disabled={busy} onClick={send}><Icon name="check" size={22} />{busy ? 'بنبعت...' : 'حوّلت، ابعت للمراجعة'}</button>
      <button className="link-btn small" onClick={onCancel}>عايز أدفع بـ{vf ? 'إنستاباي' : 'فودافون كاش'} بدل كده</button>
    </section>
  );
}
