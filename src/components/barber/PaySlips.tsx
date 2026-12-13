'use client';
import { useT } from '@/lib/prefs-context';
import { useCallback, useEffect, useState } from 'react';
import { softFail } from '@/components/ui';
import Icon from '@/components/Icon';
import { askConfirm, askText } from '@/components/Dialogs';
import { call } from '@/lib/sb';
import { monthNow } from './acc-lib';
import { money, n } from './pos-lib';

type Slip = { id: string; month: string; due: number; final: boolean; approved_at: string; paid_at: string | null;
  snapshot: { barber: string; salary: number; commission: number; bonus: number; advances: number; deductions: number; paid: number; due: number; sales: number } };
type Msg = { ok: boolean; t: string } | null;

/** One slip, printable (R17.7): print it or save it as PDF from the print screen. */
export function SlipView({ s, preview = false }: { s: Slip; preview?: boolean }) {
  const t = useT();
  const x = s.snapshot;
  const line = (l: string, v: number, minus = false) => <div className="between small"><span>{t(l)}</span><span className="num">{minus ? '- ' : ''}{money(Number(v))}</span></div>;
  return (
    <article className="receipt" id={preview ? undefined : "print-receipt"}>
      <header><b>{t('قسيمة قبض')}{s.final ? t(' (تسوية نهائية)') : ''}</b><span className="small">{x.barber} {t('· شهر')} {s.month}</span></header>
      {line('المرتب / اليومية', x.salary)}
      {line('العمولة', x.commission)}
      {Number(x.bonus) > 0 && line('مكافأة', x.bonus)}
      {Number(x.advances) > 0 && line('سلف', x.advances, true)}
      {Number(x.deductions) > 0 && line('خصومات وأقساط', x.deductions, true)}
      {Number(x.paid) > 0 && line('اتقبض قبل كده', x.paid, true)}
      <hr />
      <div className="between receipt-total"><b>{t('الصافي')}</b><b className="num">{money(Number(s.due))}</b></div>
      <footer className="small muted">{s.paid_at ? t('اتقبضت {v0}', { v0: s.paid_at.slice(0, 10) }) : t('اتعتمدت {v0}', { v0: s.approved_at.slice(0, 10) })} {t('· احلقلي')}</footer>
    </article>
  );
}

/** Owner, per worker: approve the month, pay it once, print it; the final settlement. */
export function SlipBox({ chair, month, accounts, onChange }: { chair: string; month: string; accounts: { id: string; name: string }[]; onChange: () => void }) {
  const t = useT();
  const [slips, setSlips] = useState<Slip[]>([]);
  const [acc, setAcc] = useState(accounts[0]?.id ?? '');
  const [msg, setMsg] = useState<Msg>(null);
  const [show, setShow] = useState<Slip | null>(null);
  const load = useCallback(() => call<Slip[]>('staff_payslips_list', { p_chair: chair }).then(setSlips).catch(softFail(setSlips, [])), [chair]);
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>, ok: string) => { setMsg(null); try { await fn(); setMsg({ ok: true, t: ok }); await load(); onChange(); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } };
  const cur = slips.find((s) => s.month === month);
  return (
    <div className="grid gap-2">
      <b className="small">{t('قسيمة شهر')} {month}</b>
      {cur ? <span className="small">{t('الصافي')} {money(Number(cur.due))} · {cur.paid_at ? t('اتقبضت') : t('معتمدة ومستنية القبض')}</span> : <span className="small muted">{t('لسه ما اتعتمدتش.')}</span>}
      <div className="row flex-wrap">
        {!cur?.paid_at && <button className="btn sm ghost" style={{ width: 'auto' }} onClick={() => void run(() => call('acc_payslip_approve', { p_chair: chair, p_month: month }), t('القسيمة اتعتمدت.'))}>{cur ? t('حدّث القسيمة') : t('اعتمد القسيمة')}</button>}
        {cur && !cur.paid_at && (
          <>
            <select className="input" style={{ width: 'auto' }} value={acc} onChange={(e) => setAcc(e.target.value)} aria-label={t('من حساب')}>{accounts.map((a) => <option key={a.id} value={a.id}>{t(a.name)}</option>)}</select>
            <button className="btn sm" style={{ width: 'auto' }} onClick={() => void run(() => call('acc_payslip_pay', { p_slip: cur.id, p_account: acc || null }), t('اتقبضت.'))}>{t('اقبض')} {money(Number(cur.due))}</button>
          </>
        )}
        {cur && <button className="btn sm ghost" style={{ width: 'auto' }} onClick={() => setShow(show ? null : cur)}><Icon name="print" size={16} />{t('القسيمة')}</button>}
      </div>
      {show && <><SlipView s={show} /><button className="btn sm ghost" onClick={() => window.print()}><Icon name="print" size={16} />{t('اطبع أو احفظ PDF')}</button></>}
      <button className="btn sm ghost danger" onClick={async () => {
        if (!(await askConfirm(t('تسوية نهائية: هنعتمد ونقبض اللي ليه لحد النهارده، ونعلّمه «ساب الشغل». تكمل؟'), { ok: t('سوّي') }))) return;
        const why = await askText(t('سبب ترك الشغل (اختياري)'), { ok: t('كمّل') });
        if (why === null) return;
        await run(() => call('acc_staff_final_settlement', { p_chair: chair, p_account: acc || null, p_note: why }), t('التسوية اتعملت.'));
      }}>{t('تسوية نهائية')}</button>
      {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
    </div>
  );
}

type Req = { id: string; barber: string; amount: number; note: string; at: string };

/** Owner: the workers' advance requests (R17.8). */
export function AdvanceRequests({ shopId, accounts, onChange }: { shopId: string; accounts: { id: string; name: string }[]; onChange: () => void }) {
  const t = useT();
  const [list, setList] = useState<Req[]>([]);
  const [msg, setMsg] = useState<Msg>(null);
  const load = useCallback(() => call<Req[]>('staff_advance_requests_list', { p_shop: shopId }).then(setList).catch(softFail(setList, [])), [shopId]);
  useEffect(() => { void load(); }, [load]);
  if (!list.length && !msg) return null;
  const decide = async (r: Req, ok: boolean) => {
    setMsg(null);
    try {
      const note = ok ? '' : await askText(t('ليه هترفض؟'), { ok: t('ارفض') });
      if (!ok && !note) return;
      await call('staff_advance_decide', { p_req: r.id, p_ok: ok, p_account: ok ? accounts[0]?.id ?? null : null, p_note: note ?? '' });
      setMsg({ ok: true, t: ok ? t('السلفة اتصرفت.') : t('اترفضت.') }); await load(); onChange();
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  return (
    <section className="card grid gap-2">
      <h3 className="desk-h"><Icon name="wallet" size={18} />{t('طلبات سلف')}</h3>
      {list.map((r) => (
        <div key={r.id} className="between"><span><b>{r.barber}</b> · {money(Number(r.amount))}{r.note ? ` · ${r.note}` : ''}</span>
          <span className="row"><button className="btn sm" style={{ width: 'auto' }} onClick={() => void decide(r, true)}>{t('اصرف')}</button>
            <button className="btn sm ghost" style={{ width: 'auto' }} onClick={() => void decide(r, false)}>{t('ارفض')}</button></span></div>
      ))}
      {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
    </section>
  );
}

type Me = { statement: Slip['snapshot'] & { month: string; days_worked: number }; slips: Slip[];
  leaves: { kind: string; from: string; to: string; status: string; decide_note: string }[];
  advances: { amount: number; status: string; at: string; decide_note: string }[] };
const LEAVE: Record<string, string> = { annual: 'سنوي', sick: 'مرضي', unpaid: 'من غير مرتب', other: 'تاني' };
const ST: Record<string, string> = { requested: 'مستني الرد', approved: 'اتوافق', refused: 'اترفض' };

/** The worker's own «فلوسي» (R17.8): this month so far, the slips, and the leave / advance requests. Their data only. */
export function MyPay({ shopId }: { shopId: string }) {
  const t = useT();
  const [month, setMonth] = useState(monthNow());
  const [me, setMe] = useState<Me | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [lv, setLv] = useState({ kind: 'annual', from: '', to: '', note: '' });
  const [adv, setAdv] = useState({ amount: '', note: '' });
  const [msg, setMsg] = useState<Msg>(null);
  const [show, setShow] = useState<Slip | null>(null);
  const load = useCallback(() => call<Me>('staff_me_pay', { p_shop: shopId, p_month: month }).then((x) => { setMe(x); setErr(null); }).catch((e) => setErr((e as Error).message)), [shopId, month]);
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>, ok: string) => { setMsg(null); try { await fn(); setMsg({ ok: true, t: ok }); await load(); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } };
  if (err) return null;   // not a worker of this shop, or the plan has no staff pay
  if (!me) return null;
  const s = me.statement;
  return (
    <section className="card grid gap-2">
      <div className="between"><h3 className="desk-h"><Icon name="wallet" size={18} />{t('فلوسي')}</h3>
        <input className="input num" style={{ width: 150 }} type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label={t('الشهر')} /></div>
      <div className="between small"><span>{t('مبيعاتي')}</span><span className="num">{money(Number(s.sales))}</span></div>
      <div className="between small"><span>{t('المرتب / اليومية')}</span><span className="num">{money(Number(s.salary))}</span></div>
      <div className="between small"><span>{t('العمولة')}</span><span className="num">{money(Number(s.commission))}</span></div>
      {Number(s.advances) + Number(s.deductions) > 0 && <div className="between small"><span>{t('سلف وخصومات')}</span><span className="num">- {money(Number(s.advances) + Number(s.deductions))}</span></div>}
      <div className="between"><b>{t('ليّا لحد دلوقتي')}</b><b className="num">{money(Number(s.due))}</b></div>
      <span className="small muted">{t('اشتغلت')} {n(s.days_worked)} {t('يوم الشهر ده.')}</span>
      {me.slips.length > 0 && <>
        <b className="small">{t('القسايم')}</b>
        {me.slips.map((x) => <button key={x.id} className="between link-btn small" onClick={() => setShow(show?.id === x.id ? null : x)}><span>{x.month}{x.final ? t(' · تسوية نهائية') : ''}</span><span className="num">{money(Number(x.due))} · {x.paid_at ? t('اتقبضت') : t('معتمدة')}</span></button>)}
        {show && <><SlipView s={show} /><button className="btn sm ghost" onClick={() => window.print()}><Icon name="print" size={16} />{t('اطبع أو احفظ PDF')}</button></>}
      </>}
      <hr />
      <b className="small">{t('اطلب إجازة')}</b>
      <div className="chips">{Object.entries(LEAVE).map(([k, l]) => <button key={k} type="button" className={`chip${lv.kind === k ? ' on' : ''}`} onClick={() => setLv({ ...lv, kind: k })}>{l}</button>)}</div>
      <div className="two-inputs">
        <input className="input num" type="date" value={lv.from} onChange={(e) => setLv({ ...lv, from: e.target.value, to: lv.to || e.target.value })} aria-label={t('من يوم')} />
        <input className="input num" type="date" value={lv.to} min={lv.from} onChange={(e) => setLv({ ...lv, to: e.target.value })} aria-label={t('لحد يوم')} />
      </div>
      <input className="input" maxLength={200} value={lv.note} onChange={(e) => setLv({ ...lv, note: e.target.value })} placeholder={t('السبب (اختياري)')} aria-label={t('السبب (اختياري)')} />
      <button className="btn sm ghost" disabled={!lv.from || !lv.to} onClick={() => void run(() => call('staff_request_leave', { p_shop: shopId, p_kind: lv.kind, p_from: lv.from, p_to: lv.to, p_note: lv.note }), t('الطلب اتبعت لصاحب المحل.'))}>{t('ابعت الطلب')}</button>
      {me.leaves.map((l, i) => <span key={i} className="small muted">{t(LEAVE[l.kind])} · {l.from} – {l.to} · {t(ST[l.status])}{l.decide_note ? ` (${l.decide_note})` : ''}</span>)}
      <hr />
      <b className="small">{t('اطلب سلفة')}</b>
      <div className="two-inputs">
        <input className="input num" dir="ltr" inputMode="numeric" value={adv.amount} onChange={(e) => setAdv({ ...adv, amount: e.target.value.replace(/[^\d]/g, '').slice(0, 7) })} placeholder={t('المبلغ')} aria-label={t('مبلغ السلفة')} />
        <input className="input" maxLength={200} value={adv.note} onChange={(e) => setAdv({ ...adv, note: e.target.value })} placeholder={t('السبب (اختياري)')} aria-label={t('السبب (اختياري)')} />
      </div>
      <button className="btn sm ghost" disabled={!adv.amount} onClick={() => void run(() => call('staff_request_advance', { p_shop: shopId, p_amount: Number(adv.amount), p_note: adv.note }).then(() => setAdv({ amount: '', note: '' })), t('الطلب اتبعت لصاحب المحل.'))}>{t('ابعت الطلب')}</button>
      {me.advances.map((a, i) => <span key={i} className="small muted">{money(Number(a.amount))} · {t(ST[a.status])}{a.decide_note ? ` (${a.decide_note})` : ''}</span>)}
      {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
    </section>
  );
}
