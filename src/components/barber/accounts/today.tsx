'use client';
import { useT } from '@/lib/prefs-context';
import { Loading, softFail } from '@/components/ui';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { cairoDay, fmtTime, payLabel } from '../pos-lib';
import { askText } from '@/components/Dialogs';
import { type Summary } from '../AccExtras';
import { dayReportText, type DayReport } from '@/lib/day-report';
import { fmt, num, type Overview, type Shift } from '../acc-lib';
import { scrollMotion } from '@/lib/prefs';

// ============================================================ اليوم والوردية
const TRANSFERS = ['instapay', 'vodafone_cash', 'wallet', 'card'];

/**
 * Ehlaqly 2.0 «ملخص اليوم» (owner only): the day's net on a dark card, then sales, expenses, goods cost, staff
 * dues, customers, cash and transfers. «تقفيل اليوم» takes the owner to the shift close below.
 */
function DaySummary({ shopId, d, canClose }: { shopId: string; d: number; canClose: boolean }) {
  const t = useT();
  const [s, setS] = useState<Summary | null>(null);
  const [day, setDay] = useState<DayReport | null>(null);
  useEffect(() => {
    const today = cairoDay();
    void call<{ summary?: Summary }>('acc_report', { p_shop: shopId, p_from: today, p_to: today }).then((r) => setS(r.summary ?? null)).catch(softFail(setS, null));
    void call<DayReport>('acc_day_report', { p_shop: shopId }).then(setDay).catch(softFail(setDay, null));
  }, [shopId]);
  if (!s || !day) return <Loading />;
  const pay = (keys: string[]) => keys.reduce((a, k) => a + Number(day.by_pay[k] ?? 0), 0);
  const row = (l: string, v: string) => <div className="between"><span>{t(l)}</span><b className="num">{v}</b></div>;
  const closeDay = () => {
    document.getElementById('shift-card')?.scrollIntoView({ behavior: scrollMotion(), block: 'center' });
    document.getElementById('shift-counted')?.focus({ preventScroll: true });
  };
  return (
    <section className="card grid gap-3 day-sum" aria-labelledby="day-sum-title">
      <div className="day-net">
        <span id="day-sum-title">{t('صافي نتيجة اليوم')}</span>
        <b className="num">{fmt(s.net, d)}</b>
      </div>
      <div className="grid gap-2">
        {row('المبيعات', fmt(s.sales, d))}
        {row('المصروفات', fmt(s.expenses, d))}
        {row('تكلفة المنتجات', fmt(s.goods_cost ?? s.cogs, d))}
        {row('مستحقات العمال', fmt(s.staff, d))}
        {row('عدد الزباين', fmt(day.invoices))}
        {row('التحصيل النقدي', fmt(pay(['cash']), d))}
        {row('التحويلات', fmt(pay(TRANSFERS), d))}
      </div>
      {canClose && <button className="btn lg" onClick={closeDay}><Icon name="check" size={20} />{t('تقفيل اليوم')}</button>}
    </section>
  );
}

export function Today({ shopId, o, d, onChange }: { shopId: string; o: Overview; d: number; onChange: () => void }) {
  const t = useT();
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [z, setZ] = useState<Record<string, unknown> | null>(null);
  const [live, setLive] = useState<{ expected_now: number; sales: number; invoices: number } | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const shift = o.shift;
  useEffect(() => {
    if (!shift) { setLive(null); return; }
    void call<{ expected_now: number; sales: number; invoices: number }>('acc_shift_report', { p_shift: shift.id }).then(setLive).catch(() => {});
  }, [shift]);
  const open = async () => {
    setMsg(null);
    try { await call('acc_shift_open', { p_shop: shopId, p_opening: num(amount) || 0 }); setAmount(''); onChange(); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const close = async () => {
    setMsg(null);
    try { setZ(await call('acc_shift_close', { p_shop: shopId, p_counted: num(amount), p_note: note })); setAmount(''); setNote(''); onChange(); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  return (
    <div className="grid gap-3">
      {o.owner ? <DaySummary shopId={shopId} d={d} canClose={!!shift} key={`sum-${shift?.id ?? 'none'}`} /> : (
      <div className="kpi-row">
        <div className="kpi"><Icon name="cash" size={20} /><b className="num">{fmt(o.today.sales, d)}</b><span>{t('مبيعات النهارده (')}{fmt(o.today.invoices)} {t('فاتورة)')}</span></div>
        {o.today.expenses != null && <div className="kpi"><Icon name="receipt" size={20} /><b className="num">{fmt(o.today.expenses, d)}</b><span>{t('مصاريف النهارده')}</span></div>}
      </div>
      )}
      {!o.owner && o.today.expenses != null && <div className="kpi acc-net"><Icon name="chart" size={20} /><b className="num">{fmt(o.today.sales - o.today.expenses, d)}</b><span>{t('صافي النهارده')}</span></div>}
      {z ? <ZReport z={z} d={d} onClose={() => setZ(null)} /> : (
        <section className="card grid gap-3" id="shift-card">
          <h3 className="desk-h"><Icon name="clock" size={20} />{shift ? t('الوردية مفتوحة') : t('افتح اليومية')}</h3>
          {shift ? (
            <>
              <span className="small muted">{t('من')} {fmtTime(shift.opened_at)} {t('· في الدرج أول اليوم:')} <b className="num">{fmt(shift.opening_cash, d)}</b></span>
              {live && <span className="small">{t('المفروض في الدرج دلوقتي:')} <b className="num">{fmt(live.expected_now, d)}</b> · {fmt(live.invoices)} {t('فاتورة بـ')} <span className="num">{fmt(live.sales, d)}</span></span>}
              <label className="field"><span className="small muted">{t('عدّيت كام في الدرج؟')}</span>
                <input className="input num" id="shift-counted" dir="ltr" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" /></label>
              <input className="input" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('لو فيه فرق، اكتب السبب')} aria-label={t('لو فيه فرق، اكتب السبب')} />
              <button className="btn lg" disabled={amount === ''} onClick={close}><Icon name="check" size={20} />{t('اقفل اليومية')}</button>
            </>
          ) : (
            <>
              <label className="field"><span className="small muted">{t('الفلوس اللي في الدرج دلوقتي (الفكّة)')}</span>
                <input className="input num" dir="ltr" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" /></label>
              <button className="btn lg" onClick={open}><Icon name="clock" size={20} />{t('افتح اليومية')}</button>
            </>
          )}
          {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
        </section>
      )}
      <DayReportCard shopId={shopId} key={`day-${shift?.id ?? 'none'}`} />
      {o.owner && <ShiftHistory shopId={shopId} d={d} key={shift?.id ?? 'none'} canReopen={!shift} onChange={onChange} />}
    </div>
  );
}

function ZReport({ z, d, onClose }: { z: Record<string, unknown>; d: number; onClose: () => void }) {
  const t = useT();
  const diff = Number(z.diff ?? 0);
  const byPay = (z.by_pay ?? {}) as Record<string, number>;
  return (
    <section className="card grid gap-2 receipt" id="print-receipt">
      <header><b>{t('تقرير قفل اليومية')}</b><span className="small muted">{fmtTime(String(z.opened_at))} ← {fmtTime(String(z.closed_at))}</span></header>
      <hr />
      <div className="between"><span>{t('فواتير')}</span><b className="num">{fmt(Number(z.invoices))}</b></div>
      <div className="between"><span>{t('المبيعات')}</span><b className="num">{fmt(Number(z.sales), d)}</b></div>
      {Object.entries(byPay).map(([k, v]) => <div key={k} className="between small"><span>{payLabel(k)}</span><span className="num">{fmt(v, d)}</span></div>)}
      <div className="between small muted"><span>{t('خصومات')}</span><span className="num">{fmt(Number(z.discounts), d)}</span></div>
      <hr />
      <div className="between"><span>{t('أول اليوم')}</span><span className="num">{fmt(Number(z.opening_cash), d)}</span></div>
      <div className="between"><span>{t('المفروض في الدرج')}</span><b className="num">{fmt(Number(z.expected_cash), d)}</b></div>
      <div className="between"><span>{t('اللي اتعد')}</span><b className="num">{fmt(Number(z.counted_cash), d)}</b></div>
      <div className={`between receipt-total ${diff ? 'acc-diff' : ''}`}><b>{t('الفرق')}</b><b className="num">{fmt(diff, d)}</b></div>
      {String(z.note ?? '') && <span className="small">{t('السبب:')} {String(z.note)}</span>}
      <footer className="small muted">{t('قفلها:')} {String(z.closed_by_name ?? '—')}</footer>
      <div className="actions two no-print"><button className="btn ghost" onClick={() => window.print()}><Icon name="print" size={18} />{t('اطبع')}</button><button className="btn" onClick={onClose}>{t('تمام')}</button></div>
    </section>
  );
}

type ShiftRow = Shift & { closed_by_name: string | null; reopen_count?: number; reopen_reason?: string };

/** The owner's last shifts; the newest closed one can be opened again with a reason (R12.4), when none is open. */
function ShiftHistory({ shopId, d, canReopen, onChange }: { shopId: string; d: number; canReopen: boolean; onChange: () => void }) {
  const t = useT();
  const [list, setList] = useState<ShiftRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { void call<ShiftRow[]>('acc_shifts_list', { p_shop: shopId, p_limit: 14 }).then(setList).catch(softFail(setList, [])); }, [shopId]);
  const closed = (list ?? []).filter((s) => s.closed_at);
  if (!closed.length) return null;
  const reopen = async (s: ShiftRow) => {
    const why = await askText(t('ليه هتفتح الوردية دي تاني؟ السبب بيتسجل في سجل العمليات.'), { ok: t('افتحها') });
    if (why == null) return;
    setErr(null);
    try { await call('acc_shift_reopen', { p_shift: s.id, p_reason: why }); onChange(); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <section className="grid gap-2">
      <h3 className="desk-h"><Icon name="ticket" size={18} />{t('آخر اليوميات')}</h3>
      {err && <p className="err" role="alert">{err}</p>}
      {closed.map((s, i) => (
        <div key={s.id} className="qitem">
          <div className="qmain"><b>{fmtTime(s.closed_at!)}</b>{t('المفروض')} {fmt(s.expected_cash, d)} {t('· اتعد')} {fmt(s.counted_cash, d)}{s.closed_by_name ? ` · ${s.closed_by_name}` : ''}
            {s.reopen_count ? <span className="small muted"> {t('· اتفتحت تاني:')} {s.reopen_reason}</span> : null}</div>
          <span className={`pill ${Number(s.diff) === 0 ? 'ok' : 'warn'}`}>{Number(s.diff) === 0 ? t('مظبوط') : t('فرق {v0}', { v0: fmt(s.diff, d) })}</span>
          {i === 0 && canReopen && list![0]?.id === s.id && <button className="btn sm ghost" onClick={() => void reopen(s)}>{t('افتحها تاني')}</button>}
        </div>
      ))}
    </section>
  );
}

/** تقرير آخر اليوم (R12.4): today's sales, shifts, bookings and what is still open; print it or send it. */
function DayReportCard({ shopId }: { shopId: string }) {
  const t = useT();
  const [r, setR] = useState<DayReport | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const load = async () => {
    setOpen(true); setErr(null);
    try { setR(await call<DayReport>('acc_day_report', { p_shop: shopId })); } catch (e) { setErr((e as Error).message); }
  };
  if (!open) return <button className="btn ghost" onClick={() => void load()}><Icon name="chart" size={18} />{t('تقرير آخر اليوم')}</button>;
  if (err) return <p className="err" role="alert">{err}</p>;
  if (!r) return <Loading />;
  const text = dayReportText(r);
  const share = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) { try { await navigator.share({ text }); return; } catch { /* cancelled: fall back */ } }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  };
  return (
    <section className="card grid gap-2 receipt" id="print-receipt">
      <header><b>{t('تقرير آخر اليوم')}</b><span className="small muted">{r.day}</span></header>
      <pre className="small" style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', margin: 0 }}>{text}</pre>
      <div className="actions two no-print">
        <button className="btn" onClick={() => void share()}><Icon name="share" size={18} />{t('ابعته')}</button>
        <button className="btn ghost" onClick={() => window.print()}><Icon name="print" size={18} />{t('اطبع')}</button>
      </div>
      <button className="btn ghost sm no-print" onClick={() => setOpen(false)}>{t('اقفل')}</button>
    </section>
  );
}
