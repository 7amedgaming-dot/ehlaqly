'use client';
import { useState } from 'react';
import { useApp } from '@/lib/store';
import { planAutoRenew, planCancelTrial, planCheckout, planSandboxResult } from '@/lib/actions';
import { PLANS, PLAN_BASICS, planOf } from '@/lib/catalog';
import { quote, subState, ticketLimit, usedThisMonth } from '@/lib/billing';
import type { PlanCycle, PlanKey, Shop, State } from '@/lib/types';
import Icon from '@/components/Icon';

type Run = (fn: (st: State, r: number) => string | null) => void;
const date = (ms: number) => new Date(ms).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Africa/Cairo' });
const egpFmt = (n: number) => `${n.toLocaleString('ar-EG')} ج.م`;

/**
 * The shop's احلقلي subscription: status, usage this month, plans, approval, invoices.
 * Customers never pay احلقلي. Nothing is charged or upgraded without the owner's approval.
 */
export default function PlanTab({ shop, run }: { shop: Shop; run: Run }) {
  const { s, now } = useApp();
  const [cycle, setCycle] = useState<PlanCycle>(shop.sub?.status === 'active' ? shop.sub.cycle : 'month');
  const [pick, setPick] = useState<PlanKey | null>(null);
  const [renew, setRenew] = useState(true);
  const [approved, setApproved] = useState(false);
  const [askStop, setAskStop] = useState(false);

  const st = subState(shop.sub, now);
  const current = shop.sub ? planOf(shop.sub.plan) : null;
  const limit = ticketLimit(shop, now);
  const used = usedThisMonth(shop, now);
  const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
  const invoices = (s.invoices ?? []).filter((i) => i.shopId === shop.id).slice().reverse();
  const pending = invoices.find((i) => i.status === 'pending');
  const q = pick ? quote(s, pick, cycle, now) : null;

  const statusLine =
    st === 'trial' ? `تجربة ببلاش لحد ${date(shop.sub!.trialEndsAt!)}. مفيش أي خصم إلا لما تختار باقة وتوافق.`
    : st === 'active' ? (shop.sub!.autoRenew ? `بيتجدد يوم ${date(shop.sub!.periodEnd!)} (وافقت على التجديد).` : `شغال لحد ${date(shop.sub!.periodEnd!)}. التجديد واقف.`)
    : st === 'grace' ? 'التجديد ماتمش. باقتك شغالة كام يوم لحد ما الدفع ينجح.'
    : st === 'ended' ? 'الاشتراك خلص. الأدوار الحالية شغالة، بس مينفعش تضيف تذاكر جديدة قبل ما تشترك.'
    : 'لسه مفيش اشتراك.';

  return (
    <div className="grid gap-3">
      <div className={`card grid gap-2${st === 'ended' ? ' plan-ended' : ''}`}>
        <div className="between">
          <h2 className="h4">{current ? `باقتك: ${current.name}` : 'اشتراكك'}</h2>
          <span className={`pill ${st === 'active' ? 'ok' : st === 'trial' ? 'app' : 'warn'}`}>
            {st === 'trial' ? 'تجربة' : st === 'active' ? (shop.sub!.cycle === 'year' ? 'سنوي' : 'شهري') : st === 'grace' ? 'مستني الدفع' : 'منتهي'}
          </span>
        </div>
        <span className="small">{statusLine}</span>
        <div className="sum-row"><span>تذاكر الشهر ده</span><b className="num">{used.toLocaleString('ar-EG')}{limit ? ` من ${limit.toLocaleString('ar-EG')}` : limit === null ? ' (من غير حد)' : ''}</b></div>
        {!!limit && <div className={`bar${pct >= 80 ? ' warn' : ''}`}><i style={{ width: `${pct}%` }} /></div>}
        {!!limit && pct >= 80 && pct < 100 && <p className="note warn"><span>استخدمت {pct}% من باقتك. لما توصل للحد، مش هتقدر تضيف تذاكر جديدة لحد ما ترقّي (بموافقتك).</span></p>}
        {!!limit && pct >= 100 && <p className="note busy"><span>وصلت للحد. الأدوار الحالية شغالة عادي، والتذاكر الجديدة واقفة لحد الشهر الجاي أو لحد ما ترقّي.</span></p>}
        <span className="muted small">كل شخص في الدور بتذكرة واحدة، من الأبليكيشن أو الـ QR أو المحل، حتى لو لغى أو ماجاش. الحد بيتجدد أول كل شهر، حتى في السنوي.</span>
        {st === 'trial' && <button className="btn sm ghost" style={{ justifySelf: 'start' }} onClick={() => run((x, r) => planCancelTrial(x, r, shop.id))}>الغي التجربة</button>}
        {st === 'active' && shop.sub!.autoRenew && (askStop ? (
          <div className="note" style={{ display: 'grid', gap: 8 }}>
            <span>هتوقف التجديد؟ باقتك هتفضل شغالة لحد {date(shop.sub!.periodEnd!)} ومش هيتخصم منك تاني.</span>
            <div className="row">
              <button className="btn sm danger" onClick={() => { run((x, r) => planAutoRenew(x, r, shop.id, false, false)); setAskStop(false); }}>وقّف التجديد</button>
              <button className="btn sm ghost" onClick={() => setAskStop(false)}>لا</button>
            </div>
          </div>
        ) : <button className="btn sm ghost" style={{ justifySelf: 'start' }} onClick={() => setAskStop(true)}>وقّف التجديد التلقائي</button>)}
      </div>

      {pending && (
        <div className="card grid gap-2 pending-inv">
          <h2 className="h4">فاتورة مستنية الدفع</h2>
          <span>{planOf(pending.plan).name} · {pending.cycle === 'year' ? 'سنوي' : 'شهري'} · <b className="num">${pending.usd}</b> = <b className="num">{egpFmt(pending.egp)}</b></span>
          <span className="muted small">سعر الدولار {pending.egpPerUsd} ج.م بتاريخ {date(pending.rateDate)}. باقتك مش هتتغير إلا لما شركة الدفع تأكد.</span>
          <p className="note warn"><span><b>الدفع الحقيقي لسه مش متوصّل.</b> ده وضع تجريبي (Sandbox): الزراير دي بتمثل رد شركة الدفع.</span></p>
          <div className="row">
            <button className="btn sm" onClick={() => run((x, r) => planSandboxResult(x, r, shop.id, pending.id, true))}>تجربة: الدفع نجح</button>
            <button className="btn sm ghost" onClick={() => run((x, r) => planSandboxResult(x, r, shop.id, pending.id, false))}>تجربة: الدفع فشل</button>
          </div>
        </div>
      )}

      <div className="cycle" role="group" aria-label="مدة الاشتراك">
        <button className={`chip big${cycle === 'month' ? ' on' : ''}`} onClick={() => setCycle('month')}>شهري</button>
        <button className={`chip big${cycle === 'year' ? ' on' : ''}`} onClick={() => setCycle('year')}>سنوي · بتمن 10 شهور</button>
      </div>

      <div className="plans">
        {PLANS.map((p) => {
          const pq = quote(s, p.key, cycle, now);
          const on = st === 'active' && shop.sub?.plan === p.key && shop.sub.cycle === cycle;
          return (
            <div key={p.key} className={`plan${on ? ' on' : ''}${pick === p.key ? ' picked' : ''}`}>
              <b className="plan-name">{p.name}</b>
              <span className="muted small">{p.blurb}</span>
              <div className="plan-price"><b className="num">${pq.usd}</b><span>/ {cycle === 'year' ? 'سنة' : 'شهر'}</span></div>
              <span className="small muted num">≈ {egpFmt(pq.egp)}</span>
              {cycle === 'year' && <span className="small plan-save">بدل ${p.usd * 12} · 12 شهر بتمن 10</span>}
              <ul><li><Icon name="ticket" size={16} />{p.bookings ? `لحد ${p.bookings.toLocaleString('ar-EG')} تذكرة في الشهر` : 'تذاكر من غير حد'}</li></ul>
              <button className={`btn${on ? ' ghost' : ''}`} disabled={on} onClick={() => { setPick(p.key); setApproved(false); }}>
                {on ? 'باقتك الحالية' : 'اختار الباقة دي'}
              </button>
            </div>
          );
        })}
      </div>

      {q && (
        <div className="card grid gap-2 confirm-plan">
          <h2 className="h4">راجع قبل ما توافق</h2>
          <div className="sum-row"><span>الباقة</span><b>{q.plan.name} · {q.cycle === 'year' ? 'سنوي (12 شهر)' : 'شهري'}</b></div>
          <div className="sum-row"><span>المبلغ</span><b className="num">${q.usd}</b></div>
          <div className="sum-row"><span>سعر الدولار</span><b className="num">{q.egpPerUsd} ج.م · {date(q.rateDate)}{q.rateIsDemo ? ' (سعر تجريبي)' : ''}</b></div>
          <div className="sum-row"><span>المبلغ بالجنيه</span><b className="num">{egpFmt(q.egp)}</b></div>
          <div className="sum-row"><span>الاشتراك لحد</span><b>{date(q.periodEnd)}</b></div>
          <label className="check"><input type="checkbox" checked={renew} onChange={(e) => setRenew(e.target.checked)} /><span>جدّد تلقائي بنفس المبلغ يوم {date(q.periodEnd)}</span></label>
          <label className="check"><input type="checkbox" checked={approved} onChange={(e) => setApproved(e.target.checked)} />
            <span>موافق أدفع ${q.usd} ({egpFmt(q.egp)}){renew ? `، ويتجدد يوم ${date(q.periodEnd)} لحد ما أوقفه` : ''}</span>
          </label>
          <div className="row">
            <button className="btn" disabled={!approved} onClick={() => { run((x, r) => planCheckout(x, r, shop.id, q.plan.key, cycle, renew, approved)); setPick(null); }}>كمّل للدفع</button>
            <button className="btn ghost" style={{ width: 'auto' }} onClick={() => setPick(null)}>رجوع</button>
          </div>
          <span className="muted small">الدفع بيتم في صفحة شركة الدفع. احلقلي مش بيشوف ولا بيحفظ بيانات الكارت.</span>
        </div>
      )}

      <div className="card grid gap-1.5">
        <b>كل الباقات فيها:</b>
        <ul className="plan-basics">{PLAN_BASICS.map((x) => <li key={x}><Icon name="check" size={16} />{x}</li>)}</ul>
      </div>

      {invoices.length > 0 && (
        <div className="card">
          <h2 className="h4 mb-1.5">الفواتير</h2>
          <div className="tbl-wrap"><table>
            <thead><tr><th>التاريخ</th><th>الباقة</th><th>دولار</th><th>السعر</th><th>جنيه</th><th>الحالة</th></tr></thead>
            <tbody>{invoices.map((i) => (
              <tr key={i.id}>
                <td>{date(i.createdAt)}</td><td>{planOf(i.plan).name} · {i.cycle === 'year' ? 'سنوي' : 'شهري'}</td>
                <td className="num">${i.usd}</td><td className="num">{i.egpPerUsd}</td><td className="num">{i.egp.toLocaleString('ar-EG')}</td>
                <td><span className={`pill ${i.status === 'paid' ? 'ok' : i.status === 'pending' ? 'warn' : i.status === 'failed' ? 'busy' : 'off'}`}>
                  {i.status === 'paid' ? 'اتدفعت' : i.status === 'pending' ? 'مستنية' : i.status === 'failed' ? 'فشلت' : 'اتلغت'}
                </span></td>
              </tr>
            ))}</tbody>
          </table></div>
        </div>
      )}
    </div>
  );
}
