'use client';
import type React from 'react';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/lib/prefs-context';
import { askConfirm } from '@/components/Dialogs';
import { useCallback, useEffect, useState } from 'react';
import { ErrorNote, Loading } from '@/components/ui';
import Icon from '@/components/Icon';
import { call, paymobCheckout } from '@/lib/sb';
import { timeLeft } from '@/lib/time-left';
import { RECEIPT_MAX, isReceiptMime, transferPhone } from '@/lib/transfer-receipt';
import { shrink } from '@/lib/shrink-photo';
import ShopRecordArchive from './ShopRecordArchive';
import PlanPayments from './PlanPayments';
import Branches, { BranchNote, BranchesOverview, type BranchInfo } from './Branches';
import { PLAN_QUESTIONS, planLabel } from '@/lib/plans';
import { latinDigits, onlyPhone } from '@/lib/format';
import { FEATURE_ROWS, hasFeature } from '@/lib/desk-access';

type Quote = { discount_pct: number; egp: number | null; egp_full: number | null; intro_egp?: number | null; intro_pct?: number;
  /** the shop's own discount made this price; base_egp is the price without it (a coupon works on that one) */ shop_pct?: number; base_egp?: number };
type PlanChangeQuote = Quote & { kind?: 'upgrade' | 'downgrade'; effective_at?: string; requires_cycle?: 'month' | 'year' };
type Plan = { key: string; name: string; name_en?: string | null; tier: 1 | 2 | 3; mode: string; monthly_tickets: number | null; public_offer?: boolean;
  features?: string[]; color?: string | null; icon?: string | null; month: Quote; year: Quote };
type PayAccount = { number: string; name?: string; link?: string; vodafone?: boolean; instapay?: boolean };
type Targets = { vodafone?: string; instapay?: string; instapay_link?: string; name?: string; accounts?: PayAccount[]; instructions?: string; temp_days?: number };
type Invoice = { id: string; plan: string; plan_name: string; cycle: 'month' | 'year'; egp: number; provider: 'vodafone_cash' | 'instapay' | 'coupon' | 'paymob';
  kind?: 'plan' | 'branches'; plan_change?: 'upgrade' | 'downgrade' | null; submitted_at: string | null; status: string; created_at: string; reject_reason?: string | null; period_end?: string | null; coupon?: string | null;
  /** «ابعت صورة أوضح» from the team */ resubmit_reason?: string | null };
type Status = { state: string; sub: { plan: string; cycle: string; status: string; trial_ends_at: string | null; period_end: string | null; temp_until?: string | null } | null;
  pending: Invoice | null; last: Invoice[] | null; targets: Targets;
  scheduled?: { plan: string; cycle: 'month' | 'year'; effective_at: string } | null };

const day = (iso: string) => new Date(iso).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Cairo' });
const n = (x: number) => x.toLocaleString(uiLocale());
const METHOD = { vodafone_cash: 'فودافون كاش أو محفظة', instapay: 'إنستاباي', coupon: 'كوبون', paymob: 'كارت أو محفظة' } as const;
type Coupon = { code: string; kind: 'pct' | 'amount' | 'period'; pct: number | null; amount: number | null; months: number | null };
const couponText = (c: Coupon) =>
  c.kind === 'pct' ? `خصم ${n(c.pct ?? 0)}٪` : c.kind === 'amount' ? `خصم ${n(c.amount ?? 0)} جنيه` : `${n(c.months ?? 0)} شهر ببلاش`;

/**
 * الاشتراك: the owner picks a plan (50% off at launch), month or year, and pays احلقلي by
 * Vodafone Cash or InstaPay. After sending the transfer details, the admin confirms and the plan starts.
 */
export default function Subscribe({ shopId, onChange }: { shopId: string; onChange?: () => void }) {
  const tr = useT();
  const [plans, setPlans] = useState<Plan[] | null>(null);
  const [st, setSt] = useState<Status | null>(null);
  const [cycle, setCycle] = useState<'month' | 'year'>('month');
  const [pick, setPick] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<'vodafone_cash' | 'instapay' | null>(null);   // the summary step before ordering
  const [changing, setChanging] = useState(false);   // «غيّر الباقة» while an order is open
  const [code, setCode] = useState('');   // «كوبون كود» typed by the barber
  const [coupon, setCoupon] = useState<Coupon | null>(null);   // checked by the database for the chosen plan and cycle
  const [refPct, setRefPct] = useState(0);   // old QR referral credits still unused: % off the next monthly payment (the database applies it)
  useEffect(() => { void call<{ next_pct: number }>('shop_referrals', { p_shop: shopId }).then((r) => setRefPct(r.next_pct))
    .catch(() => setErr(tr('ماقدرناش نحمّل خصم الدعوات. السعر قبل الخصم؛ حدّث الصفحة.'))); }, [shopId, tr]);

  const [branches, setBranches] = useState<BranchInfo | null>(null);
  const load = useCallback(async () => {
    try {
      const [p, s, b] = await Promise.all([call<Plan[]>('plans_public', { p_shop: shopId }), call<Status>('plan_status', { p_shop: shopId }),
        call<BranchInfo>('shop_branches', { p_shop: shopId }).catch(() => { setErr(tr('ماقدرناش نحمّل الفروع. حدّث الصفحة.')); return null; })]);
      setPlans(p); setSt(s); setBranches(b);
      setPick((x) => x ?? s.sub?.plan ?? p[0]?.key ?? null);
    } catch (e) { setErr((e as Error).message); }
  }, [shopId, tr]);
  useEffect(() => { void load(); }, [load]);
  // integrations: is online payment (Paymob) switched on on the server?
  const [online, setOnline] = useState(false);
  useEffect(() => { void fetch('/api/paymob/checkout').then((r) => r.json()).then((j: { available?: boolean }) => setOnline(!!j.available)).catch(() => setOnline(false)); }, []);
  // a code is for chosen plans and cycles: check it again when the choice changes
  const couponCode = coupon?.code;
  useEffect(() => {
    if (!couponCode || !pick) return;
    call<Coupon>('coupon_check', { p_shop: shopId, p_code: couponCode, p_plan: pick, p_cycle: cycle })
      .then(setCoupon).catch((e) => { setCoupon(null); setErr((e as Error).message); });
  }, [couponCode, pick, cycle, shopId]);

  const currentPlan = st?.sub?.plan;
  const periodEnd = st?.sub?.period_end;
  const needsChangeQuote = st?.state === 'active' && !!pick && pick !== currentPlan && !st.scheduled;
  const quoteKey = needsChangeQuote ? [shopId, currentPlan, periodEnd, pick, cycle].join('|') : '';
  const [changeQuote, setChangeQuote] = useState<{ key: string; quote?: PlanChangeQuote; error?: string } | null>(null);
  useEffect(() => {
    if (!quoteKey || !pick) return;
    let current = true;
    void call<PlanChangeQuote>('plan_change_quote', { p_shop: shopId, p_plan: pick, p_cycle: cycle })
      .then((quote) => { if (current) setChangeQuote({ key: quoteKey, quote }); })
      .catch((error: Error) => { if (current) setChangeQuote({ key: quoteKey, error: error.message }); });
    return () => { current = false; };
  }, [quoteKey, pick, cycle, shopId]);

  if (!plans || !st) return err ? <ErrorNote error={err} /> : <Loading label={tr('بنحمّل الباقات...')} />;
  // a branch runs on its main shop's subscription (R20.1): nothing to order here
  if (branches?.is_branch) return <div className="grid gap-3"><BranchNote info={branches} /></div>;

  const order = async (method: 'vodafone_cash' | 'instapay' | 'coupon') => {
    if (!pick) return;
    setBusy(true); setErr(null);
    try {
      await call('plan_order', { p_shop: shopId, p_plan: pick, p_cycle: cycle, p_method: method, p_coupon: coupon?.code ?? null });
      setConfirm(null); setChanging(false); await load(); onChange?.();
    }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  // online through Paymob (cards, wallets, Apple Pay): the server makes the order, then Paymob's own page
  const payOnline = async (again?: Invoice) => {
    const plan = again?.plan ?? pick;
    if (!plan) return;
    setBusy(true); setErr(null);
    try {
      const r = await paymobCheckout({ shop: shopId, plan, cycle: again?.cycle ?? cycle, coupon: again ? again.coupon ?? null : coupon?.code ?? null });
      if (r.url) { location.assign(r.url); return; }
      setChanging(false); await load(); onChange?.();
    } catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  const cancelOrder = async () => {
    if (!(await askConfirm(tr('تلغي طلب الباقة؟ لو حوّلت فلوس متلغيش، كلّم الدعم الأول.'), { danger: true, ok: tr('إلغي الطلب') }))) return;
    setBusy(true); setErr(null);
    try { await call('plan_order_cancel', { p_shop: shopId }); setChanging(false); await load(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  // «ادفع بـ… بدل كده»: the same order with the other method (plan_order replaces an unpaid order)
  const switchMethod = async (inv: Invoice) => {
    setErr(null);
    const other = inv.provider === 'instapay' || inv.provider === 'paymob' ? 'vodafone_cash' : 'instapay';
    try {
      if (inv.kind === 'branches') await call('branch_fees_order', { p_main: shopId, p_method: other });
      else await call('plan_order', { p_shop: shopId, p_plan: inv.plan, p_cycle: inv.cycle, p_method: other, p_coupon: inv.coupon ?? null });
      await load();
    }
    catch (e) { setErr((e as Error).message); }
  };

  // in the free trial, switching plans is free (shop_choose_tier): the one place to change the plan (R8.7)
  const tryPlan = async (key: string) => {
    setBusy(true); setErr(null);
    try { await call('shop_choose_tier', { p_shop: shopId, p_plan: key }); await load(); onChange?.(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  const applyCoupon = async () => {
    setErr(null);
    if (!code.trim()) { setCoupon(null); return; }
    try { setCoupon(await call<Coupon>('coupon_check', { p_shop: shopId, p_code: code, p_plan: pick, p_cycle: cycle })); }
    catch (e) { setCoupon(null); setErr((e as Error).message); }
  };

  const pending = st.pending;
  const t = st.targets ?? {};
  const chosen = plans.find((p) => p.key === pick);
  const activeQuote = changeQuote?.key === quoteKey ? changeQuote : null;
  const q: PlanChangeQuote | undefined = needsChangeQuote ? activeQuote?.quote : chosen?.[cycle];
  const scheduled = st.scheduled;
  const scheduledName = scheduled && (plans.find((p) => p.key === scheduled.plan)?.name ?? scheduled.plan);
  // the price after the coupon (the database makes the same sum when ordering)
  const offPct = Math.min(100, (coupon?.pct ?? 0) + (cycle === 'month' ? refPct : 0));
  const base = q?.base_egp ?? q?.egp;
  const coded = base == null ? null : coupon?.kind === 'period' ? 0
    : Math.max(0, Math.round((base * (100 - offPct)) / 100) - (coupon?.amount ?? 0));
  // the shop's own discount never adds to a code: the lower price counts
  const dealWins = !!q?.shop_pct && q.egp != null && coded != null && q.egp < coded;
  const price = dealWins ? q.egp : coded;

  return (
    <div className="grid gap-3">
      <StateLine st={st} plans={plans} />
      {scheduled ? (
        <div className="note ok"><Icon name="clock" size={20} />
          <span>{tr('التخفيض مدفوع مقدّمًا. باقة {plan} هتبدأ يوم {date}.', {
            plan: tr(scheduledName ?? scheduled.plan), date: day(scheduled.effective_at),
          })}</span>
        </div>
      ) : pending?.submitted_at ? (
        <><PaySteps step={3} /><div className="note ok"><Icon name="clock" size={20} />
          <span><b>{tr('بنراجع دفعتك')}</b><br />{pending.kind === 'branches' ? tr('رسوم الفروع') : pending.plan_name} · {n(pending.egp)} {tr('جنيه بـ')}{tr(METHOD[pending.provider])}{pending.plan_change === 'downgrade'
            ? tr('. بعد تأكيد الدفع، الباقة الجديدة هتبدأ عند نهاية الباقة الحالية.')
            : tr('. أول ما نتأكد إن الفلوس وصلت، الباقة هتشتغل ويوصلك إشعار.')}
            <br /><span className="small muted">{tr('اتبعت يوم')} {day(pending.submitted_at)}</span>
            {st.sub?.temp_until && (() => { const l = timeLeft(st.sub.temp_until); return (
              <><br /><b>{tr('المحل مفتوح مؤقتًا لحد المراجعة: باقي {d} يوم و{h} ساعة', { d: n(l.d), h: n(l.h) })}</b></>); })()}</span></div></>
      ) : pending && !changing && pending.provider === 'paymob' ? (
        <>
          <PaySteps step={2} />
          <div className="note warn"><Icon name="clock" size={20} />
            <span><b>{tr('مستنيين تأكيد الدفع أونلاين')}</b><br />{pending.plan_name} · {n(pending.egp)} {tr('جنيه')}.
              {' '}{tr('لو دفعت، الباقة هتشتغل لوحدها خلال دقايق. لو ما كملتش الدفع، ادفع تاني أو اختار طريقة تانية.')}</span></div>
          <div className="row flex-wrap">
            <button className="btn sm" disabled={busy || !online} onClick={() => void payOnline(pending)}><Icon name="card" size={16} />{tr('ادفع تاني')}</button>
            <button className="btn sm ghost" disabled={busy} onClick={() => { setPick(pending.plan); setCycle(pending.cycle); setChanging(true); }}><Icon name="edit" size={16} />{tr('اختار طريقة تانية')}</button>
            <button className="btn sm danger" disabled={busy} onClick={cancelOrder}><Icon name="x" size={16} />{tr('إلغي الطلب')}</button>
          </div>
        </>
      ) : pending && !changing ? (
        <>
          <PaySteps step={2} />
          <PayNow key={pending.id} inv={pending} targets={t} onSent={() => { void load(); onChange?.(); }} onSwitch={() => switchMethod(pending)} />
          <div className="row flex-wrap">
            {pending.kind !== 'branches' && <button className="btn sm ghost" disabled={busy} onClick={() => { setPick(pending.plan); setCycle(pending.cycle); setChanging(true); }}><Icon name="edit" size={16} />{tr('غيّر الباقة')}</button>}
            <button className="btn sm danger" disabled={busy} onClick={cancelOrder}><Icon name="x" size={16} />{tr('إلغي الطلب')}</button>
          </div>
        </>
      ) : (
        <>
          <PaySteps step={1} />
          <OfferLine st={st} plan={chosen} />
          <div className="range-seg" role="tablist" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <button role="tab" aria-selected={cycle === 'month'} className={cycle === 'month' ? 'on' : ''} onClick={() => { setCycle('month'); setConfirm(null); }}>
              {tr('شهري')}{chosen?.month.egp != null ? <span className="small muted"> · {n(chosen.month.egp_full ?? chosen.month.egp)} {tr('ج')}</span> : null}</button>
            <button role="tab" aria-selected={cycle === 'year'} className={cycle === 'year' ? 'on' : ''} onClick={() => { setCycle('year'); setConfirm(null); }}>
              {tr('سنوي')}{chosen && yearSaving(chosen) > 0 ? <span className="small"> {tr('· وفّر')} {n(yearSaving(chosen))} {tr('ج')}</span> : null}</button>
          </div>
          {/* decision 59: start from what the shop needs; the cards below carry the details and the server's price */}
          <div className="plan-q" role="radiogroup" aria-label={tr('إيه اللي محتاجه أكتر؟')}>
            {PLAN_QUESTIONS.filter((x) => plans.some((p) => p.key === x.k)).map((x) => (
              <button type="button" key={x.k} role="radio" aria-checked={pick === x.k} className={`plan-q-opt${pick === x.k ? ' on' : ''}`} onClick={() => { setPick(x.k); setConfirm(null); }}>
                <b>{tr(x.q)}</b><span className="muted small">{tr(x.s)}</span>
              </button>
            ))}
          </div>
          <div className="plan-cards">
            {plans.map((p) => {
              const qq = p[cycle];
              return (
                <button key={p.key} type="button" className={`plan-card${pick === p.key ? ' on' : ''}`} onClick={() => { setPick(p.key); setConfirm(null); }} aria-pressed={pick === p.key}
                  style={p.color ? ({ '--plan': p.color } as React.CSSProperties) : undefined}>
                  {p.icon && <span className="plan-ico" aria-hidden><Icon name={p.icon} size={22} /></span>}
                  {cycle === 'month' && qq.intro_egp != null && <span className="plan-off">{tr('أول شهر مدفوع بـ')}{n(qq.intro_egp)} {tr('ج')}</span>}
                  <span className="small muted">{planLabel(p)}</span>
                  <b className="plan-name">{tr(p.name)}</b>
                  <span className="plan-price">
                    {qq.egp != null ? <><b className="num">{n(qq.egp)}</b> {tr('جنيه')}</> : tr('السعر غير متاح حاليًا')}
                    <span className="small muted"> / {cycle === 'month' ? tr('شهر') : tr('سنة')}</span>
                  </span>
                  {qq.discount_pct > 0 && qq.egp_full != null && <s className="small muted num">{n(qq.egp_full)} {tr('جنيه')}</s>}
                  <span className="small">{p.monthly_tickets ? tr('لحد {v0} عميل من احلقلي في الشهر', { v0: n(p.monthly_tickets) }) : tr('عملاء من غير حد')}</span>
                  <span className="small muted">{p.mode === 'simple' ? tr('الطلبات على موبايلك وتكلّم الزبون') : tr('سيستم كامل: كراسي ودور وقبول تلقائي')}</span>
                  {pick === p.key && <span className="tick"><Icon name="check" size={14} /></span>}
                </button>
              );
            })}
          </div>
          <FeatureTable plans={plans} />
          {st.sub?.status === 'trial' && chosen && chosen.key !== st.sub.plan && chosen.public_offer !== false && !confirm && (
            <section className="card grid gap-2">
              <span className="small">{tr('جرّب «')}{tr(chosen.name)}{tr('» ببلاش لحد آخر فترة التجربة، وادفع بعدين.')}</span>
              <button className="btn ghost" disabled={busy} onClick={() => void tryPlan(chosen.key)}><Icon name="check" size={18} />{tr('جرّب «')}{tr(chosen.name)}{tr('» ببلاش')}</button>
            </section>
          )}
          {needsChangeQuote && !activeQuote && <Loading label={tr('بنحسب تكلفة تغيير الباقة...')} />}
          {activeQuote?.error && <ErrorNote error={activeQuote.error} />}
          {q?.kind === 'upgrade' && (
            <p className="note"><Icon name="info" size={18} /><span>{tr('الترقية بتشتغل بعد تأكيد الدفع. فرق السعر للمدة الباقية من اشتراكك.')}</span></p>
          )}
          {q?.kind === 'downgrade' && q.effective_at && (
            <p className="note"><Icon name="clock" size={18} /><span>{tr('ادفع مقدّمًا. الباقة الجديدة هتبدأ يوم {date}.', { date: day(q.effective_at) })}</span></p>
          )}
          {q?.requires_cycle ? (
            <button className="btn ghost" onClick={() => { setCycle(q.requires_cycle!); setConfirm(null); }}>
              {tr('استخدم نفس مدة الاشتراك الحالي للترقية')}
            </button>
          ) : chosen && q && confirm ? (
            <section className="card grid gap-3">
              <h2 className="desk-h"><Icon name="check" size={22} />{tr('راجع طلبك')}</h2>
              <OrderSummary plan={tr(chosen.name)} cycle={cycle} method={confirm} total={price ?? 0}
                full={dealWins ? q.egp_full : base != null && price != null && base > price ? base : null}
                coupon={coupon && !dealWins ? `${coupon.code}: ${couponText(coupon)}` : null} />
              <OfferLine st={st} plan={chosen} cycle={cycle} small />
              <div className="row">
                <button className="btn" disabled={busy || price == null} onClick={() => order(confirm)}><Icon name="check" size={18} />{busy ? tr('لحظة...') : tr('أكّد')}</button>
                <button className="btn ghost" disabled={busy} onClick={() => setConfirm(null)}>{tr('رجوع')}</button>
              </div>
            </section>
          ) : chosen && q && (
            <section className="card grid gap-3">
              <h2 className="desk-h"><Icon name="wallet" size={22} />{price != null ? (price === 0 ? tr('ببلاش بالكوبون') : tr('ادفع {v0} جنيه بـ', { v0: n(price) })) : tr('طرق الدفع')}</h2>
              <div className="row">
                <input className="input" dir="ltr" style={{ textTransform: 'uppercase' }} placeholder={tr('كوبون كود')} maxLength={20} aria-label={tr('كوبون كود')}
                  value={code} onChange={(e) => { setCode(e.target.value); if (coupon) setCoupon(null); }} onKeyDown={(e) => { if (e.key === 'Enter') void applyCoupon(); }} />
                <button className="btn sm ghost" style={{ width: 'auto' }} disabled={busy || !code.trim()} onClick={() => void applyCoupon()}>{tr('طبّق')}</button>
              </div>
              {dealWins && <p className="note ok"><Icon name="gift" size={18} /><span>{tr('خصم خاص لمحلك {pct}٪.', { pct: n(q.shop_pct!) })}{coupon ? ` ${tr('أكبر من الكوبون، فالكوبون متحسبش وفاضل معاك.')}` : ''}</span></p>}
              {!dealWins && cycle === 'month' && refPct > 0 && coupon?.kind !== 'period' && <p className="note ok"><Icon name="gift" size={18} /><span>{tr('خصم')} {n(refPct)}{tr('٪ من رصيد الزباين القديم بتاع الـ QR.')}</span></p>}
              {coupon && !dealWins && <p className="note ok" role="status"><Icon name="gift" size={18} /><span>{couponText(coupon)} {tr('بالكوبون')} <b dir="ltr">{coupon.code}</b>{base != null ? tr(' · بدل {v0} جنيه', { v0: n(base) }) : ''}</span></p>}
              {price === 0 ? (
                <button className="btn lg" disabled={busy} onClick={() => order('coupon')}><Icon name="check" size={20} />{busy ? tr('لحظة...') : tr('فعّل الباقة ببلاش')}</button>
              ) : (
              <div className="pay-methods">
                {online && <button className="pay-method" disabled={busy || q.egp == null} onClick={() => void payOnline()}><Icon name="card" size={22} /><b>{tr('كارت أو محفظة')}</b><span className="small muted">{tr('Apple Pay والكروت والمحافظ · بيتفعل على طول')}</span></button>}
                <button className="pay-method" disabled={busy || q.egp == null || !t.vodafone} onClick={() => setConfirm('vodafone_cash')}><Icon name="phone" size={22} /><b>{tr('فودافون كاش أو محفظة')}</b>{!t.vodafone && <span className="small muted">{tr('قريبًا')}</span>}</button>
                <button className="pay-method" disabled={busy || q.egp == null || !(t.instapay || t.instapay_link)} onClick={() => setConfirm('instapay')}><Icon name="wallet" size={22} /><b>{tr('إنستاباي')}</b>{!(t.instapay || t.instapay_link) && <span className="small muted">{tr('قريبًا')}</span>}</button>
              </div>
              )}
              {q.egp == null && <p className="note warn"><span>{tr('سعر الاشتراك بالجنيه لسه ما اتحددش. كلّم الدعم.')}</span></p>}
            </section>
          )}
          {changing && <button className="link-btn small" onClick={() => setChanging(false)}>{tr('رجوع لطلبي المفتوح')}</button>}
        </>
      )}
      {err && <p className="err" role="alert">{err}</p>}
      {branches && !pending && <Branches shopId={shopId} info={branches} onChange={() => { void load(); onChange?.(); }} />}
      {branches && branches.branches.length > 0 && <BranchesOverview shopId={shopId} />}
      <PlanPayments key={st.pending?.id ?? st.sub?.period_end ?? ''} shopId={shopId} />
      {['trial', 'active', 'grace'].includes(st.state) && <ShopRecordArchive shopId={shopId} />}
    </div>
  );
}

function StateLine({ st, plans }: { st: Status; plans: Plan[] }) {
  const t = useT();
  const name = plans.find((p) => p.key === st.sub?.plan)?.name ?? '';
  if (st.state === 'trial' && st.sub?.trial_ends_at) return <p className="note"><Icon name="gift" size={18} /><span>{t('إنت في الشهر المجاني (')}{name}{t(') لحد')} {day(st.sub.trial_ends_at)}{t('. اشترك قبل ما يخلص عشان المحل يفضل ظاهر للزباين.')}</span></p>;
  if (st.state === 'active' && st.sub?.period_end) return <p className="note ok"><Icon name="check" size={18} /><span>{t('باقتك «')}{name}{t('» شغالة لحد')} {day(st.sub.period_end)}{t('. تقدر تجدد من دلوقتي وهتتحسب بعد ما الحالية تخلص.')}</span></p>;
  if (st.state === 'ended' || st.state === 'none') return <p className="note warn"><Icon name="alert" size={18} /><span>{t('مفيش اشتراك شغال، فالمحل مش ظاهر للزباين. اختار باقة وادفع عشان ترجع.')}</span></p>;
  return null;
}

/** Payment instructions for an order: the amount, where to send it, then the sender details. */
function PayNow({ inv, targets, onSent, onSwitch }: { inv: Invoice; targets: Targets; onSent: () => void; onSwitch: () => Promise<void> }) {
  const t = useT();
  const [payer, setPayer] = useState('');
  const [ref, setRef] = useState('');
  const [receipt, setReceipt] = useState<File | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const copy = (x: string) => { void navigator.clipboard?.writeText(x).then(() => { setCopied(x); setTimeout(() => setCopied(null), 2000); }); };
  const vf = inv.provider === 'vodafone_cash';
  // احلقلي's receiving accounts for this method; the barber picks the one they send to
  const accounts = (targets.accounts ?? []).filter((a) => a.vodafone || a.instapay);   // both ways shown: InstaPay, then any wallet
  const [to, setTo] = useState<string>(accounts[0]?.number ?? '');
  const send = async () => {
    setBusy(true); setErr(null);
    try {
      const phone = transferPhone(payer);
      if (!phone) throw new Error('اكتب رقم الموبايل المصري اللي حوّلت منه.');
      if (!receipt || !isReceiptMime(receipt.type)) throw new Error('اختار صورة التحويل بصيغة JPG أو PNG.');
      if (receipt.size > 15 * RECEIPT_MAX) throw new Error('الصورة كبيرة. اختار لقطة شاشة أصغر.');
      const image = await shrink(receipt, 1800).catch(() => { throw new Error('مقدرناش نفتح صورة التحويل. جرّب صورة تانية.'); });
      if (image.size > RECEIPT_MAX) throw new Error('الصورة كبيرة. اختار لقطة شاشة أصغر.');
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onerror = () => reject(new Error('مقدرناش نقرأ الصورة.'));
        reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
        reader.readAsDataURL(image);
      });
      await call('submit_subscription_transfer_to', {
        p_invoice: inv.id, p_payer: phone, p_ref: ref, p_mime: image.type, p_image: base64, p_to: to || null,
      });
      onSent();
    }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="wallet" size={22} />{t('حوّل')} {n(inv.egp)} {t('جنيه بـ')}{t(METHOD[inv.provider])}</h2>
      <OrderSummary plan={inv.kind === 'branches' ? t('رسوم الفروع') : inv.plan_name} cycle={inv.cycle} method={inv.provider} total={inv.egp} coupon={inv.coupon ?? null} />
      {inv.resubmit_reason && <p className="note warn" role="status"><Icon name="info" size={18} /><span><b>{t('الإدارة طالبة تبعت التحويل تاني:')}</b> {inv.resubmit_reason}</span></p>}
      {targets.instructions && <p className="note" style={{ whiteSpace: 'pre-line' }}><Icon name="info" size={18} /><span>{targets.instructions}</span></p>}
      <div className="copy-row"><span>{t('المبلغ:')} <b className="num">{n(inv.egp)}</b> {t('جنيه')}</span><button className="btn sm ghost" onClick={() => copy(String(inv.egp))}>{copied === String(inv.egp) ? t('اتنسخ') : t('انسخ المبلغ')}</button></div>
      <ol className="grid gap-2 pay-steps">
        <li>{t('حوّل')} <b className="num">{n(inv.egp)}</b> {t('جنيه على:')}
          <div className="grid gap-3" role={accounts.length > 1 ? 'radiogroup' : undefined} aria-label={t('رقم الاستلام')}>
            {accounts.map((a) => (
              <div key={a.number} className={`grid gap-2 pay-acct${accounts.length > 1 && to === a.number ? ' on' : ''}`}>
                {accounts.length > 1 && <label className="row gap-2 small" style={{ cursor: 'pointer' }}>
                  <input type="radio" name={`pay-to-${inv.id}`} checked={to === a.number} onChange={() => setTo(a.number)} />{t('حوّلت على الرقم ده')}</label>}
                {a.instapay && <div className="pay-box">
                  <span className="instapay-mark" aria-label="InstaPay">InstaPay</span>
                  <div className="copy-row"><b className="num" dir="ltr">{a.number}</b>
                    <button className="btn sm ghost" onClick={() => copy(a.number)}>{copied === a.number ? t('اتنسخ') : t('انسخ')}</button></div>
                  {a.link && <a className="btn ghost" href={a.link} target="_blank" rel="noreferrer" onClick={() => setTo(a.number)}><Icon name="external" size={18} />{t('افتح لينك إنستاباي')}</a>}
                </div>}
                {a.vodafone && <div className="pay-box">
                  <b>{t('فودافون كاش أو أي محفظة')}</b>
                  <div className="copy-row"><b className="num" dir="ltr">{a.number}</b>
                    <button className="btn sm ghost" onClick={() => copy(a.number)}>{copied === a.number ? t('اتنسخ') : t('انسخ')}</button></div>
                  {a.name && <span className="small muted">{t('باسم:')} {a.name}</span>}
                  {vf && <a className="btn ghost" href={`tel:*9*7*${a.number}*${inv.egp}%23`} onClick={() => setTo(a.number)}><Icon name="phone" size={18} />{t('حوّل بالكود من موبايل فودافون')}</a>}
                </div>}
              </div>
            ))}
          </div>
        </li>
        <li>{t('بعد ما تحوّل على الرقم اللي اخترته، اكتب رقم الموبايل اللي حوّلت منه وارفع سكرين شوت يظهر فيها مبلغ التحويل ورقم العملية.')}</li>
      </ol>
      <label className="field"><span className="small muted">{t('رقم الموبايل اللي حوّلت منه')}</span>
        <input className="input num" dir="ltr" type="tel" inputMode="tel" value={payer} maxLength={16}
          onChange={(e) => setPayer(onlyPhone(e.target.value, 16))} placeholder="01xxxxxxxxx" /></label>
      <label className="field"><span className="small muted">{t('رقم العملية (اختياري)')}</span>
        <input className="input num" dir="ltr" inputMode="numeric" value={ref} maxLength={80} onChange={(e) => setRef(latinDigits(e.target.value))} /></label>
      <label className="field"><span className="small muted">{t('صورة التحويل (مطلوبة)')}</span>
        <input className="input" type="file" accept="image/jpeg,image/png" disabled={busy}
          onChange={(e) => setReceipt(e.target.files?.[0] ?? null)} /></label>
      <p className="small muted">{t('صورة التحويل بتظهر لإدارة احلقلي أثناء المراجعة. غطّي الرصيد وأي بيانات مش مرتبطة بالتحويل.')}</p>
      {err && <p className="err" role="alert">{err}</p>}
      <button className="btn lg" disabled={busy || !transferPhone(payer) || !receipt} onClick={send}><Icon name="check" size={22} />{busy ? t('بنبعت...') : t('حوّلت، ابعت للمراجعة')}</button>
      <button className="link-btn small" disabled={busy} onClick={() => void onSwitch()}>{t('عايز أدفع بـ')}{vf ? t('إنستاباي') : t('فودافون كاش أو محفظة')} {t('بدل كده')}</button>
    </section>
  );
}

/** The three steps of paying a plan, like a shop checkout: pick, pay and send the transfer, review. */
function PaySteps({ step }: { step: 1 | 2 | 3 }) {
  const t = useT();
  const steps = [t('اختار الباقة'), t('ادفع وابعت التحويل'), t('المراجعة')];
  return (
    <ol className="pay-stepper" aria-label={t('خطوات الاشتراك')}>
      {steps.map((label, i) => (
        <li key={label} className={i + 1 < step ? 'done' : i + 1 === step ? 'on' : ''} aria-current={i + 1 === step ? 'step' : undefined}>
          <span className="num">{i + 1 < step ? <Icon name="check" size={14} /> : n(i + 1)}</span>{label}
        </li>
      ))}
    </ol>
  );
}

/** «طلبك»: what is being paid, in one card (the amounts come from the database quote or the invoice). */
function OrderSummary({ plan, cycle, method, total, full, coupon }: { plan: string; cycle: 'month' | 'year'; method: keyof typeof METHOD;
  total: number; full?: number | null; coupon?: string | null }) {
  const t = useT();
  return (
    <div className="order-sum">
      <b className="small">{t('طلبك')}</b>
      <div className="order-row"><span className="muted">{t('الباقة')}</span><b>{plan}</b></div>
      <div className="order-row"><span className="muted">{t('المدة')}</span><span>{cycle === 'month' ? t('شهري') : t('سنوي')}</span></div>
      <div className="order-row"><span className="muted">{t('طريقة الدفع')}</span><span>{t(METHOD[method])}</span></div>
      {coupon && <div className="order-row"><span className="muted">{t('كوبون')}</span><span dir="auto">{coupon}</span></div>}
      {full != null && <div className="order-row"><span className="muted">{t('السعر قبل الخصم')}</span><s className="num muted">{n(full)} {t('جنيه')}</s></div>}
      <div className="order-row order-total"><span>{t('تدفع دلوقتي')}</span><b className="num">{n(total)} {t('جنيه')}</b></div>
    </div>
  );
}

/** Yearly vs 12 normal months, in pounds (0 if no saving or no price). */
const yearSaving = (p: Plan) => {
  const m = p.month.egp_full ?? p.month.egp, y = p.year.egp_full ?? p.year.egp;
  return m != null && y != null ? Math.max(0, m * 12 - y) : 0;
};

/** The launch offer in one line, built from the quote and the trial state (never typed in). */
function OfferLine({ st, plan, cycle = 'month', small }: { st: Status; plan?: Plan; cycle?: 'month' | 'year'; small?: boolean }) {
  if (!plan) return null;
  const parts: string[] = [];
  if (st.state === 'trial') parts.push('أول شهر ببلاش (شغّال دلوقتي)');
  const intro = plan.month.intro_egp, pct = plan.month.intro_pct ?? 0;
  if (cycle === 'month' && intro != null && pct > 0) parts.push(pct === 50 ? `أول شهر مدفوع بنص السعر (${n(intro)} ج)` : `أول شهر مدفوع بخصم ${n(pct)}٪ (${n(intro)} ج)`);
  const m = plan.month.egp_full ?? plan.month.egp, save = yearSaving(plan);
  if (save > 0 && m) parts.push(`السنوي بتمن ${n(Math.round((m * 12 - save) / m))} شهور بس`);
  if (!parts.length) return null;
  return small ? <span className="small muted">{parts.join(' · ')}</span>
    : <p className="note"><Icon name="gift" size={18} /><span>{parts.join(' · ')}</span></p>;
}

/** ✓ / — per plan, from the same rules the barber desk follows (src/lib/desk-access.ts). */
function FeatureTable({ plans }: { plans: Plan[] }) {
  const t = useT();
  return (
    <details className="card">
      <summary><b>{t('إيه اللي في كل باقة؟')}</b></summary>
      <div style={{ overflowX: 'auto' }}>
        <table className="feat-table">
          <thead><tr><th>{t('الميزة')}</th>{plans.map((p) => <th key={p.key}>{t(p.name)}</th>)}</tr></thead>
          <tbody>
            <tr><td>{t('العملاء من احلقلي في الشهر')}</td>{plans.map((p) => <td key={p.key} className="num">{p.monthly_tickets ? n(p.monthly_tickets) : t('من غير حد')}</td>)}</tr>
            {FEATURE_ROWS.map((r) => (
              <tr key={r.label}><td>{t(r.label)}</td>{plans.map((p) => {
                const ok = hasFeature(p.mode, p.tier, r.needs, p.features);
                return <td key={p.key} aria-label={ok ? t('موجود') : t('مش موجود')}>{ok ? <Icon name="check" size={18} /> : <span className="muted">—</span>}</td>;
              })}</tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
