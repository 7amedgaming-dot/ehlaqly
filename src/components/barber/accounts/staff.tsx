'use client';
import { useT } from '@/lib/prefs-context';
import { onlyDigits, onlyPhone } from '@/lib/format';
import { softFail } from '@/components/ui';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call } from '@/lib/sb';
import { cairoDay, fmtTime } from '../pos-lib';
import { askConfirm } from '@/components/Dialogs';
import StaffAttendance from '../StaffAttendance';
import { AdvanceRequests, SlipBox } from '../PaySlips';
import { fmt, monthNow, num, type Overview } from '../acc-lib';
import { cashId, AccountPick, useShopId } from './shared';

// ============================================================ الحلاقين
type Statement = { chair_id: string; barber: string; month: string; sales: number; commission: number; commission_pct: number; rates: Record<string, number>;
  salary: number; bonus: number; advances: number; deductions: number; paid: number; due: number;
  moves: { id: string; kind: string; amount: number; note: string; created_at: string; voided_at: string | null }[] };

const MOVE: Record<string, string> = { advance: 'سلفة', deduction: 'خصم', bonus: 'مكافأة', payout: 'قبض' };

export function Staff({ shopId, o, d }: { shopId: string; o: Overview; d: number }) {
  const t = useT();
  const [month, setMonth] = useState(monthNow());
  const [list, setList] = useState<Statement[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<StaffProfile[]>([]);
  const [tips, setTips] = useState<Record<string, number>>({});
  const load = useCallback(() => {
    void call<StaffProfile[]>('acc_staff_profiles', { p_shop: shopId }).then(setProfiles).catch(softFail(setProfiles, []));
    void call<Record<string, number>>('acc_staff_tips', { p_shop: shopId, p_month: month }).then(setTips).catch(() => setTips({}));
    return call<Statement[]>('acc_staff_list', { p_shop: shopId, p_month: month }).then(setList).catch(softFail(setList, []));
  }, [shopId, month]);
  useEffect(() => { void load(); }, [load]);
  return (
    <div className="grid gap-3">
      <div className="between"><h3 className="desk-h"><Icon name="users" size={18} />{t('حساب كل حلاق')}</h3>
        <input className="input num" style={{ width: 150 }} type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} aria-label={t('الشهر')} /></div>
      <AdvanceRequests shopId={shopId} accounts={o.accounts.filter((x) => x.active)} onChange={() => void load()} />
      <StaffAttendance shopId={shopId} month={month} />
      {!list ? <div className="empty">{t('بنحسب...')}</div> : list.map((s) => (
        <section key={s.chair_id} className="card grid gap-2">
          <button className="between acc-staff-head" onClick={() => setOpen(open === s.chair_id ? null : s.chair_id)}>
            <b>{s.barber}{(() => { const st = profiles.find((x) => x.chair_id === s.chair_id)?.status; return st && st !== 'active' ? <span className="muted small"> · {t(STATUS[st])}</span> : null; })()}</b><span className="num">{Number(s.due) >= 0 ? t('ليه') : t('عليه')} <b>{fmt(Math.abs(Number(s.due)), d)}</b></span></button>
          <div className="small muted">{t('مبيعاته')} {fmt(s.sales, d)} {t('· عمولة')} {fmt(s.commission, d)} {t('· مرتب')} {fmt(s.salary, d)}{Number(s.advances) ? t(' · سلف {v0}', { v0: fmt(s.advances, d) }) : ''}{Number(s.paid) ? t(' · قبض {v0}', { v0: fmt(s.paid, d) }) : ''}{tips[s.barber] ? t(' · بقشيش {v0}', { v0: fmt(tips[s.barber], d) }) : ''}</div>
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
  const t = useT();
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
    try { await call('acc_staff_set', { p_chair: s.chair_id, p_salary: num(salary) || 0, p_rates: r }); setMsg({ ok: true, t: t('اتحفظ.') }); onChange(); }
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
    if (!(await askConfirm(t('تلغي الحركة دي؟')))) return;
    try { await call('acc_staff_move_void', { p_move: id }); onChange(); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  return (
    <div className="grid gap-2 acc-staff">
      <div className="two-inputs">
        <label className="field"><span className="small muted">{t('المرتب الشهري')}</span><input className="input num" dir="ltr" inputMode="decimal" value={salary} onChange={(e) => setSalary(e.target.value)} /></label>
        <label className="field"><span className="small muted">{t('عمولته العادية')}</span><input className="input num" dir="ltr" value={`${s.commission_pct}%`} disabled /></label>
      </div>
      <span className="muted small">{t('نسبة مختلفة لخدمة معيّنة (سيبها فاضية = العادية). النسبة العادية بتتغيّر من «الفريق».')}</span>
      <ServiceRates rates={rates} setRates={setRates} />
      <button className="btn sm" onClick={saveRates}>{t('احفظ المرتب والنسب')}</button>
      <hr />
      <div className="chips">{(['advance', 'payout', 'bonus', 'deduction'] as const).map((k) => <button key={k} className={`chip${kind === k ? ' on' : ''}`} onClick={() => setKind(k)}>{t(MOVE[k])}</button>)}</div>
      <div className="two-inputs">
        <input className="input num" dir="ltr" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={t('المبلغ')} aria-label={t('المبلغ')} />
        {(kind === 'advance' || kind === 'payout') ? <AccountPick accounts={o.accounts} value={account} onChange={setAccount} /> : <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={t('السبب')} aria-label={t('السبب')} />}
      </div>
      {kind === 'advance' && <label className="between small"><span>{t('تتقسط على كام شهر')}</span>
        <select className="input" style={{ maxWidth: 110 }} value={months} onChange={(e) => setMonths(e.target.value)}>{[1, 2, 3, 4, 6, 9, 12].map((m) => <option key={m} value={m}>{m === 1 ? t('مرة واحدة') : t('{m} شهور', { m })}</option>)}</select></label>}
      <button className="btn sm" disabled={!amount} onClick={move}>{t('سجّل')} {t(MOVE[kind])}</button>
      {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
      {s.moves.map((m) => (
        <div key={m.id} className={`between small${m.voided_at ? ' voided' : ''}`}><span>{t(MOVE[m.kind])} · {fmtTime(m.created_at)}{m.note ? ` · ${m.note}` : ''}</span>
          <span className="row"><b className="num">{m.voided_at ? t('ملغية') : fmt(m.amount, d)}</b>{!m.voided_at && <button className="icon-btn" aria-label={t('الغي')} onClick={() => voidMove(m.id)}><Icon name="x" size={14} /></button>}</span></div>
      ))}
    </div>
  );
}

type Pay = { pay_type: string; cycle: string; salary: number; daily: number; weekly: number; per_service: number; service_pct: number | null;
  product_pct: number; drink_pct: number; after_discount: boolean; tiers: { from: number; pct: number }[]; from_month: string };

const PAY_TYPES: [string, string][] = [['fixed_pct', 'مرتب + نسبة'], ['monthly', 'مرتب ثابت'], ['pct', 'نسبة بس'], ['daily', 'باليوم'], ['weekly', 'بالأسبوع'], ['per_service', 'بالخدمة']];

/** «طريقة القبض» (R17.3, R17.4): from a month on; a raise never changes a month already worked. */
function PayBox({ s, onChange }: { s: Statement & { pay?: Pay | null; days_worked?: number; services_done?: number }; onChange: () => void }) {
  const tr = useT();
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
      setMsg({ ok: true, t: tr('اتحفظ من شهر {from}.', { from: f.from }) }); onChange();
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  const input = (k: keyof typeof f, label: string) => (
    <label className="field"><span className="small muted">{label}</span><input className="input num" dir="ltr" inputMode="decimal" value={String(f[k])} onChange={set(k)} /></label>);
  const t = f.pay_type;
  return (
    <div className="grid gap-2">
      <b className="small">{tr('طريقة القبض')}{s.days_worked != null ? tr(' · اشتغل {days_worked} يوم', { days_worked: s.days_worked }) : ''}{s.services_done ? tr(' · {services_done} خدمة', { services_done: s.services_done }) : ''}</b>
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
          <label className="field"><span className="small muted">{tr('شرايح (المبيعات:النسبة، مثلاً 0:30 10000:40)')}</span>
            <input className="input" dir="ltr" value={f.tiers} onChange={set('tiers')} placeholder="0:30 10000:40" /></label>
          <label className="opt-row"><input type="checkbox" checked={f.after_discount} onChange={() => setF({ ...f, after_discount: !f.after_discount })} />
            <span><b>{tr('النسبة بعد الخصم')}</b><span className="muted small">{tr('لو شلتها، النسبة بتتحسب على السعر قبل الخصم.')}</span></span></label>
        </>
      )}
      <div className="two-inputs">
        <label className="field"><span className="small muted">{tr('بيقبض كل')}</span>
          <select className="input" value={f.cycle} onChange={(e) => setF({ ...f, cycle: e.target.value })}><option value="month">{tr('شهر')}</option><option value="week">{tr('أسبوع')}</option></select></label>
        <label className="field"><span className="small muted">{tr('يبدأ من شهر')}</span><input className="input num" type="month" min={monthNow()} value={f.from} onChange={(e) => e.target.value && setF({ ...f, from: e.target.value })} /></label>
      </div>
      <button className="btn sm ghost" onClick={() => void save()}>{tr('احفظ طريقة القبض')}</button>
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
  const t = useT();
  const [f, setF] = useState({ phone: p?.phone ?? '', job: p?.job ?? '', hire: p?.hire_date ?? '', code: p?.code ?? '', status: p?.status ?? 'active' });
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const save = async () => {
    setMsg(null);
    try { await call('acc_staff_profile_set', { p_chair: chair, p_phone: f.phone || null, p_job: f.job, p_hire: f.hire || null, p_code: f.code || null, p_photo: p?.photo_url ?? null, p_status: f.status }); setMsg({ ok: true, t: t('اتحفظ.') }); onChange(); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };
  return (
    <div className="grid gap-2">
      <div className="two-inputs">
        <input className="input num" dir="ltr" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: onlyPhone(e.target.value) })} placeholder={t('الموبايل')} aria-label={t('الموبايل')} />
        <input className="input" maxLength={40} value={f.job} onChange={(e) => setF({ ...f, job: e.target.value })} placeholder={t('الشغلانة (حلاق، كاشير…)')} aria-label={t('الشغلانة')} />
      </div>
      <div className="two-inputs">
        <label className="field"><span className="small muted">{t('اتعيّن يوم')}</span><input className="input num" type="date" value={f.hire} max={cairoDay()} onChange={(e) => setF({ ...f, hire: e.target.value })} /></label>
        <label className="field"><span className="small muted">{t('كود الموظف')}</span><input className="input" dir="ltr" maxLength={12} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.replace(/[^A-Za-z0-9-]/g, '') })} /></label>
      </div>
      <div className="chips" role="radiogroup" aria-label={t('الحالة')}>
        {(['active', 'leave', 'stopped', 'left'] as const).map((k) => <button key={k} type="button" role="radio" aria-checked={f.status === k} className={`chip${f.status === k ? ' on' : ''}`} onClick={() => setF({ ...f, status: k })}>{t(STATUS[k])}</button>)}
      </div>
      {p?.status_since && <span className="small muted">{t('الحالة من')} {p.status_since}</span>}
      <button className="btn sm ghost" onClick={() => void save()}>{t('احفظ بيانات الحلاق')}</button>
      {msg && <p className={msg.ok ? 'note ok' : 'err'}>{msg.t}</p>}
      <hr />
    </div>
  );
}

/** Commission per service: the shop's offered services, each with an optional %. */
function ServiceRates({ rates, setRates }: { rates: Record<string, string>; setRates: (f: (r: Record<string, string>) => Record<string, string>) => void }) {
  const t = useT();
  const [list, setList] = useState<{ key: string; name: string; offered: boolean }[]>([]);
  const shopId = useShopId();
  useEffect(() => { if (shopId) void call<{ key: string; name: string; offered: boolean }[]>('shop_service_list', { p_shop: shopId }).then((l) => setList(l.filter((x) => x.offered))).catch(() => {}); }, [shopId]);
  return (
    <div className="acc-rates">
      {list.map((x) => (
        <label key={x.key} className="price-row"><span>{t(x.name)}</span>
          <input className="input num" dir="ltr" inputMode="numeric" placeholder="—" value={rates[x.key] ?? ''} onChange={(e) => { const v = onlyDigits(e.target.value, 3); setRates((r) => ({ ...r, [x.key]: v })); }} /></label>
      ))}
    </div>
  );
}
