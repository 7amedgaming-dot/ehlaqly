'use client';
// Booking Rules V4 7.2: sales leads, the shops that are not on Ehlaqly yet. The team brings its own file; the database
// (admin_leads_import) says what happens to every line, so the check and the real import follow the same rules.
// The stage comes from the contact notes. Nothing is sent from here: a call or a WhatsApp chat is opened by hand.
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { call } from '@/lib/sb';
import { uiLocale } from '@/lib/i18n';
import { bookingWhatsApp } from '@/lib/phone';
import { LEADS_TEMPLATE, readSheet, toLeads, type LeadRow } from '@/lib/sheet-import';
import { useT } from '@/lib/prefs-context';
import { askConfirm } from './Dialogs';
import { Loading } from '@/components/ui';
import Icon from './Icon';
import { CRM_KINDS, CRM_OUTCOMES } from './admin-labels';
import { downloadCsv } from './barber/acc-lib';

type Stage = 'new' | 'contacted' | 'interested' | 'refused' | 'started' | 'registered' | 'dnc';
type Lead = { id: string; name: string; owner: string; area: string; source: string; phone: string | null; stage: Stage; shop_id: string | null;
  owner_staff: string | null; owner_staff_name: string | null; next_follow_up: string | null; last_note: { kind: string; outcome: string | null; body: string; at: string } | null };
type Data = { counts: Partial<Record<Stage, number>>; due: number; total: number; items: Lead[] };
type Note = { id: string; kind: string; outcome: string | null; body: string; at: string; by: string };
type Result = 'new' | 'bad_name' | 'bad_phone' | 'repeated' | 'lead' | 'shop' | 'dnc';
type Checked = { added: number; rows: { line: string; result: Result }[] };
type Staff = { id: string; name: string }[];

const STAGES: [Stage, string][] = [['new', 'جديد'], ['contacted', 'اتكلمنا معاه'], ['interested', 'مهتم'], ['refused', 'رفض'], ['started', 'بدأ التسجيل'],
  ['registered', 'محله اتسجل'], ['dnc', 'ماتكلمنيش تاني']];
const RESULTS: [Result, string][] = [['new', 'جديد وهيتضاف'], ['lead', 'موجود في القائمة قبل كده'], ['shop', 'محله متسجل على احلقلي'], ['repeated', 'متكرر في الملف'],
  ['dnc', 'طلب ما نتواصلش معاه'], ['bad_phone', 'رقم الموبايل مش مظبوط'], ['bad_name', 'اسم المحل ناقص أو طويل']];
const label = <K extends string>(list: [K, string][], k: K) => list.find(([x]) => x === k)?.[1] ?? k;
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const num = (n: number) => n.toLocaleString(uiLocale());
const day = (iso: string) => new Date(iso).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', timeZone: 'Africa/Cairo' });

export default function AdminLeads() {
  const t = useT();
  const [data, setData] = useState<Data | null>(null);
  const [staff, setStaff] = useState<Staff>([]);
  const [stage, setStage] = useState('');
  const [owner, setOwner] = useState('');
  const [due, setDue] = useState(false);
  const [q, setQ] = useState('');
  const [importing, setImporting] = useState(false);
  const [open, setOpen] = useState<Lead | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [assignTo, setAssignTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  useEffect(() => { void call<Staff>('admin_crm_staff').then(setStaff).catch(() => {}); }, []);
  const load = useCallback(() => call<Data>('admin_leads', { p_stage: stage || null, p_owner: owner || null, p_due: due, p_q: q.trim() || null })
    .then(setData).catch((e) => setMsg({ ok: false, t: (e as Error).message })), [stage, owner, due, q]);
  useEffect(() => { const h = setTimeout(() => void load(), 250); return () => clearTimeout(h); }, [load]);
  const items = data?.items ?? [];
  // only leads still on screen count as ticked
  const chosen = items.filter((r) => picked.has(r.id)).map((r) => r.id);
  const toggle = (id: string) => setPicked((p) => { const next = new Set(p); if (!next.delete(id)) next.add(id); return next; });
  const assign = async () => {
    setBusy(true); setMsg(null);
    try {
      const n = await call<number>('admin_leads_assign', { p_leads: chosen, p_owner: assignTo === 'none' ? null : assignTo });
      setMsg({ ok: true, t: t('اتحدّث المسؤول لـ{n} محل.', { n: num(n) }) }); setPicked(new Set()); setAssignTo('');
      await load();
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(false); }
  };
  return (
    <section className="card grid gap-3">
      <div className="between wrap">
        <h2 className="h3 row"><Icon name="users" size={22} />{t('محلات لسه ما سجلتش')}</h2>
        <button type="button" className="btn sm" aria-expanded={importing} onClick={() => setImporting(!importing)}><Icon name="upload" size={16} />{t('استورد ملف')}</button>
      </div>
      {importing && <LeadImport staff={staff} onDone={() => void load()} />}
      <div className="row wrap gap-2">
        <input className="input sm" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('دوّر بالاسم أو المنطقة أو الرقم')} aria-label={t('دوّر بالاسم أو المنطقة أو الرقم')} />
        <button type="button" className={`chip${due ? ' on' : ''}`} aria-pressed={due} onClick={() => setDue(!due)}><Icon name="bell" size={14} />{t('متابعات النهارده')} ({num(data?.due ?? 0)})</button>
        <select className="input sm" aria-label={t('المسؤول')} value={owner} onChange={(e) => setOwner(e.target.value)}>
          <option value="">{t('كل الفريق')}</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        <select className="input sm" aria-label={t('المرحلة')} value={stage} onChange={(e) => setStage(e.target.value)}>
          <option value="">{t('كل المراحل')}</option>{STAGES.map(([k, l]) => <option key={k} value={k}>{t(l)} ({num(data?.counts[k] ?? 0)})</option>)}</select>
      </div>
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role={msg.ok ? 'status' : 'alert'}><span>{msg.t}</span></p>}
      {chosen.length > 0 && <div className="row wrap gap-2" role="group" aria-label={t('تعيين مسؤول')}>
        <b className="small">{t('{n} محل مختار', { n: num(chosen.length) })}</b>
        <select className="input sm" aria-label={t('المسؤول الجديد')} value={assignTo} onChange={(e) => setAssignTo(e.target.value)}>
          <option value="">{t('اختار المسؤول')}</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}<option value="none">{t('مش متحدد')}</option></select>
        <button type="button" className="btn sm" disabled={!assignTo || busy} onClick={() => void assign()}>{t('عيّن المسؤول')}</button>
      </div>}
      {!data ? !msg && <Loading /> : !items.length ? <p className="small muted">{t('مفيش محلات هنا. استورد ملف أو غيّر البحث.')}</p> : <>
        <div className="table-wrap" tabIndex={0}><table>
          <thead><tr><th><input type="checkbox" aria-label={t('اختار كل المحلات اللي ظاهرة')} checked={chosen.length === items.length}
            onChange={() => setPicked(new Set(chosen.length === items.length ? [] : items.map((r) => r.id)))} /></th>
            <th>{t('المحل')}</th><th>{t('المنطقة')}</th><th>{t('المرحلة')}</th><th>{t('متابعة')}</th><th>{t('المسؤول')}</th><th>{t('آخر تواصل')}</th><th>{t('المصدر')}</th></tr></thead>
          <tbody>{items.map((r) => <tr key={r.id}>
            <td><input type="checkbox" aria-label={t('اختار {name}', { name: r.name })} checked={picked.has(r.id)} onChange={() => toggle(r.id)} /></td>
            <td><button type="button" className="link-row" onClick={() => setOpen(r)}>{r.name}</button></td><td>{r.area || '—'}</td><td>{t(label(STAGES, r.stage))}</td>
            <td className={r.next_follow_up && r.next_follow_up <= today() ? 'err' : ''}>{r.next_follow_up ? day(r.next_follow_up) : '—'}</td><td>{r.owner_staff_name ?? '—'}</td>
            <td className="small">{r.last_note ? `${t(CRM_KINDS[r.last_note.kind])} · ${day(r.last_note.at)}` : '—'}</td><td className="small">{r.source}</td></tr>)}</tbody>
        </table></div>
        {data.total > items.length && <p className="small muted">{t('ظاهر أول {n} من {all}. دوّر أو اختار مرحلة عشان تشوف الباقي.', { n: num(items.length), all: num(data.total) })}</p>}
      </>}
      {open && createPortal(<LeadPanel key={open.id} lead={open} onClose={() => setOpen(null)} onSaved={() => void load()} />, document.body)}
    </section>
  );
}

function LeadImport({ staff, onDone }: { staff: Staff; onDone: () => void }) {
  const t = useT();
  const [rows, setRows] = useState<LeadRow[] | null>(null);
  const [checked, setChecked] = useState<Checked | null>(null);
  const [source, setSource] = useState('');
  const [owner, setOwner] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const pick = async (f: File | undefined) => {
    setErr(''); setOk(''); setRows(null); setChecked(null);
    if (!f) return;
    setBusy(true);
    try {
      const list = toLeads(await readSheet(f));
      setChecked(await call<Checked>('admin_leads_import', { p_rows: list, p_source: source, p_save: false }));
      setRows(list);
    } catch (e) { setErr(t((e as Error).message)); } finally { setBusy(false); }
  };
  const save = async () => {
    setBusy(true); setErr('');
    try {
      const r = await call<Checked>('admin_leads_import', { p_rows: rows, p_source: source, p_owner: owner || null, p_save: true });
      setOk(t('اتضاف {n} محل.', { n: num(r.added) })); setRows(null); setChecked(null); onDone();
    } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const count = (k: Result) => checked?.rows.filter((r) => r.result === k).length ?? 0;
  const bad = checked?.rows.filter((r) => r.result !== 'new') ?? [];
  const nameAt = new Map(rows?.map((r) => [String(r.line), r.name]));
  const fresh = count('new');
  return (
    <div className="grid gap-2 card" role="group" aria-label={t('استورد ملف')}>
      <p className="small muted">{t('ملف Excel (.xlsx) أو CSV، 500 محل بالكتير. استورد بس أرقام شغل أصحابها نشروها أو ادوهالكم. هتشوف النتيجة قبل ما يتحفظ أي حاجة.')}</p>
      <div className="two-inputs">
        <label className="field">{t('جبت الأرقام منين؟')}<input className="input" maxLength={40} placeholder={t('مثلًا: زيارات المعادي')} value={source} onChange={(e) => setSource(e.target.value)} /></label>
        <label className="field">{t('المسؤول')}<select className="input" value={owner} onChange={(e) => setOwner(e.target.value)}>
          <option value="">{t('مش متحدد')}</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
      </div>
      <div className="row wrap gap-2">
        <input className="input" type="file" aria-label={t('اختار الملف')} accept=".xlsx,.csv,text/csv" disabled={busy || source.trim().length < 2}
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; void pick(f); }} />
        {source.trim().length < 2 && <span className="small muted">{t('اكتب جبت الأرقام منين الأول.')}</span>}
        <button type="button" className="link-btn small" onClick={() => downloadCsv('ehlaqly-leads.csv', LEADS_TEMPLATE)}>{t('نزّل ملف جاهز تملاه')}</button>
      </div>
      {err && <p className="err" role="alert">{err}</p>}
      {ok && <p className="note ok" role="status"><span>{ok}</span></p>}
      {checked && <div className="grid gap-2" role="status">
        <ul className="grid gap-1 small">{RESULTS.filter(([k]) => count(k) > 0).map(([k, l]) => <li key={k}><b className="num">{num(count(k))}</b> {t(l)}</li>)}</ul>
        {bad.length > 0 && <details><summary className="small">{t('السطور اللي مش هتتضاف')}</summary>
          <ul className="grid gap-1 small">{bad.map((r) => <li key={r.line}>{t('سطر')} <span className="num">{r.line}</span> · {nameAt.get(String(r.line)) || '—'}: {t(label(RESULTS, r.result))}</li>)}</ul></details>}
        <div className="row gap-2">
          <button type="button" className="btn sm" disabled={busy || !fresh || source.trim().length < 2} onClick={() => void save()}>{busy ? t('لحظة...') : t('ضيف {n} محل', { n: num(fresh) })}</button>
          <button type="button" className="btn sm ghost" disabled={busy} onClick={() => { setRows(null); setChecked(null); }}>{t('إلغاء')}</button>
        </div>
      </div>}
    </div>
  );
}

function LeadPanel({ lead, onClose, onSaved }: { lead: Lead; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const [note, setNote] = useState({ kind: 'call', outcome: '', body: '', next: '' });
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const loadNotes = useCallback(() => call<Note[]>('admin_lead_notes', { p_lead: lead.id }).then(setNotes)
    .catch((e) => { setNotes([]); setMsg({ ok: false, t: (e as Error).message }); }), [lead.id]);
  useEffect(() => { void loadNotes(); }, [loadNotes]);
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      await call('admin_lead_note_add', { p_lead: lead.id, p_kind: note.kind, p_outcome: note.outcome || null, p_body: note.body, p_next: note.next || null });
      setNote({ kind: 'call', outcome: '', body: '', next: '' }); setMsg({ ok: true, t: t('اتسجّل.') }); onSaved(); await loadNotes();
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(false); }
  };
  const setDnc = async (on: boolean) => {
    if (!await askDoNotContact(t, lead.name, on)) return;
    setBusy(true); setMsg(null);
    try { await call('admin_do_not_contact', { p_lead: lead.id, p_shop: null, p_on: on }); onSaved(); onClose(); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); setBusy(false); }
  };
  const wa = bookingWhatsApp(lead.phone);
  return (
    <div className="sheet-back drawer-back" onClick={onClose}>
      <aside className="sheet drawer" role="dialog" aria-modal="true" aria-label={lead.name} onClick={(e) => e.stopPropagation()}>
        <div className="between"><h2 className="h3">{lead.name}</h2>
          <button type="button" className="btn sm ghost" onClick={onClose} aria-label={t('اقفل')}><Icon name="x" size={18} /></button></div>
        <p className="small muted">{[lead.owner, lead.area, lead.source].filter(Boolean).join(' · ')}</p>
        <div className="chips"><span className="pill app">{t(label(STAGES, lead.stage))}</span>
          {lead.shop_id && <button type="button" className="chip" onClick={() => window.dispatchEvent(new CustomEvent('admin-shop-detail', { detail: lead.shop_id }))}><Icon name="info" size={14} />{t('تفاصيل المحل')}</button>}
          {lead.phone && <a className="chip" href={`tel:${lead.phone}`}><Icon name="phone" size={14} />{t('اتصل')}</a>}
          {wa && <a className="chip" href={wa} target="_blank" rel="noreferrer"><Icon name="whatsapp" size={14} />{t('واتساب')}</a>}</div>
        {lead.stage === 'dnc' ? <>
          <p className="note"><span>{t('صاحب الرقم طلب ما نتواصلش معاه. الرقم مخفي ومش هيتضاف تاني من أي ملف.')}</span></p>
          <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void setDnc(false)}>{t('رجّع التواصل')}</button>
        </> : <>
          <h3 className="h4">{t('سجّل تواصل')}</h3>
          <div className="row">
            <select className="input" aria-label={t('نوع التواصل')} value={note.kind} onChange={(e) => setNote({ ...note, kind: e.target.value })}>
              {Object.entries(CRM_KINDS).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>
            <select className="input" aria-label={t('النتيجة')} value={note.outcome} onChange={(e) => setNote({ ...note, outcome: e.target.value })}>
              <option value="">{t('من غير نتيجة')}</option>{Object.entries(CRM_OUTCOMES).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>
          </div>
          <textarea className="input" rows={2} maxLength={1000} placeholder={t('حصل إيه؟ لو رفض، اكتب السبب.')} aria-label={t('حصل إيه؟')} value={note.body} onChange={(e) => setNote({ ...note, body: e.target.value })} />
          <label className="field"><span className="small muted">{t('ميعاد المتابعة الجاية')}</span>
            <input className="input" type="date" min={today()} value={note.next} onChange={(e) => setNote({ ...note, next: e.target.value })} /></label>
          <button type="button" className="btn sm" disabled={busy || !note.body.trim()} onClick={() => void save()}>{t('سجّل')}</button>
          <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void setDnc(true)}>{t('طلب ما نكلموش تاني')}</button>
        </>}
        {msg && <p className={msg.ok ? 'note ok' : 'err'} role={msg.ok ? 'status' : 'alert'}><span>{msg.t}</span></p>}
        <h3 className="h4">{t('سجل التواصل')}</h3>
        {!notes ? <Loading /> : !notes.length ? <p className="small muted">{t('لسه مفيش تواصل متسجّل.')}</p> : <ul className="grid gap-2">
          {notes.map((n) => <li key={n.id} className="small"><b>{t(CRM_KINDS[n.kind])}{n.outcome ? ` · ${t(CRM_OUTCOMES[n.outcome])}` : ''}</b>
            <span className="muted"> · {day(n.at)}{n.by ? ` · ${n.by}` : ''}</span><div>{n.body}</div></li>)}</ul>}
      </aside>
    </div>
  );
}

/** The question before «do not contact» goes on or off; the CRM drawer of a registered shop asks the same one. */
export const askDoNotContact = (t: ReturnType<typeof useT>, name: string, on: boolean) => on
  ? askConfirm(t('رقم «{name}» هيختفي من قوائم المتابعة ومش هيتضاف تاني من أي ملف.', { name }), { title: t('طلب ما نكلموش تاني'), ok: t('أيوه، وقّف التواصل'), cancel: t('رجوع'), danger: true })
  : askConfirm(t('رجّع التواصل مع «{name}» بس لو صاحب الرقم هو اللي طلب.', { name }), { title: t('رجّع التواصل'), ok: t('صاحب الرقم طلب كده'), cancel: t('رجوع') });
