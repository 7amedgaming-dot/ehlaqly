'use client';
import { useT } from '@/components/PrefsProvider';
import { useCallback, useEffect, useState } from 'react';
import { softFail } from '@/components/ui';
import Icon from '@/components/Icon';
import { askText } from '@/components/Dialogs';
import { call } from '@/lib/sb';
import { fmtTime, n } from './pos-lib';

type Leave = { id: string; kind: string; from: string; to: string; status: 'requested' | 'approved' | 'refused'; note: string; decide_note: string };
type Row = { chair_id: string; barber: string; linked: boolean; schedule: { dow: number; starts: string; ends: string }[];
  days: number; late_days: number; late_min: number; overtime_min: number; open: number; leave_days: number; absent_days: number;
  leaves: Leave[]; records: { id: string; in: string; out: string | null }[] };

const DAYS = ['الحد', 'الاتنين', 'التلات', 'الأربع', 'الخميس', 'الجمعة', 'السبت'];
const LEAVE: Record<string, string> = { annual: 'سنوي', sick: 'مرضي', unpaid: 'من غير مرتب', other: 'تاني' };
const LSTATUS: Record<string, string> = { requested: 'مستني ردّك', approved: 'متوافق عليها', refused: 'اترفضت' };
const hm = (m: number) => (m >= 60 ? `${Math.floor(m / 60)} س ${m % 60} د` : `${m} د`);

/** «الحضور والإجازات» (R17.5): schedules, lateness, overtime, leave and fixes, per worker for the month. */
export default function StaffAttendance({ shopId, month }: { shopId: string; month: string }) {
  const t = useT();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(() => call<Row[]>('staff_attendance_report', { p_shop: shopId, p_month: month }).then(setRows).catch(softFail(setRows, [])), [shopId, month]);
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>, ok: string) => { setMsg(null); try { await fn(); setMsg({ ok: true, t: ok }); await load(); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } };
  if (!rows) return null;
  const waiting = rows.flatMap((r) => r.leaves.filter((l) => l.status === 'requested').map((l) => ({ ...l, barber: r.barber })));
  return (
    <section className="card grid gap-2">
      <h3 className="desk-h"><Icon name="clock" size={18} />{t('الحضور والإجازات')}</h3>
      {waiting.map((l) => (
        <div key={l.id} className="note"><span className="grid"><b>{l.barber}{t(': إجازة')} {t(LEAVE[l.kind])} {t('من')} {l.from} {t('لـ')} {l.to}</b>{l.note && <span className="small">{t(l.note)}</span>}</span>
          <span className="row">
            <button className="btn sm" style={{ width: 'auto' }} onClick={() => void run(() => call('staff_leave_decide', { p_leave: l.id, p_ok: true }), t('اتوافق عليها.'))}>{t('وافق')}</button>
            <button className="btn sm ghost" style={{ width: 'auto' }} onClick={async () => { const why = await askText(t('ليه هترفض؟'), { ok: t('ارفض') }); if (why) await run(() => call('staff_leave_decide', { p_leave: l.id, p_ok: false, p_note: why }), t('اترفضت.')); }}>{t('ارفض')}</button>
          </span></div>
      ))}
      {rows.map((r) => (
        <div key={r.chair_id} className="grid gap-1">
          <button className="between acc-staff-head" onClick={() => setOpen(open === r.chair_id ? null : r.chair_id)}>
            <b>{r.barber}</b>
            <span className="small">{r.linked ? t('{v0} يوم · تأخير {v1} · غياب {v2} · إجازة {v3}{v4}', { v0: n(r.days), v1: n(r.late_days), v2: n(r.absent_days), v3: n(r.leave_days), v4: r.overtime_min ? ` · زيادة ${hm(r.overtime_min)}` : '' }) : t('من غير حساب: مبيسجلش حضور')}</span>
          </button>
          {open === r.chair_id && <Worker r={r} run={run} />}
        </div>
      ))}
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status">{msg.t}</p>}
    </section>
  );
}

function Worker({ r, run }: { r: Row; run: (fn: () => Promise<unknown>, ok: string) => Promise<void> }) {
  const t = useT();
  const [days, setDays] = useState<number[]>(r.schedule.map((s) => s.dow));
  const [starts, setStarts] = useState(r.schedule[0]?.starts ?? '10:00');
  const [ends, setEnds] = useState(r.schedule[0]?.ends ?? '22:00');
  const [lv, setLv] = useState({ kind: 'annual', from: '', to: '', note: '' });
  const [fix, setFix] = useState({ day: '', in: '10:00', out: '22:00' });
  const at = (d: string, t: string) => new Date(`${d}T${t}:00+02:00`).toISOString();   // Cairo time
  return (
    <div className="grid gap-2 acc-staff">
      <b className="small">{t('مواعيد الشغل')}</b>
      <div className="chips">{DAYS.map((d, i) => <button key={i} type="button" aria-pressed={days.includes(i)} className={`chip${days.includes(i) ? ' on' : ''}`} onClick={() => setDays((x) => (x.includes(i) ? x.filter((y) => y !== i) : [...x, i]))}>{d}</button>)}</div>
      <div className="two-inputs">
        <label className="field"><span className="small muted">{t('من')}</span><input className="input num" type="time" value={starts} onChange={(e) => setStarts(e.target.value)} /></label>
        <label className="field"><span className="small muted">{t('لحد')}</span><input className="input num" type="time" value={ends} onChange={(e) => setEnds(e.target.value)} /></label>
      </div>
      <button className="btn sm ghost" onClick={() => void run(() => call('staff_schedule_set', { p_chair: r.chair_id, p_days: days.map((d) => ({ dow: d, starts, ends })) }), t('المواعيد اتحفظت.'))}>{t('احفظ المواعيد')}</button>
      <hr />
      <b className="small">{t('إجازة')}</b>
      <div className="chips">{Object.entries(LEAVE).map(([k, l]) => <button key={k} type="button" className={`chip${lv.kind === k ? ' on' : ''}`} onClick={() => setLv({ ...lv, kind: k })}>{l}</button>)}</div>
      <div className="two-inputs">
        <input className="input num" type="date" value={lv.from} onChange={(e) => setLv({ ...lv, from: e.target.value, to: lv.to || e.target.value })} aria-label={t('من يوم')} />
        <input className="input num" type="date" value={lv.to} min={lv.from} onChange={(e) => setLv({ ...lv, to: e.target.value })} aria-label={t('لحد يوم')} />
      </div>
      <button className="btn sm ghost" disabled={!lv.from || !lv.to} onClick={() => void run(() => call('staff_leave_add', { p_chair: r.chair_id, p_kind: lv.kind, p_from: lv.from, p_to: lv.to, p_note: lv.note }), t('الإجازة اتسجلت.'))}>{t('سجّل الإجازة')}</button>
      {r.leaves.map((l) => <span key={l.id} className="small muted">{t(LEAVE[l.kind])} · {l.from} – {l.to} · {t(LSTATUS[l.status])}{l.decide_note ? ` (${l.decide_note})` : ''}</span>)}
      {r.linked && (
        <>
          <hr />
          <b className="small">{t('نسي يسجل؟ ضيف يوم')}</b>
          <div className="two-inputs">
            <input className="input num" type="date" value={fix.day} onChange={(e) => setFix({ ...fix, day: e.target.value })} aria-label={t('اليوم')} />
            <span className="row"><input className="input num" type="time" value={fix.in} onChange={(e) => setFix({ ...fix, in: e.target.value })} aria-label={t('دخل')} />
              <input className="input num" type="time" value={fix.out} onChange={(e) => setFix({ ...fix, out: e.target.value })} aria-label={t('خرج')} /></span>
          </div>
          <button className="btn sm ghost" disabled={!fix.day} onClick={async () => {
            const why = await askText(t('سبب التعديل؟'), { ok: t('سجّل') });
            if (why) await run(() => call('staff_attendance_fix', { p_chair: r.chair_id, p_in: at(fix.day, fix.in), p_out: at(fix.day, fix.out), p_reason: why }), t('اتسجل في سجل العمليات.'));
          }}>{t('سجّل اليوم')}</button>
          {r.records.slice(0, 10).map((a) => <span key={a.id} className="small muted">{fmtTime(a.in)} ← {a.out ? fmtTime(a.out) : t('لسه ما خرجش')}</span>)}
        </>
      )}
    </div>
  );
}
