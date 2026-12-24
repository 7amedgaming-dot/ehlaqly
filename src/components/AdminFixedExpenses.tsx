'use client';
import { uiLocale } from '@/lib/i18n';
import { useT } from '@/lib/prefs-context';
import { useEffect, useRef, useState } from 'react';
import Icon from '@/components/Icon';
import { call, callOr } from '@/lib/sb';
import { latinDigits } from '@/lib/format';
import { askText } from '@/components/Dialogs';
import { treasuryName, type Ledger } from '@/components/AdminTreasuries';

export const CAT: Record<string, string> = { hosting: 'استضافة', messaging: 'واتساب ورسايل', ads: 'إعلانات', domain: 'دومين', tools: 'أدوات', salaries: 'مرتبات', other: 'تاني' };
// Mirror the server's positive amount bounds without rounding or silently stripping a minus sign.
export const validExpense = (value: string) => /^\d{1,9}(?:\.\d{1,2})?$/.test(value) && Number(value) > 0 && Number(value) <= 100000000;

// amount: what that month owes; it differs from the schedule's when the schedule changed after the month was due
type Month = { period: string; due: string; status: 'paid' | 'skipped' | 'overdue' | 'due_soon' | 'upcoming'; amount?: number; expense_id: string | null;
  paid_amount: number | null; paid_day: string | null; skip_reason: string | null };
type Schedule = { id: string; name: string; category: string; amount: number; treasury: string | null; due_day: number;
  starts_on: string; remind_days: number; active: boolean; months: Month[] };
export type Fixed = { today: string; monthly_total: number; fixed_paid: number; oneoff_paid: number;
  unpaid: { overdue: number; overdue_amount: number; due_soon: number; due_soon_amount: number }; schedules: Schedule[] };
type Treasury = NonNullable<Ledger['treasuries']>[number];

const STATUS: Record<Month['status'], { label: string; tone: string }> = {
  paid: { label: 'اتدفع', tone: 'ok' }, skipped: { label: 'اتعدّى', tone: 'off' }, overdue: { label: 'متأخر', tone: 'warn' },
  due_soon: { label: 'مستحق قريب', tone: 'busy' }, upcoming: { label: 'جاي', tone: 'app' },
};
const n = (x: number | string) => Number(x).toLocaleString(uiLocale(), { maximumFractionDigits: 2 });
const thisMonth = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }).slice(0, 7);
const EMPTY = { id: '', name: '', category: 'hosting', amount: '', treasury: '', due_day: '1', starts_on: thisMonth(), remind_days: '3' };

/**
 * Fixed monthly expenses (A4-05c): schedules, what each month owes, and «record the payment». A due month is only a
 * commitment; the expense and its ledger entry exist only once someone records the payment.
 */
export default function AdminFixedExpenses({ from, to, revision, treasuries, onChange }: {
  from: string; to: string; revision: number; treasuries: Treasury[]; onChange: () => void;
}) {
  const t = useT();
  const [data, setData] = useState<Fixed | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  const [f, setF] = useState(EMPTY);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [note, setNote] = useState<string | null>(null);
  // one request id per draft or per month's payment: a retry after a lost reply never makes a second row
  const requests = useRef(new Map<string, string>());
  const requestFor = (key: string) => {
    if (!requests.current.has(key)) requests.current.set(key, crypto.randomUUID());
    return requests.current.get(key)!;
  };
  useEffect(() => {
    let active = true;
    // null: the server has no schedules yet (before the migration); the one-off form still works
    void callOr<Fixed | null>('admin_expense_schedules', { p_from: from, p_to: to }, async () => null)
      // anything but the expected object (an old server, a stub) hides the panel instead of breaking the books page
      .then((value) => { if (active) { setData(value && Array.isArray(value.schedules) && value.unpaid ? value : null); setErr(null); } })
      .catch((e) => { if (active) setErr((e as Error).message); });
    return () => { active = false; };
  }, [from, to, revision]);
  const run = async (job: () => Promise<unknown>, done: string) => {
    if (busyRef.current) return false;
    busyRef.current = true; setBusy(true); setErr(null); setNote(null);
    try { await job(); setNote(t(done)); onChange(); return true; }
    catch (e) { setErr((e as Error).message); return false; }
    finally { busyRef.current = false; setBusy(false); }
  };
  const day = Number(f.due_day); const remind = Number(f.remind_days);
  const formOk = f.name.trim().length >= 2 && validExpense(f.amount) && Number.isInteger(day) && day >= 1 && day <= 31
    && /^\d{4}-\d{2}$/.test(f.starts_on) && Number.isInteger(remind) && remind >= 0 && remind <= 15;
  const save = async () => {
    if (!formOk) return;
    const key = 'save:' + JSON.stringify(f);
    const ok = await run(() => call('admin_expense_schedule_save', {
      p_id: f.id || null, p_name: f.name.trim(), p_category: f.category, p_amount: Number(f.amount), p_treasury: f.treasury || null,
      p_due_day: day, p_starts_on: f.starts_on + '-01', p_remind_days: remind, p_request: f.id ? null : requestFor(key),
    }), f.id ? 'اتعدّل المصروف الثابت. التعديل على المستحق الجاي بس، والشهور اللي ميعادها عدّى زي ما هي.' : 'اتضاف المصروف الثابت.');
    if (ok) { requests.current.delete(key); setF({ ...EMPTY, starts_on: thisMonth() }); setOpen(false); }
  };
  const edit = (s: Schedule) => {
    setF({ id: s.id, name: s.name, category: s.category, amount: String(Number(s.amount)), treasury: s.treasury ?? '',
      due_day: String(s.due_day), starts_on: s.starts_on.slice(0, 7), remind_days: String(s.remind_days) });
    setOpen(true);
  };
  const pay = (s: Schedule, m: Month) => {
    const key = `pay:${s.id}:${m.period}`;
    void run(() => call('admin_expense_schedule_pay', { p_id: s.id, p_period: m.period, p_request: requestFor(key) }), 'اتسجلت الدفعة في المصاريف والخزنة.')
      .then((ok) => { if (ok) requests.current.delete(key); });
  };
  const skip = async (s: Schedule, m: Month, on: boolean) => {
    const reason = on ? await askText(t('ليه الشهر ده مش هيتدفع؟'), { ok: t('علّمه اتعدّى'), required: true }) : '';
    if (reason === null) return;
    void run(() => call('admin_expense_schedule_skip', { p_id: s.id, p_period: m.period, p_skip: on, p_reason: reason || null }), on ? 'الشهر اتعلّم إنه اتعدّى.' : 'رجع الشهر مستحق.');
  };
  const toggle = (s: Schedule) => void run(() => call('admin_expense_schedule_active', { p_id: s.id, p_active: !s.active }),
    s.active ? 'المصروف الثابت اتوقف. الدفعات القديمة زي ما هي.' : 'المصروف الثابت رجع يشتغل. الشهور اللي كان متوقف فيها اتعلّمت إنها اتعدّت.');

  if (data === null) return null;
  const month = (m: string) => new Date(m + 'T00:00:00Z').toLocaleDateString(uiLocale(), { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return (
    <div className="grid gap-3">
      <div className="between">
        <b className="row"><Icon name="clock" size={18} />{t('مصاريف ثابتة شهريًا')}</b>
        <button type="button" className="btn sm ghost" disabled={busy} aria-expanded={open}
          onClick={() => { if (open && f.id) setF({ ...EMPTY, starts_on: thisMonth() }); setOpen(!open); }}>
          <Icon name={open ? 'x' : 'plus'} size={16} />{t(open ? 'اقفل' : 'مصروف ثابت جديد')}
        </button>
      </div>
      {data && <div className="kpi-grid">
        <div className="kpi"><Icon name="clock" size={20} /><b className="num">{n(data.monthly_total)}</b><span>{t('التزام شهري ثابت (مش مدفوع)')}</span></div>
        <div className={`kpi${data.unpaid.overdue ? ' warn' : ''}`}><Icon name="info" size={20} /><b className="num">{n(data.unpaid.overdue_amount)}</b><span>{t('متأخر ({v0} شهر)', { v0: n(data.unpaid.overdue) })}</span></div>
        <div className="kpi"><Icon name="receipt" size={20} /><b className="num">{n(data.unpaid.due_soon_amount)}</b><span>{t('مستحق قريب ({v0})', { v0: n(data.unpaid.due_soon) })}</span></div>
        <div className="kpi"><Icon name="cash" size={20} /><b className="num">{n(data.fixed_paid)}</b><span>{t('اتدفع ثابت في الفترة')}</span></div>
        <div className="kpi"><Icon name="cash" size={20} /><b className="num">{n(data.oneoff_paid)}</b><span>{t('اتدفع لمرة واحدة في الفترة')}</span></div>
      </div>}
      {open && <div className="grid gap-2" role="group" aria-label={t('مصروف ثابت جديد')}>
        <input className="input" maxLength={80} disabled={busy} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={t('اسم المصروف (مثلاً: Railway)')} aria-label={t('اسم المصروف')} />
        <div className="chips">{Object.entries(CAT).map(([k, v]) => <button key={k} type="button" className={`chip${f.category === k ? ' on' : ''}`} disabled={busy} aria-pressed={f.category === k} onClick={() => setF({ ...f, category: k })}>{t(v)}</button>)}</div>
        <div className="two-inputs">
          <label className="field"><span className="small muted">{t('المبلغ الشهري بالجنيه')}</span>
            <input className="input num" dir="ltr" inputMode="decimal" maxLength={16} disabled={busy} value={f.amount} onChange={(e) => setF({ ...f, amount: latinDigits(e.target.value).replace(/٫/g, '.') })} aria-label={t('المبلغ الشهري بالجنيه')} /></label>
          <label className="field"><span className="small muted">{t('يوم الاستحقاق في الشهر (1–31)')}</span>
            <input className="input num" dir="ltr" inputMode="numeric" maxLength={2} disabled={busy} value={f.due_day} onChange={(e) => setF({ ...f, due_day: latinDigits(e.target.value) })} aria-label={t('يوم الاستحقاق في الشهر (1–31)')} /></label>
        </div>
        <div className="two-inputs">
          <label className="field"><span className="small muted">{t('من شهر')}</span>
            <input className="input" type="month" dir="ltr" disabled={busy} value={f.starts_on} onChange={(e) => setF({ ...f, starts_on: e.target.value })} aria-label={t('من شهر')} /></label>
          <label className="field"><span className="small muted">{t('نبّهني قبلها بكام يوم')}</span>
            <input className="input num" dir="ltr" inputMode="numeric" maxLength={2} disabled={busy} value={f.remind_days} onChange={(e) => setF({ ...f, remind_days: latinDigits(e.target.value) })} aria-label={t('نبّهني قبلها بكام يوم')} /></label>
        </div>
        <select className="input" disabled={busy} value={f.treasury} aria-label={t('بيتدفع من')} onChange={(e) => setF({ ...f, treasury: e.target.value })}>
          <option value="">{t('بيتدفع من: غير محددة')}</option>
          {treasuries.filter((x) => x.active && x.kind !== 'unassigned' && x.kind !== 'paymob_clearing').map((x) => <option key={x.key} value={x.key}>{treasuryName(x, t)}</option>)}
        </select>
        <p className="small muted">{t('يوم 29 أو 30 أو 31 في شهر أقصر بيبقى آخر يوم في الشهر. التنبيه مش دفعة: المصروف بيتسجل لما تدوس «سجّل الدفع».')}</p>
        {f.amount !== '' && !validExpense(f.amount) && <p className="err" role="alert">{t('اكتب مبلغ صحيح أكبر من صفر، بحد أقصى 100 مليون جنيه ورقمين بعد العلامة العشرية.')}</p>}
        <button type="button" className="btn sm" disabled={busy || !formOk} onClick={() => void save()}>{t(busy ? 'جاري الحفظ...' : f.id ? 'احفظ التعديل' : 'ضيف المصروف الثابت')}</button>
      </div>}
      {err && <p className="err" role="alert">{err}</p>}
      {note && <p className="note ok" role="status">{note}</p>}
      {data === undefined && !err && <div className="empty">{t('بنحسب...')}</div>}
      {data && data.schedules.length === 0 && <p className="small muted">{t('مفيش مصاريف ثابتة لسه. ضيف الاستضافة أو الأدوات أو المرتبات عشان تشوف المستحق كل شهر.')}</p>}
      {data?.schedules.map((s) => (
        <div key={s.id} className={`card grid gap-2${s.active ? '' : ' voided'}`}>
          <div className="between">
            <span><b>{s.name}</b> <span className="small muted">· {t(CAT[s.category] ?? s.category)} · {t('يوم {v0} من كل شهر', { v0: s.due_day })}</span></span>
            <b className="num">{t('{v0} ج', { v0: n(s.amount) })}</b>
          </div>
          {!s.active && <span className="pill off">{t('متوقف')}</span>}
          {s.months.map((m) => (
            <div key={m.period} className="between small">
              <span>{month(m.period)} · <span className="num" dir="ltr">{m.due}</span>
                {m.status === 'paid' && m.paid_amount != null ? ` · ${t('{v0} ج', { v0: n(m.paid_amount) })}` : ''}
                {m.status !== 'paid' && m.status !== 'skipped' && m.amount != null && Number(m.amount) !== Number(s.amount) ? ` · ${t('{v0} ج', { v0: n(m.amount) })}` : ''}
                {m.status === 'skipped' && m.skip_reason ? ` · ${m.skip_reason}` : ''}</span>
              <span className="row flex-wrap">
                <span className={`pill ${STATUS[m.status].tone}`}>{t(STATUS[m.status].label)}</span>
                {s.active && m.status !== 'paid' && m.status !== 'skipped' && m.period <= data.today && (
                  <button type="button" className="btn sm" disabled={busy} onClick={() => pay(s, m)}>{t('سجّل الدفع')}</button>)}
                {s.active && m.status !== 'paid' && m.status !== 'skipped' && (
                  <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void skip(s, m, true)}>{t('مش هيتدفع')}</button>)}
                {m.status === 'skipped' && <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void skip(s, m, false)}>{t('رجّعه مستحق')}</button>}
              </span>
            </div>
          ))}
          <div className="row flex-wrap">
            <button type="button" className="btn sm ghost" disabled={busy} onClick={() => edit(s)}><Icon name="edit" size={16} />{t('عدّل')}</button>
            <button type="button" className="btn sm ghost" disabled={busy} onClick={() => toggle(s)}>{t(s.active ? 'وقّف' : 'شغّل تاني')}</button>
          </div>
        </div>
      ))}
    </div>
  );
}
