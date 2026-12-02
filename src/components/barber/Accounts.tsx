'use client';
import { onlyDigits, onlyPhone } from '@/lib/format';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { useItems } from './Catalog';
import { cairoDay, fmtTime, payLabel } from './pos-lib';
import { askConfirm, askText } from '@/components/Dialogs';
import StaffAttendance from './StaffAttendance';
import { OrderBox, PurchaseTools, SupplierStatement, type Order, type PurchaseRow } from './SupplierExtras';
import { AdvanceRequests, SlipBox } from './PaySlips';
import { DiscountBox, PeriodsBox, ReceiptLookBox, SummaryCard, attachExpensePhoto, downloadXls, type Summary } from './AccExtras';
import { dayReportText, type DayReport } from '@/lib/day-report';
import {
  KIND_NAME, LEDGER_KIND, downloadCsv, fmt, monthNow, num, toCsv,
  type Account, type AccSettings, type Overview, type Shift,
} from './acc-lib';

type Sub = 'today' | 'money' | 'expenses' | 'staff' | 'suppliers' | 'settings';
const SUBS: { k: Sub; label: string; icon: string; owner: boolean }[] = [
  { k: 'today', label: 'اليوم', icon: 'clock', owner: false },
  { k: 'money', label: 'الخزنة', icon: 'wallet', owner: true },
  { k: 'expenses', label: 'المصاريف', icon: 'receipt', owner: true },
  { k: 'staff', label: 'الحلاقين', icon: 'users', owner: true },
  { k: 'suppliers', label: 'الموردين', icon: 'store', owner: true },
  { k: 'settings', label: 'الإعدادات', icon: 'gear', owner: true },
];

/**
 * الحسابات (included with the plan): today and the shift, money accounts and transfers, expenses, staff pay,
 * suppliers and the settings. Its reports (profit and loss, accounts, best customers) live in the one «التقارير» screen. Zero setup: the accounts and categories exist already.
 * A barber sees «اليوم» only (open / close the shift); the rest is the owner's.
 */
export default function Accounts({ shopId, start = 'today' }: { shopId: string; start?: Sub }) {
  return <ShopCtx.Provider value={shopId}><AccountsInner shopId={shopId} start={start} /></ShopCtx.Provider>;
}

function AccountsInner({ shopId, start }: { shopId: string; start: Sub }) {
  const [o, setO] = useState<Overview | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [sub, setSub] = useState<Sub>(start);   // «مصروف جديد» on the home opens on «المصاريف»
  const load = useCallback(() => call<Overview>('acc_overview', { p_shop: shopId }).then((x) => { setO(x); setErr(null); }).catch((e) => setErr((e as Error).message)), [shopId]);
  useEffect(() => { void load(); }, [load]);
  if (err && !o) return <p className="note warn"><Icon name="alert" size={18} /><span>{err}</span></p>;
  if (!o) return <div className="empty">بنفتح الحسابات...</div>;
  const d = o.settings.decimals;
  const subs = SUBS.filter((s) => o.owner || !s.owner);
  return (
    <div className="grid gap-3">
      <h2 className="desk-h"><Icon name="wallet" size={22} />الحسابات</h2>
      {subs.length > 1 && (
        <div className="tool-tabs" role="tablist">
          {subs.map((s) => <button key={s.k} role="tab" aria-selected={sub === s.k} className={`tool-tab${sub === s.k ? ' on' : ''}`} onClick={() => setSub(s.k)}><Icon name={s.icon} size={18} />{s.label}</button>)}
        </div>
      )}
      {err && <p className="err">{err}</p>}
      {sub === 'today' && <Today shopId={shopId} o={o} d={d} onChange={load} />}
      {sub === 'money' && o.owner && <Money shopId={shopId} o={o} d={d} onChange={load} />}
      {sub === 'expenses' && o.owner && <Expenses shopId={shopId} o={o} d={d} onChange={load} />}
      {sub === 'staff' && o.owner && <Staff shopId={shopId} o={o} d={d} />}
      {sub === 'suppliers' && o.owner && <Suppliers shopId={shopId} o={o} d={d} onChange={load} />}
      {sub === 'settings' && o.owner && <AccSettingsBox shopId={shopId} o={o} onChange={load} />}
    </div>
  );
}

function AccountPick({ accounts, value, onChange, label = 'من حساب' }: { accounts: Account[]; value: string; onChange: (v: string) => void; label?: string }) {
  return (
    <label className="field"><span className="small muted">{label}</span>
      <select className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        {accounts.filter((a) => a.active).map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
      </select></label>
  );
}
const cashId = (o: Overview) => o.accounts.find((a) => a.kind === 'cash' && a.active)?.id ?? o.accounts[0]?.id ?? '';

// ============================================================ اليوم والوردية
function Today({ shopId, o, d, onChange }: { shopId: string; o: Overview; d: number; onChange: () => void }) {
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
      <div className="kpi-row">
        <div className="kpi"><Icon name="cash" size={20} /><b className="num">{fmt(o.today.sales, d)}</b><span>مبيعات النهارده ({fmt(o.today.invoices)} فاتورة)</span></div>
        {o.today.expenses != null && <div className="kpi"><Icon name="receipt" size={20} /><b className="num">{fmt(o.today.expenses, d)}</b><span>مصاريف النهارده</span></div>}
      </div>
      {o.today.expenses != null && <div className="kpi acc-net"><Icon name="chart" size={20} /><b className="num">{fmt(o.today.sales - o.today.expenses, d)}</b><span>صافي النهارده</span></div>}
      {z ? <ZReport z={z} d={d} onClose={() => setZ(null)} /> : (
        <section className="card grid gap-3">
          <h3 className="desk-h"><Icon name="clock" size={20} />{shift ? 'الوردية مفتوحة' : 'افتح اليومية'}</h3>
          {shift ? (
            <>
              <span className="small muted">من {fmtTime(shift.opened_at)} · في الدرج أول اليوم: <b className="num">{fmt(shift.opening_cash, d)}</b></span>
              {live && <span className="small">المفروض في الدرج دلوقتي: <b className="num">{fmt(live.expected_now, d)}</b> · {fmt(live.invoices)} فاتورة بـ <span className="num">{fmt(live.sales, d)}</span></span>}
              <label className="field"><span className="small muted">عدّيت كام في الدرج؟</span>
                <input className="input num" dir="ltr" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" /></label>
              <input className="input" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} placeholder="لو فيه فرق، اكتب السبب" />
              <button className="btn lg" disabled={amount === ''} onClick={close}><Icon name="check" size={20} />اقفل اليومية</button>
            </>
          ) : (
            <>
              <label className="field"><span className="small muted">الفلوس اللي في الدرج دلوقتي (الفكّة)</span>
                <input className="input num" dir="ltr" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" /></label>
              <button className="btn lg" onClick={open}><Icon name="clock" size={20} />افتح اليومية</button>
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
  const diff = Number(z.diff ?? 0);
  const byPay = (z.by_pay ?? {}) as Record<string, number>;
  return (
    <section className="card grid gap-2 receipt" id="print-receipt">
      <header><b>تقرير قفل اليومية</b><span className="small muted">{fmtTime(String(z.opened_at))} ← {fmtTime(String(z.closed_at))}</span></header>
      <hr />
      <div className="between"><span>فواتير</span><b className="num">{fmt(Number(z.invoices))}</b></div>
      <div className="between"><span>المبيعات</span><b className="num">{fmt(Number(z.sales), d)}</b></div>
      {Object.entries(byPay).map(([k, v]) => <div key={k} className="between small"><span>{payLabel(k)}</span><span className="num">{fmt(v, d)}</span></div>)}
      <div className="between small muted"><span>خصومات</span><span className="num">{fmt(Number(z.discounts), d)}</span></div>
      <hr />
      <div className="between"><span>أول اليوم</span><span className="num">{fmt(Number(z.opening_cash), d)}</span></div>
      <div className="between"><span>المفروض في الدرج</span><b className="num">{fmt(Number(z.expected_cash), d)}</b></div>
      <div className="between"><span>اللي اتعد</span><b className="num">{fmt(Number(z.counted_cash), d)}</b></div>
      <div className={`between receipt-total ${diff ? 'acc-diff' : ''}`}><b>الفرق</b><b className="num">{fmt(diff, d)}</b></div>
      {String(z.note ?? '') && <span className="small">السبب: {String(z.note)}</span>}
      <footer className="small muted">قفلها: {String(z.closed_by_name ?? '—')}</footer>
      <div className="actions two no-print"><button className="btn ghost" onClick={() => window.print()}><Icon name="print" size={18} />اطبع</button><button className="btn" onClick={onClose}>تمام</button></div>
    </section>
  );
}

type ShiftRow = Shift & { closed_by_name: string | null; reopen_count?: number; reopen_reason?: string };
/** The owner's last shifts; the newest closed one can be opened again with a reason (R12.4), when none is open. */
function ShiftHistory({ shopId, d, canReopen, onChange }: { shopId: string; d: number; canReopen: boolean; onChange: () => void }) {
  const [list, setList] = useState<ShiftRow[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { void call<ShiftRow[]>('acc_shifts_list', { p_shop: shopId, p_limit: 14 }).then(setList).catch(() => setList([])); }, [shopId]);
  const closed = (list ?? []).filter((s) => s.closed_at);
  if (!closed.length) return null;
  const reopen = async (s: ShiftRow) => {
    const why = await askText('ليه هتفتح الوردية دي تاني؟ السبب بيتسجل في سجل العمليات.', { ok: 'افتحها' });
    if (why == null) return;
    setErr(null);
    try { await call('acc_shift_reopen', { p_shift: s.id, p_reason: why }); onChange(); } catch (e) { setErr((e as Error).message); }
  };
  return (
    <section className="grid gap-2">
      <h3 className="desk-h"><Icon name="ticket" size={18} />آخر اليوميات</h3>
      {err && <p className="err" role="alert">{err}</p>}
      {closed.map((s, i) => (
        <div key={s.id} className="qitem">
          <div className="qmain"><b>{fmtTime(s.closed_at!)}</b>المفروض {fmt(s.expected_cash, d)} · اتعد {fmt(s.counted_cash, d)}{s.closed_by_name ? ` · ${s.closed_by_name}` : ''}
            {s.reopen_count ? <span className="small muted"> · اتفتحت تاني: {s.reopen_reason}</span> : null}</div>
          <span className={`pill ${Number(s.diff) === 0 ? 'ok' : 'warn'}`}>{Number(s.diff) === 0 ? 'مظبوط' : `فرق ${fmt(s.diff, d)}`}</span>
          {i === 0 && canReopen && list![0]?.id === s.id && <button className="btn sm ghost" onClick={() => void reopen(s)}>افتحها تاني</button>}
        </div>
      ))}
    </section>
  );
}

/** تقرير آخر اليوم (R12.4): today's sales, shifts, bookings and what is still open; print it or send it. */
function DayReportCard({ shopId }: { shopId: string }) {
  const [r, setR] = useState<DayReport | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const load = async () => {
    setOpen(true); setErr(null);
    try { setR(await call<DayReport>('acc_day_report', { p_shop: shopId })); } catch (e) { setErr((e as Error).message); }
  };
  if (!open) return <button className="btn ghost" onClick={() => void load()}><Icon name="chart" size={18} />تقرير آخر اليوم</button>;
  if (err) return <p className="err" role="alert">{err}</p>;
  if (!r) return <div className="empty">بنحمّل...</div>;
  const text = dayReportText(r);
  const share = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) { try { await navigator.share({ text }); return; } catch { /* cancelled: fall back */ } }
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
  };
  return (
    <section className="card grid gap-2 receipt" id="print-receipt">
      <header><b>تقرير آخر اليوم</b><span className="small muted">{r.day}</span></header>
      <pre className="small" style={{ whiteSpace: 'pre-wrap', fontFamily: 'inherit', margin: 0 }}>{text}</pre>
      <div className="actions two no-print">
        <button className="btn" onClick={() => void share()}><Icon name="share" size={18} />ابعته</button>
        <button className="btn ghost" onClick={() => window.print()}><Icon name="print" size={18} />اطبع</button>
      </div>
      <button className="btn ghost sm no-print" onClick={() => setOpen(false)}>اقفل</button>
    </section>
  );
}

// ============================================================ الخزنة: balances, transfer, ledger
type LedgerRow = { id: string; at: string; kind: string; amount: number; note: string; from: string | null; to: string | null; voided_at: string | null; by: string | null };
function Money({ shopId, o, d, onChange }: { shopId: string; o: Overview; d: number; onChange: () => void }) {
  const live = o.accounts.filter((a) => a.active);
  const [from, setFrom] = useState(cashId(o));
  const [to, setTo] = useState(live.find((a) => a.id !== cashId(o))?.id ?? '');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [rows, setRows] = useState<LedgerRow[] | null>(null);
  const [acc, setAcc] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const today = cairoDay();
  const monthStart = today.slice(0, 8) + '01';
  const loadRows = useCallback(() => call<LedgerRow[]>('acc_ledger_list', { p_shop: shopId, p_from: monthStart, p_to: today, p_account: acc || null }).then(setRows).catch(() => setRows([])), [shopId, monthStart, today, acc]);
  useEffect(() => { void loadRows(); }, [loadRows]);
  const transfer = async () => {
    setMsg(null);
    try { await call('acc_transfer', { p_shop: shopId, p_from: from, p_to: to, p_amount: num(amount), p_note: note }); setAmount(''); setNote(''); setMsg({ ok: true, t: 'اتحوّل.' }); onChange(); void loadRows(); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const voidRow = async (r: LedgerRow) => {
    if (!(await askConfirm('تلغي الحركة دي؟ هتفضل متسجلة إنها اتلغت.'))) return;
    try { await call('acc_void', { p_row: r.id, p_reason: 'اتلغت' }); onChange(); void loadRows(); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const total = live.reduce((a, x) => a + Number(x.balance ?? 0), 0);
  return (
    <div className="grid gap-3">
      <div className="acc-accounts">
        {live.map((a) => (
          <button key={a.id} className={`kpi acc-card${acc === a.id ? ' on' : ''}`} onClick={() => setAcc(acc === a.id ? '' : a.id)}>
            <Icon name={a.kind === 'cash' ? 'cash' : a.kind === 'bank' ? 'bank' : 'wallet'} size={20} />
            <b className="num">{fmt(a.balance, d)}</b><span>{a.name}</span>
          </button>
        ))}
      </div>
      <span className="muted small">إجمالي الفلوس: <b className="num">{fmt(total, d)}</b> جنيه</span>
      <section className="card grid gap-2">
        <h3 className="desk-h"><Icon name="share" size={18} />تحويل بين الحسابات</h3>
        <div className="two-inputs"><AccountPick accounts={o.accounts} value={from} onChange={setFrom} /><AccountPick accounts={o.accounts} value={to} onChange={setTo} label="لحساب" /></div>
        <div className="two-inputs">
          <input className="input num" dir="ltr" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="المبلغ" />
          <input className="input" maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظة (اختياري)" />
        </div>
        <button className="btn" onClick={transfer}>حوّل</button>
        {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
      </section>
      <div className="between"><h3 className="desk-h"><Icon name="ticket" size={18} />حركة الشهر{acc ? ` · ${o.accounts.find((a) => a.id === acc)?.name}` : ''}</h3>
        {rows && rows.length > 0 && <button className="btn sm ghost" onClick={() => downloadCsv(`ehlaqly-ledger-${today}.csv`, toCsv(rows.map((r) => ({ ...r, kind: LEDGER_KIND[r.kind] ?? r.kind, voided: r.voided_at ? 'ملغية' : '' })),
          [{ key: 'at', label: 'الوقت' }, { key: 'kind', label: 'النوع' }, { key: 'amount', label: 'المبلغ' }, { key: 'from', label: 'من' }, { key: 'to', label: 'إلى' }, { key: 'note', label: 'ملاحظة' }, { key: 'by', label: 'بواسطة' }, { key: 'voided', label: 'الحالة' }]))}><Icon name="external" size={16} />CSV</button>}</div>
      {!rows ? <div className="empty">بنحمّل...</div> : !rows.length ? <div className="empty">مفيش حركة الشهر ده.</div> : rows.slice(0, 100).map((r) => {
        const inn = acc ? r.to === o.accounts.find((a) => a.id === acc)?.name : !r.from;
        return (
          <div key={r.id} className={`qitem${r.voided_at ? ' voided' : ''}`}>
            <div className="qmain"><b>{LEDGER_KIND[r.kind] ?? r.kind}{r.note ? ` · ${r.note}` : ''}</b>{fmtTime(r.at)} · {r.from ?? '—'} ← {r.to ?? '—'}{r.by ? ` · ${r.by}` : ''}</div>
            <b className={`num ${inn ? 'pos-in' : 'pos-out'}`}>{r.voided_at ? 'ملغية' : fmt(r.amount, d)}</b>
            {!r.voided_at && ['transfer', 'opening', 'adjust'].includes(r.kind) && <button className="icon-btn" aria-label="الغي" onClick={() => voidRow(r)}><Icon name="x" size={16} /></button>}
          </div>
        );
      })}
    </div>
  );
}

// ============================================================ المصاريف
type Expense = { id: string; day: string; category: string; category_name: string; amount: number; note: string; account_name: string | null;
  review_pending?: boolean; attachment_url?: string | null };
function Expenses({ shopId, o, d, onChange }: { shopId: string; o: Overview; d: number; onChange: () => void }) {
  const cats = o.categories.filter((c) => c.active);
  const [cat, setCat] = useState(cats[0]?.key ?? 'other');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [account, setAccount] = useState(cashId(o));
  const [monthly, setMonthly] = useState(false);
  const [day, setDay] = useState('1');
  const [list, setList] = useState<Expense[] | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const today = cairoDay();
  const from = today.slice(0, 8) + '01';
  const load = useCallback(() => call<Expense[]>('shop_expenses_list', { p_shop: shopId, p_from: from, p_to: today }).then(setList).catch(() => setList([])), [shopId, from, today]);
  useEffect(() => { void load(); }, [load]);
  const add = async () => {
    setMsg(null);
    try {
      if (monthly) await call('acc_recurring_save', { p_shop: shopId, p_id: null, p_category: cat, p_amount: Math.round(num(amount)), p_day: Number(day), p_account: account, p_note: note });
      else await call('acc_expense_add', { p_shop: shopId, p_category: cat, p_amount: Math.round(num(amount)), p_account: account, p_note: note });
      setAmount(''); setNote(''); setMsg({ ok: true, t: monthly ? 'اتسجل مصروف شهري. هينزل لوحده كل شهر.' : 'اتسجل.' }); onChange(); void load();
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const remove = async (e: Expense) => {
    if (!(await askConfirm('تلغي المصروف ده؟'))) return;
    try { await call('shop_expense_delete', { p_expense: e.id }); onChange(); void load(); } catch (x) { setMsg({ ok: false, t: (x as Error).message }); }
  };
  const toggleRec = async (r: NonNullable<Overview['recurring']>[number]) => {
    try { await call('acc_recurring_save', { p_shop: shopId, p_id: r.id, p_category: r.category, p_amount: r.amount, p_day: r.day, p_account: r.account_id, p_note: r.note, p_active: !r.active }); onChange(); }
    catch (x) { setMsg({ ok: false, t: (x as Error).message }); }
  };
  const review = async (e: Expense) => {
    const v = await askText(`راجع «${e.category_name}»: المبلغ ${e.amount}. سيبه فاضي لو صح، أو اكتب المبلغ الصح.`, { ok: 'أكّد' });
    if (v === null) return;
    try { await call('acc_expense_review', { p_expense: e.id, p_amount: Math.round(num(v)) || null }); onChange(); void load(); } catch (x) { setMsg({ ok: false, t: (x as Error).message }); }
  };
  const attach = async (e: Expense, f: File | undefined) => {
    if (!f) return;
    try { await attachExpensePhoto(shopId, e.id, f); setMsg({ ok: true, t: 'صورة الفاتورة اتحفظت.' }); void load(); } catch (x) { setMsg({ ok: false, t: (x as Error).message }); }
  };
  const sum = (list ?? []).reduce((a, e) => a + Number(e.amount), 0);
  const catName = (k: string) => o.categories.find((c) => c.key === k)?.name ?? k;
  return (
    <div className="grid gap-3">
      <section className="card grid gap-2">
        <h3 className="desk-h"><Icon name="plus" size={18} />مصروف جديد</h3>
        <div className="chips">{cats.map((c) => <button key={c.key} className={`chip${cat === c.key ? ' on' : ''}`} onClick={() => setCat(c.key)}>{c.name}</button>)}</div>
        <div className="two-inputs">
          <input className="input num" dir="ltr" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="المبلغ" />
          <AccountPick accounts={o.accounts} value={account} onChange={setAccount} label="اتدفع من" />
        </div>
        <input className="input" maxLength={120} value={note} onChange={(e) => setNote(e.target.value)} placeholder="ملاحظة (اختياري)" />
        <label className="opt-row"><input type="checkbox" checked={monthly} onChange={() => setMonthly(!monthly)} />
          <span><b>بيتكرر كل شهر</b><span className="muted small">زي الإيجار: بينزل لوحده في اليوم ده من كل شهر.</span></span></label>
        {monthly && <label className="field"><span className="small muted">يوم كام في الشهر؟</span>
          <select className="input" value={day} onChange={(e) => setDay(e.target.value)}>{Array.from({ length: 28 }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}</select></label>}
        <button className="btn" disabled={!amount} onClick={add}>سجّل</button>
        {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
      </section>
      {(o.recurring ?? []).length > 0 && (
        <section className="card grid gap-2">
          <h3 className="desk-h"><Icon name="clock" size={18} />مصاريف شهرية</h3>
          {o.recurring!.map((r) => (
            <div key={r.id} className="between"><span>{catName(r.category)} · يوم {r.day}{r.note ? ` · ${r.note}` : ''}</span>
              <span className="row"><b className="num">{fmt(r.amount, d)}</b><button className={`chip${r.active ? ' on' : ''}`} onClick={() => toggleRec(r)}>{r.active ? 'شغّال' : 'واقف'}</button></span></div>
          ))}
        </section>
      )}
      <div className="between"><h3 className="desk-h"><Icon name="receipt" size={18} />مصاريف الشهر ده</h3><b className="num">{fmt(sum, d)}</b></div>
      {!list ? <div className="empty">بنحمّل...</div> : !list.length ? <div className="empty">مفيش مصاريف الشهر ده.</div> : list.map((e) => (
        <div key={e.id} className="qitem">
          <div className="qmain"><b>{e.category_name}{e.note ? ` · ${e.note}` : ''}</b>{e.day}{e.account_name ? ` · ${e.account_name}` : ''}
            {e.review_pending && <button className="chip on" onClick={() => void review(e)}>مستني مراجعتك</button>}
            {e.attachment_url ? <a className="link-btn small" href={e.attachment_url} target="_blank" rel="noopener noreferrer">صورة الفاتورة</a>
              : <label className="link-btn small">ضيف صورة الفاتورة<input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(x) => void attach(e, x.target.files?.[0])} /></label>}</div>
          <b className="num pos-out">{fmt(e.amount, d)}</b>
          <button className="icon-btn" aria-label="الغي" onClick={() => remove(e)}><Icon name="x" size={16} /></button>
        </div>
      ))}
    </div>
  );
}

// ============================================================ الحلاقين
type Statement = { chair_id: string; barber: string; month: string; sales: number; commission: number; commission_pct: number; rates: Record<string, number>;
  salary: number; bonus: number; advances: number; deductions: number; paid: number; due: number;
  moves: { id: string; kind: string; amount: number; note: string; created_at: string; voided_at: string | null }[] };
const MOVE: Record<string, string> = { advance: 'سلفة', deduction: 'خصم', bonus: 'مكافأة', payout: 'قبض' };
function Staff({ shopId, o, d }: { shopId: string; o: Overview; d: number }) {
  const [month, setMonth] = useState(monthNow());
  const [list, setList] = useState<Statement[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<StaffProfile[]>([]);
  const [tips, setTips] = useState<Record<string, number>>({});
  const load = useCallback(() => {
    void call<StaffProfile[]>('acc_staff_profiles', { p_shop: shopId }).then(setProfiles).catch(() => setProfiles([]));
    void call<Record<string, number>>('acc_staff_tips', { p_shop: shopId, p_month: month }).then(setTips).catch(() => setTips({}));
    return call<Statement[]>('acc_staff_list', { p_shop: shopId, p_month: month }).then(setList).catch(() => setList([]));
  }, [shopId, month]);
  useEffect(() => { void load(); }, [load]);
  return (
    <div className="grid gap-3">
      <div className="between"><h3 className="desk-h"><Icon name="users" size={18} />حساب كل حلاق</h3>
        <input className="input num" style={{ width: 150 }} type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label="الشهر" /></div>
      <AdvanceRequests shopId={shopId} accounts={o.accounts.filter((x) => x.active)} onChange={() => void load()} />
      <StaffAttendance shopId={shopId} month={month} />
      {!list ? <div className="empty">بنحسب...</div> : list.map((s) => (
        <section key={s.chair_id} className="card grid gap-2">
          <button className="between acc-staff-head" onClick={() => setOpen(open === s.chair_id ? null : s.chair_id)}>
            <b>{s.barber}{(() => { const st = profiles.find((x) => x.chair_id === s.chair_id)?.status; return st && st !== 'active' ? <span className="muted small"> · {STATUS[st]}</span> : null; })()}</b><span className="num">{Number(s.due) >= 0 ? 'ليه' : 'عليه'} <b>{fmt(Math.abs(Number(s.due)), d)}</b></span></button>
          <div className="small muted">مبيعاته {fmt(s.sales, d)} · عمولة {fmt(s.commission, d)} · مرتب {fmt(s.salary, d)}{Number(s.advances) ? ` · سلف ${fmt(s.advances, d)}` : ''}{Number(s.paid) ? ` · قبض ${fmt(s.paid, d)}` : ''}{tips[s.barber] ? ` · بقشيش ${fmt(tips[s.barber], d)}` : ''}</div>
          {open === s.chair_id && <StaffRecord p={profiles.find((x) => x.chair_id === s.chair_id)} chair={s.chair_id} onChange={load} />}
          {open === s.chair_id && <PayBox s={s} onChange={load} />}
          {open === s.chair_id && <StaffEdit s={s} o={o} d={d} month={month} onChange={load} />}
          {open === s.chair_id && <SlipBox chair={s.chair_id} month={month} accounts={o.accounts.filter((x) => x.active)} onChange={() => void load()} />}
        </section>
      ))}
    </div>
  );
}

function StaffEdit({ s, o, d, month, onChange }: { s: Statement; o: Overview; d: number; month: string; onChange: () => void }) {
  const [salary, setSalary] = useState(String(Number(s.salary)));
  const [rates, setRates] = useState<Record<string, string>>(() => Object.fromEntries(Object.entries(s.rates).map(([k, v]) => [k, String(v)])));
  const [kind, setKind] = useState<'advance' | 'deduction' | 'bonus' | 'payout'>('advance');
  const [amount, setAmount] = useState('');
  const [account, setAccount] = useState(cashId(o));
  const [note, setNote] = useState('');
  const [months, setMonths] = useState('1');   // an advance paid back over this many months (R17.6)
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const saveRates = async () => {
    setMsg(null);
    const r: Record<string, number> = {};
    for (const [k, v] of Object.entries(rates)) if (v !== '') r[k] = num(v);
    try { await call('acc_staff_set', { p_chair: s.chair_id, p_salary: num(salary) || 0, p_rates: r }); setMsg({ ok: true, t: 'اتحفظ.' }); onChange(); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const move = async () => {
    setMsg(null);
    try {
      if (kind === 'advance' && Number(months) > 1) await call('acc_staff_advance_plan', { p_chair: s.chair_id, p_amount: num(amount), p_months: Number(months), p_account: account, p_note: note });
      else await call('acc_staff_move', { p_chair: s.chair_id, p_kind: kind, p_amount: num(amount), p_month: month, p_account: kind === 'advance' || kind === 'payout' ? account : null, p_note: note });
      setAmount(''); setNote(''); setMonths('1'); onChange();
    }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const voidMove = async (id: string) => {
    if (!(await askConfirm('تلغي الحركة دي؟'))) return;
    try { await call('acc_staff_move_void', { p_move: id }); onChange(); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  return (
    <div className="grid gap-2 acc-staff">
      <div className="two-inputs">
        <label className="field"><span className="small muted">المرتب الشهري</span><input className="input num" dir="ltr" inputMode="decimal" value={salary} onChange={(e) => setSalary(e.target.value)} /></label>
        <label className="field"><span className="small muted">عمولته العادية</span><input className="input num" dir="ltr" value={`${s.commission_pct}%`} disabled /></label>
      </div>
      <span className="muted small">نسبة مختلفة لخدمة معيّنة (سيبها فاضية = العادية). النسبة العادية بتتغيّر من «الفريق».</span>
      <ServiceRates rates={rates} setRates={setRates} />
      <button className="btn sm" onClick={saveRates}>احفظ المرتب والنسب</button>
      <hr />
      <div className="chips">{(['advance', 'payout', 'bonus', 'deduction'] as const).map((k) => <button key={k} className={`chip${kind === k ? ' on' : ''}`} onClick={() => setKind(k)}>{MOVE[k]}</button>)}</div>
      <div className="two-inputs">
        <input className="input num" dir="ltr" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="المبلغ" />
        {(kind === 'advance' || kind === 'payout') ? <AccountPick accounts={o.accounts} value={account} onChange={setAccount} /> : <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="السبب" />}
      </div>
      {kind === 'advance' && <label className="between small"><span>تتقسط على كام شهر</span>
        <select className="input" style={{ maxWidth: 110 }} value={months} onChange={(e) => setMonths(e.target.value)}>{[1, 2, 3, 4, 6, 9, 12].map((m) => <option key={m} value={m}>{m === 1 ? 'مرة واحدة' : `${m} شهور`}</option>)}</select></label>}
      <button className="btn sm" disabled={!amount} onClick={move}>سجّل {MOVE[kind]}</button>
      {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
      {s.moves.map((m) => (
        <div key={m.id} className={`between small${m.voided_at ? ' voided' : ''}`}><span>{MOVE[m.kind]} · {fmtTime(m.created_at)}{m.note ? ` · ${m.note}` : ''}</span>
          <span className="row"><b className="num">{m.voided_at ? 'ملغية' : fmt(m.amount, d)}</b>{!m.voided_at && <button className="icon-btn" aria-label="الغي" onClick={() => voidMove(m.id)}><Icon name="x" size={14} /></button>}</span></div>
      ))}
    </div>
  );
}

type Pay = { pay_type: string; cycle: string; salary: number; daily: number; weekly: number; per_service: number; service_pct: number | null;
  product_pct: number; drink_pct: number; after_discount: boolean; tiers: { from: number; pct: number }[]; from_month: string };
const PAY_TYPES: [string, string][] = [['fixed_pct', 'مرتب + نسبة'], ['monthly', 'مرتب ثابت'], ['pct', 'نسبة بس'], ['daily', 'باليوم'], ['weekly', 'بالأسبوع'], ['per_service', 'بالخدمة']];

/** «طريقة القبض» (R17.3, R17.4): from a month on; a raise never changes a month already worked. */
function PayBox({ s, onChange }: { s: Statement & { pay?: Pay | null; days_worked?: number; services_done?: number }; onChange: () => void }) {
  const p = s.pay;
  const [f, setF] = useState({
    pay_type: p?.pay_type ?? 'fixed_pct', cycle: p?.cycle ?? 'month', salary: String(p?.salary ?? s.salary ?? 0), daily: String(p?.daily ?? 0),
    weekly: String(p?.weekly ?? 0), per_service: String(p?.per_service ?? 0), service_pct: p?.service_pct != null ? String(p.service_pct) : '',
    product_pct: String(p?.product_pct ?? 0), drink_pct: String(p?.drink_pct ?? 0), after_discount: p?.after_discount ?? true,
    tiers: (p?.tiers ?? []).map((t) => `${t.from}:${t.pct}`).join(' '), from: monthNow(),
  });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const save = async () => {
    setMsg(null);
    const tiers = f.tiers.trim() ? f.tiers.trim().split(/\s+/).map((x) => { const [a, b] = x.split(':'); return { from: Number(a), pct: Number(b) }; }) : [];
    try {
      await call('acc_staff_pay_set', { p_chair: s.chair_id, p_from_month: f.from, p_pay: {
        pay_type: f.pay_type, cycle: f.cycle, salary: num(f.salary) || 0, daily: num(f.daily) || 0, weekly: num(f.weekly) || 0, per_service: num(f.per_service) || 0,
        service_pct: f.service_pct === '' ? null : num(f.service_pct), product_pct: num(f.product_pct) || 0, drink_pct: num(f.drink_pct) || 0,
        after_discount: f.after_discount, tiers } });
      setMsg({ ok: true, t: `اتحفظ من شهر ${f.from}.` }); onChange();
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const input = (k: keyof typeof f, label: string) => (
    <label className="field"><span className="small muted">{label}</span><input className="input num" dir="ltr" inputMode="decimal" value={String(f[k])} onChange={set(k)} /></label>);
  const t = f.pay_type;
  return (
    <div className="grid gap-2">
      <b className="small">طريقة القبض{s.days_worked != null ? ` · اشتغل ${s.days_worked} يوم` : ''}{s.services_done ? ` · ${s.services_done} خدمة` : ''}</b>
      <div className="chips">{PAY_TYPES.map(([k, l]) => <button key={k} type="button" className={`chip${t === k ? ' on' : ''}`} onClick={() => setF({ ...f, pay_type: k })}>{l}</button>)}</div>
      <div className="two-inputs">
        {(t === 'monthly' || t === 'fixed_pct') && input('salary', 'المرتب الشهري')}
        {t === 'daily' && input('daily', 'اليومية')}
        {t === 'weekly' && input('weekly', 'الأسبوعية')}
        {t === 'per_service' && input('per_service', 'لكل خدمة (جنيه)')}
        {(t === 'pct' || t === 'fixed_pct') && input('service_pct', 'نسبة الخدمات % (فاضي = العادية)')}
      </div>
      {(t === 'pct' || t === 'fixed_pct') && (
        <>
          <div className="two-inputs">{input('product_pct', 'نسبة المنتجات %')}{input('drink_pct', 'نسبة المشروبات %')}</div>
          <label className="field"><span className="small muted">شرايح (المبيعات:النسبة، مثلاً 0:30 10000:40)</span>
            <input className="input" dir="ltr" value={f.tiers} onChange={set('tiers')} placeholder="0:30 10000:40" /></label>
          <label className="opt-row"><input type="checkbox" checked={f.after_discount} onChange={() => setF({ ...f, after_discount: !f.after_discount })} />
            <span><b>النسبة بعد الخصم</b><span className="muted small">لو شلتها، النسبة بتتحسب على السعر قبل الخصم.</span></span></label>
        </>
      )}
      <div className="two-inputs">
        <label className="field"><span className="small muted">بيقبض كل</span>
          <select className="input" value={f.cycle} onChange={(e) => setF({ ...f, cycle: e.target.value })}><option value="month">شهر</option><option value="week">أسبوع</option></select></label>
        <label className="field"><span className="small muted">يبدأ من شهر</span><input className="input num" type="month" min={monthNow()} value={f.from} onChange={(e) => e.target.value && setF({ ...f, from: e.target.value })} /></label>
      </div>
      <button className="btn sm ghost" onClick={() => void save()}>احفظ طريقة القبض</button>
      {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
      <hr />
    </div>
  );
}

type StaffProfile = { chair_id: string; barber: string; linked: boolean; phone: string | null; job: string; hire_date: string | null;
  code: string | null; photo_url: string | null; status: 'active' | 'leave' | 'stopped' | 'left'; status_since: string | null };
const STATUS: Record<string, string> = { active: 'شغّال', leave: 'إجازة', stopped: 'موقوف', left: 'ساب الشغل' };

/** «بيانات الحلاق» (R17.1): phone, job, hire date, staff code and status. No documents. */
function StaffRecord({ p, chair, onChange }: { p?: StaffProfile; chair: string; onChange: () => void }) {
  const [f, setF] = useState({ phone: p?.phone ?? '', job: p?.job ?? '', hire: p?.hire_date ?? '', code: p?.code ?? '', status: p?.status ?? 'active' });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const save = async () => {
    setMsg(null);
    try { await call('acc_staff_profile_set', { p_chair: chair, p_phone: f.phone || null, p_job: f.job, p_hire: f.hire || null, p_code: f.code || null, p_photo: p?.photo_url ?? null, p_status: f.status }); setMsg({ ok: true, t: 'اتحفظ.' }); onChange(); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  return (
    <div className="grid gap-2">
      <div className="two-inputs">
        <input className="input num" dir="ltr" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: onlyPhone(e.target.value) })} placeholder="الموبايل" aria-label="الموبايل" />
        <input className="input" maxLength={40} value={f.job} onChange={(e) => setF({ ...f, job: e.target.value })} placeholder="الشغلانة (حلاق، كاشير…)" aria-label="الشغلانة" />
      </div>
      <div className="two-inputs">
        <label className="field"><span className="small muted">اتعيّن يوم</span><input className="input num" type="date" value={f.hire} max={cairoDay()} onChange={(e) => setF({ ...f, hire: e.target.value })} /></label>
        <label className="field"><span className="small muted">كود الموظف</span><input className="input" dir="ltr" maxLength={12} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.replace(/[^A-Za-z0-9-]/g, '') })} /></label>
      </div>
      <div className="chips" role="radiogroup" aria-label="الحالة">
        {(['active', 'leave', 'stopped', 'left'] as const).map((k) => <button key={k} type="button" role="radio" aria-checked={f.status === k} className={`chip${f.status === k ? ' on' : ''}`} onClick={() => setF({ ...f, status: k })}>{STATUS[k]}</button>)}
      </div>
      {p?.status_since && <span className="small muted">الحالة من {p.status_since}</span>}
      <button className="btn sm ghost" onClick={() => void save()}>احفظ بيانات الحلاق</button>
      {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
      <hr />
    </div>
  );
}

/** Commission per service: the shop's offered services, each with an optional %. */
function ServiceRates({ rates, setRates }: { rates: Record<string, string>; setRates: (f: (r: Record<string, string>) => Record<string, string>) => void }) {
  const [list, setList] = useState<{ key: string; name: string; offered: boolean }[]>([]);
  const shopId = useShopId();
  useEffect(() => { if (shopId) void call<{ key: string; name: string; offered: boolean }[]>('shop_service_list', { p_shop: shopId }).then((l) => setList(l.filter((x) => x.offered))).catch(() => {}); }, [shopId]);
  return (
    <div className="acc-rates">
      {list.map((x) => (
        <label key={x.key} className="price-row"><span>{x.name}</span>
          <input className="input num" dir="ltr" inputMode="numeric" placeholder="—" value={rates[x.key] ?? ''} onChange={(e) => { const v = onlyDigits(e.target.value, 3); setRates((r) => ({ ...r, [x.key]: v })); }} /></label>
      ))}
    </div>
  );
}
// the shop id for nested pieces
const ShopCtx = createContext('');
const useShopId = () => useContext(ShopCtx);

// ============================================================ الموردين
type Supplier = { id: string; name: string; phone: string | null; note: string; active: boolean; due: number;
  purchases: PurchaseRow[]; orders?: Order[];
  payments: { id: string; at: string; amount: number; note: string; voided_at: string | null }[] };
function Suppliers({ shopId, o, d, onChange }: { shopId: string; o: Overview; d: number; onChange: () => void }) {
  const [list, setList] = useState<Supplier[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(() => call<Supplier[]>('acc_suppliers_list', { p_shop: shopId }).then(setList).catch(() => setList([])), [shopId]);
  useEffect(() => { void load(); }, [load]);
  const add = async () => {
    setMsg(null);
    try { const id = await call<string>('acc_supplier_save', { p_shop: shopId, p_id: null, p_name: name, p_phone: phone || null }); setName(''); setPhone(''); setOpen(id); void load(); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const totalDue = (list ?? []).reduce((a, s) => a + Math.max(0, Number(s.due)), 0);
  return (
    <div className="grid gap-3">
      <div className="kpi"><Icon name="store" size={20} /><b className="num">{fmt(totalDue, d)}</b><span>عليك للموردين</span></div>
      <section className="card grid gap-2">
        <h3 className="desk-h"><Icon name="plus" size={18} />مورد جديد</h3>
        <div className="two-inputs">
          <input className="input" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} placeholder="اسم المورد" />
          <input className="input num" dir="ltr" inputMode="tel" value={phone} onChange={(e) => setPhone(onlyPhone(e.target.value, 16))} placeholder="01xxxxxxxxx (اختياري)" />
        </div>
        <button className="btn sm" disabled={name.trim().length < 2} onClick={add}>ضيف</button>
        {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
      </section>
      {!list ? <div className="empty">بنحمّل...</div> : list.map((s) => (
        <section key={s.id} className="card grid gap-2">
          <button className="between acc-staff-head" onClick={() => setOpen(open === s.id ? null : s.id)}><b>{s.name}</b>
            <span className={`num ${Number(s.due) > 0 ? 'pos-out' : ''}`}>{Number(s.due) > 0 ? 'عليك' : Number(s.due) < 0 ? 'ليك' : 'خالص'} <b>{fmt(Math.abs(Number(s.due)), d)}</b></span></button>
          {open === s.id && <SupplierBox s={s} o={o} d={d} onChange={() => { void load(); onChange(); }} />}
        </section>
      ))}
    </div>
  );
}

function SupplierBox({ s, o, d, onChange }: { s: Supplier; o: Overview; d: number; onChange: () => void }) {
  const shopId = useShopId();
  const { items } = useItems(shopId);
  const [lines, setLines] = useState<{ item_id: string; qty: string; cost: string; exp?: string }[]>([]);
  const [paid, setPaid] = useState('');
  const [ship, setShip] = useState('');
  const [request, setRequest] = useState(() => crypto.randomUUID());
  const [pay, setPay] = useState('');
  const [account, setAccount] = useState(cashId(o));
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const products = (items ?? []).filter((i) => i.active);
  const buy = async () => {
    setMsg(null);
    try {
      await call('acc_purchase_receive', { p_supplier: s.id, p_lines: lines.filter((l) => l.item_id && l.qty).map((l) => ({ item_id: l.item_id, qty: Number(l.qty), cost: num(l.cost) || 0, expires_on: l.exp || null })),
        p_shipping: num(ship) || 0, p_paid: num(paid) || 0, p_account: account, p_note: '', p_day: null, p_request: request });
      setLines([]); setPaid(''); setShip(''); setRequest(crypto.randomUUID()); setMsg({ ok: true, t: 'اتسجلت الفاتورة والمخزون زاد.' }); onChange();
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const order = async () => {
    setMsg(null);
    try {
      await call('acc_po_create', { p_supplier: s.id, p_lines: lines.filter((l) => l.item_id && l.qty).map((l) => ({ item_id: l.item_id, qty: Number(l.qty), cost: num(l.cost) || 0 })),
        p_note: '', p_request: request });
      setLines([]); setShip(''); setRequest(crypto.randomUUID()); setMsg({ ok: true, t: 'الطلبية اتسجلت. سجّل الاستلام لما توصل.' }); onChange();
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const payNow = async () => {
    setMsg(null);
    try { await call('acc_supplier_pay', { p_supplier: s.id, p_amount: num(pay), p_account: account }); setPay(''); onChange(); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const voidBuy = async (id: string) => {
    if (!(await askConfirm('تلغي فاتورة الشراء؟ الكمية هتنقص من المخزون.'))) return;
    try { await call('acc_purchase_void', { p_purchase: id }); onChange(); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const tot = lines.reduce((a, l) => a + (Number(l.qty) || 0) * (num(l.cost) || 0), 0) + (num(ship) || 0);
  return (
    <div className="grid gap-2">
      {s.phone && <a className="btn sm ghost" style={{ justifySelf: 'start' }} href={`tel:${s.phone}`}><Icon name="phone" size={16} /><span className="num" dir="ltr">{s.phone}</span></a>}
      <b className="small">فاتورة شراء</b>
      {!products.length && <span className="muted small">ضيف المنتجات الأول من «المنتجات» عشان تشتريها.</span>}
      {lines.map((l, i) => (
        <div key={i} className="acc-buy-row">
          <select className="input" value={l.item_id} onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, item_id: e.target.value, cost: y.cost || String(products.find((p) => p.id === e.target.value)?.cost ?? '') } : y)))}>
            <option value="">اختار صنف</option>{products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
          <input className="input num" dir="ltr" inputMode="numeric" placeholder="الكمية" value={l.qty} onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, qty: onlyDigits(e.target.value, 5) } : y)))} />
          <input className="input num" dir="ltr" inputMode="decimal" placeholder="سعر الواحدة" value={l.cost} onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, cost: e.target.value } : y)))} />
          <button className="icon-btn" aria-label="شيل" onClick={() => setLines((x) => x.filter((_, j) => j !== i))}><Icon name="x" size={16} /></button>
          {products.find((p) => p.id === l.item_id)?.track_stock && <label className="small" style={{ gridColumn: '1 / -1' }}>تاريخ الصلاحية (اختياري)
            <input className="input" type="date" value={l.exp ?? ''} onChange={(e) => setLines((x) => x.map((y, j) => (j === i ? { ...y, exp: e.target.value } : y)))} /></label>}
        </div>
      ))}
      {products.length > 0 && <button className="btn sm ghost" style={{ justifySelf: 'start' }} onClick={() => setLines((x) => [...x, { item_id: '', qty: '', cost: '' }])}><Icon name="plus" size={16} />صنف</button>}
      {lines.length > 0 && (
        <>
          <label className="grid gap-1 small">مصاريف الشحن (بتتوزّع على تكلفة الأصناف)
            <input className="input num" dir="ltr" inputMode="decimal" value={ship} onChange={(e) => setShip(e.target.value)} placeholder="0" /></label>
          <div className="between"><span>الإجمالي</span><b className="num">{fmt(tot, d)}</b></div>
          <div className="two-inputs">
            <input className="input num" dir="ltr" inputMode="decimal" value={paid} onChange={(e) => setPaid(e.target.value)} placeholder="دفعت منها كام دلوقتي؟" />
            <AccountPick accounts={o.accounts} value={account} onChange={setAccount} />
          </div>
          <div className="chips"><button className="btn sm" onClick={buy}>سجّل فاتورة الشراء</button>
            <button className="btn sm ghost" onClick={order}>اطلبها من المورد (لسه موصلتش)</button></div>
        </>
      )}
      <hr />
      <div className="two-inputs">
        <input className="input num" dir="ltr" inputMode="decimal" value={pay} onChange={(e) => setPay(e.target.value)} placeholder="ادفع للمورد" />
        <button className="btn sm" disabled={!pay} onClick={payNow}>ادفع</button>
      </div>
      {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
      {(s.orders ?? []).map((po) => <OrderBox key={po.id} o={po} onChange={onChange} />)}
      {s.purchases.map((p) => (
        <div key={p.id} className="grid gap-1">
          <div className={`between small${p.voided_at ? ' voided' : ''}`}><span>شراء {p.day} · {p.lines.map((l) => `${l.name} ×${l.qty}`).join('، ')}</span>
            <span className="row"><b className="num">{p.voided_at ? 'ملغية' : fmt(p.total, d)}</b>{!p.voided_at && !Number(p.returned) && <button className="icon-btn" aria-label="الغي" onClick={() => voidBuy(p.id)}><Icon name="x" size={14} /></button>}</span></div>
          <PurchaseTools shopId={shopId} p={p} onChange={onChange} />
        </div>
      ))}
      <SupplierStatement supplierId={s.id} />
      {s.payments.map((p) => <div key={p.id} className={`between small${p.voided_at ? ' voided' : ''}`}><span>دفعة {fmtTime(p.at)}</span><b className="num pos-in">{fmt(p.amount, d)}</b></div>)}
    </div>
  );
}

// ============================================================ التقارير
type Report = {
  pnl: { income: number; expenses: number; staff: number; purchases: number; profit: number;
    by_day: { day: string; income: number; expenses: number; staff: number; purchases: number; profit: number }[];
    by_month: { month: string; income: number; expenses: number; staff: number; purchases: number; profit: number }[] };
  cashflow: { id: string; name: string; opening: number; in: number; out: number; closing: number }[];
  expenses_by_category: { name: string; amount: number }[];
  top_customers: { name: string; phone: string | null; visits: number; spent: number }[];
  by_barber: { barber: string; invoices: number; total: number }[];
  sales: { top_services: { name: string; n: number; amount: number }[]; top_products: { name: string; n: number; amount: number }[] };
  summary?: Summary;
};
/**
 * The owner's money cards in the one «التقارير» screen (SalesReport.tsx), for the range it picked:
 * profit and loss (CSV, print), each account's movement, expenses by type, best customers, and every branch
 * for «محل كبير». Cards hidden in «إعدادات الحسابات» stay hidden. Nothing for a barber who isn't the owner.
 */
export function AccReportCards({ shopId, from, to, yearly }: { shopId: string; from: string; to: string; yearly: boolean }) {
  const [o, setO] = useState<Overview | null>(null);
  const [r, setR] = useState<Report | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { void call<Overview>('acc_overview', { p_shop: shopId }).then(setO).catch(() => setO(null)); }, [shopId]);
  useEffect(() => {
    if (!o?.owner) return;
    setR(null); setErr(null);
    void call<Report>('acc_report', { p_shop: shopId, p_from: from, p_to: to }).then(setR).catch((e) => setErr((e as Error).message));
  }, [shopId, from, to, o?.owner]);
  if (!o?.owner) return null;
  const d = o.settings.decimals;
  const hide = new Set(o.settings.hide_cards);
  const csvPnl = () => r && downloadCsv(`ehlaqly-pnl-${from}-${to}.csv`, toCsv(r.pnl.by_day, [{ key: 'day', label: 'اليوم' }, { key: 'income', label: 'المبيعات' }, { key: 'expenses', label: 'المصاريف' }, { key: 'staff', label: 'الحلاقين' }, { key: 'purchases', label: 'المشتريات' }, { key: 'profit', label: 'الربح' }]));
  const pnlCols = [{ key: 'day', label: 'اليوم' }, { key: 'income', label: 'المبيعات' }, { key: 'expenses', label: 'المصاريف' }, { key: 'staff', label: 'الحلاقين' }, { key: 'purchases', label: 'المشتريات' }, { key: 'profit', label: 'الربح' }];
  if (err) return <p className="err">{err}</p>;
  if (!r) return <div className="empty">بنحسب الربح...</div>;
  return (
    <>
      {r.summary && <SummaryCard s={r.summary} d={d} />}
      {!hide.has('pnl') && (
        <section className="card grid gap-2">
          <div className="between"><h3 className="desk-h"><Icon name="chart" size={18} />الربح والخسارة</h3>
            <span className="row no-print"><button className="btn sm ghost" onClick={csvPnl}>CSV</button><button className="btn sm ghost" onClick={() => downloadXls(`ehlaqly-pnl-${from}-${to}`, r.pnl.by_day, pnlCols)}>Excel</button><button className="btn sm ghost" onClick={() => window.print()} aria-label="اطبع"><Icon name="print" size={16} /></button></span></div>
          <div className="between"><span>المبيعات</span><b className="num pos-in">{fmt(r.pnl.income, d)}</b></div>
          <div className="between"><span>المصاريف</span><span className="num pos-out">- {fmt(r.pnl.expenses, d)}</span></div>
          <div className="between"><span>الحلاقين (قبض وسلف)</span><span className="num pos-out">- {fmt(r.pnl.staff, d)}</span></div>
          <div className="between"><span>المشتريات</span><span className="num pos-out">- {fmt(r.pnl.purchases, d)}</span></div>
          <hr />
          <div className="between receipt-total"><b>الربح</b><b className={`num ${Number(r.pnl.profit) < 0 ? 'pos-out' : ''}`}>{fmt(r.pnl.profit, d)}</b></div>
          <span className="muted small">محسوب من الفواتير والمصاريف المتسجلة في «الحسابات». الحجز اللي خلص من غير فاتورة بيتحسب في الدخل فوق بس.</span>
          {yearly && r.pnl.by_month.map((m) => <div key={m.month} className="between small"><span>{m.month}</span><span className="num">{fmt(m.income, d)} − {fmt(Number(m.expenses) + Number(m.staff) + Number(m.purchases), d)} = <b>{fmt(m.profit, d)}</b></span></div>)}
        </section>
      )}
      {!hide.has('cashflow') && (
        <section className="card grid gap-2">
          <h3 className="desk-h"><Icon name="wallet" size={18} />حركة كل حساب</h3>
          {r.cashflow.map((c) => <div key={c.id} className="between small"><span>{c.name}</span><span className="num">{fmt(c.opening, d)} + {fmt(c.in, d)} − {fmt(c.out, d)} = <b>{fmt(c.closing, d)}</b></span></div>)}
        </section>
      )}
      {!hide.has('expenses') && r.expenses_by_category.length > 0 && (
        <section className="card grid gap-2"><h3 className="desk-h"><Icon name="receipt" size={18} />المصاريف حسب النوع</h3>
          {r.expenses_by_category.map((e) => <div key={e.name} className="between"><span>{e.name}</span><b className="num">{fmt(e.amount, d)}</b></div>)}</section>
      )}
      {!hide.has('customers') && r.top_customers.length > 0 && (
        <section className="card grid gap-2"><div className="between"><h3 className="desk-h"><Icon name="heart" size={18} />أحسن الزباين</h3>
          <button className="btn sm ghost no-print" onClick={() => downloadCsv(`ehlaqly-customers-${from}.csv`, toCsv(r.top_customers, [{ key: 'name', label: 'الاسم' }, { key: 'phone', label: 'الموبايل' }, { key: 'visits', label: 'الزيارات' }, { key: 'spent', label: 'صرف' }]))}>CSV</button></div>
          {r.top_customers.map((c, i) => <div key={i} className="between"><span>{c.name || 'زبون'} <span className="muted small">· {fmt(c.visits)} زيارة</span></span><b className="num">{fmt(c.spent, d)}</b></div>)}</section>
      )}
      {o.tier === 1 && <Consolidated from={from} to={to} d={d} />}
    </>
  );
}

/** «محل كبير»: every branch side by side and the total. */
function Consolidated({ from, to, d }: { from: string; to: string; d: number }) {
  const [c, setC] = useState<{ shops: { id: string; name: string; pnl: { income: number; profit: number } }[]; income: number; expenses: number; profit: number } | null>(null);
  useEffect(() => { void call<typeof c>('acc_consolidated', { p_from: from, p_to: to }).then(setC).catch(() => setC(null)); }, [from, to]);
  if (!c || c.shops.length < 2) return null;
  return (
    <section className="card grid gap-2"><h3 className="desk-h"><Icon name="store" size={18} />كل الفروع</h3>
      {c.shops.map((s) => <div key={s.id} className="between"><span>{s.name}</span><span className="num small">{fmt(s.pnl.income, d)} · ربح <b>{fmt(s.pnl.profit, d)}</b></span></div>)}
      <hr /><div className="between receipt-total"><b>الإجمالي</b><span className="num">{fmt(c.income, d)} · ربح <b>{fmt(c.profit, d)}</b></span></div></section>
  );
}

// ============================================================ الإعدادات
function AccSettingsBox({ shopId, o, onChange }: { shopId: string; o: Overview; onChange: () => void }) {
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const [accName, setAccName] = useState('');
  const [accKind, setAccKind] = useState('custom');
  const [opening, setOpening] = useState('');
  const [catName, setCatName] = useState('');
  const chain = o.tier === 1;
  const [st, setSt] = useState<AccSettings>(o.settings);
  const run = async (fn: () => Promise<unknown>, ok = 'اتحفظ.') => { setMsg(null); try { await fn(); setMsg({ ok: true, t: ok }); onChange(); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } };
  // the owner's cards in «التقارير» (AccReportCards); each barber and the services now show there for everyone
  const CARDS: [string, string][] = [['pnl', 'الربح والخسارة'], ['cashflow', 'حركة الحسابات'], ['expenses', 'المصاريف'], ['customers', 'الزباين']];
  return (
    <div className="grid gap-3">
      {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
      <section className="card grid gap-2">
        <h3 className="desk-h"><Icon name="wallet" size={18} />الحسابات (الخزنة والمحافظ)</h3>
        {o.accounts.map((a: Account) => (
          <div key={a.id} className="between"><span>{a.name} <span className="muted small">· {KIND_NAME[a.kind]}{a.pay_method ? ` · بيستقبل ${payLabel(a.pay_method)}` : ''}</span></span>
            <button className={`chip${a.active ? ' on' : ''}`} onClick={() => run(() => call('acc_account_save', { p_shop: shopId, p_id: a.id, p_name: a.name, p_kind: a.kind, p_active: !a.active }))}>{a.active ? 'شغّال' : 'واقف'}</button></div>
        ))}
        <div className="two-inputs">
          <input className="input" maxLength={40} value={accName} onChange={(e) => setAccName(e.target.value)} placeholder="حساب جديد (مثلاً: خزنة البيت)" />
          <select className="input" value={accKind} onChange={(e) => setAccKind(e.target.value)}>{Object.entries(KIND_NAME).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </div>
        <input className="input num" dir="ltr" inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} placeholder="الرصيد اللي فيه دلوقتي (اختياري)" />
        <button className="btn sm" disabled={accName.trim().length < 2} onClick={() => run(() => call('acc_account_save', { p_shop: shopId, p_id: null, p_name: accName, p_kind: accKind, p_active: true, p_opening: num(opening) || 0 }).then(() => { setAccName(''); setOpening(''); }))}>ضيف حساب</button>
      </section>
      <section className="card grid gap-2">
        <h3 className="desk-h"><Icon name="receipt" size={18} />أنواع المصاريف</h3>
        <div className="chips">{o.categories.map((c) => (
          <button key={c.key} className={`chip${c.active ? ' on' : ''}`} onClick={() => run(() => call('acc_category_save', { p_shop: shopId, p_key: c.key, p_name: c.name, p_active: !c.active }))}>{c.name}</button>))}</div>
        <span className="muted small">دوس على النوع عشان توقفه أو تشغّله.</span>
        <div className="two-inputs">
          <input className="input" maxLength={30} value={catName} onChange={(e) => setCatName(e.target.value)} placeholder="نوع جديد (مثلاً: إعلانات)" />
          <button className="btn sm" disabled={catName.trim().length < 2} onClick={() => run(() => call('acc_category_save', { p_shop: shopId, p_key: null, p_name: catName }).then(() => setCatName('')))}>ضيف</button>
        </div>
      </section>
      <section className="card grid gap-2">
        <h3 className="desk-h"><Icon name="sliders" size={18} />الفاتورة والتقارير {chain ? '' : '· باقة «بيزنس»'}</h3>
        <fieldset disabled={!chain} className="grid gap-2 acc-fieldset">
          <div className="two-inputs">
            <label className="field"><span className="small muted">رسوم خدمة %</span><input className="input num" dir="ltr" inputMode="decimal" value={String(st.service_pct)} onChange={(e) => setSt({ ...st, service_pct: num(e.target.value) || 0 })} /></label>
          </div>
          <span className="muted small">صفر = مقفولة. لو حطيت نسبة، الكاشير بيضيفها لوحده على الفاتورة.</span>
          <label className="field"><span className="small muted">سطر أول الفاتورة</span><input className="input" maxLength={120} value={st.receipt_header} onChange={(e) => setSt({ ...st, receipt_header: e.target.value })} placeholder="مثلاً: سجل تجاري 12345" /></label>
          <label className="field"><span className="small muted">الكسور في الأرقام</span>
            <select className="input" value={st.decimals} onChange={(e) => setSt({ ...st, decimals: Number(e.target.value) })}><option value={0}>من غير كسور</option><option value={1}>رقم واحد</option><option value={2}>رقمين (قروش)</option></select></label>
          <span className="small muted">الكروت اللي تظهر في التقارير:</span>
          <div className="chips">{CARDS.map(([k, l]) => { const on = !st.hide_cards.includes(k); return (
            <button key={k} type="button" className={`chip${on ? ' on' : ''}`} onClick={() => setSt({ ...st, hide_cards: on ? [...st.hide_cards, k] : st.hide_cards.filter((x) => x !== k) })}>{l}</button>); })}</div>
          <button className="btn sm" onClick={() => run(() => call('acc_settings_set', { p_shop: shopId, p_tax: 0,   /* no taxes for now: these aren't tax invoices (owner's master plan, C-14) */ p_service: st.service_pct, p_decimals: st.decimals, p_header: st.receipt_header, p_hide_cards: st.hide_cards }))}>احفظ</button>
        </fieldset>
      </section>
      <ReceiptLookBox shopId={shopId} />
      <DiscountBox shopId={shopId} />
      <PeriodsBox shopId={shopId} />
    </div>
  );
}
