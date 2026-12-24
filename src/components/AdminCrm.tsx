'use client';
// Admin 2.0 §10: follow every shop from sign-up to paying and renewing. The stage comes from what the shop did
// (admin_crm); the team adds who follows it, priority, the next follow-up day and contact notes (kept for good).
// WhatsApp templates open a chat with the text ready; nothing is sent automatically.
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { call, sb } from '@/lib/sb';
import { uiLocale } from '@/lib/i18n';
import { bookingWhatsApp } from '@/lib/phone';
import { useT } from '@/lib/prefs-context';
import { Loading } from '@/components/ui';
import AdminTemplates from './AdminTemplates';
import { askDoNotContact } from './AdminLeads';
import Icon from './Icon';
import { CRM_KINDS, CRM_OUTCOMES } from './admin-labels';
import { downloadCsv, toCsv } from './barber/acc-lib';

type Row = { id: string; name: string; area: string; owner: string | null; phone: string | null; dnc?: boolean; stage: string; priority: 'low' | 'normal' | 'high';
  owner_staff: string | null; owner_staff_name: string | null; next_follow_up: string | null; lost_reason: string | null;
  last_note: { kind: string; outcome: string | null; body: string; at: string } | null };
type Note = { id: string; kind: string; outcome: string | null; body: string; at: string; by: string };
type Tpl = { key: string; title: string; text: string };

const CRM_STAGES: [string, string][] = [['incomplete', 'تسجيل مش مكتمل'], ['needs_review', 'محتاج مراجعة'], ['activated', 'اتفعّل'],
  ['trial_unused', 'تجربة ومش بيستخدم'], ['trial', 'في التجربة'], ['paying', 'مشترك'], ['expiring', 'قرب يخلص'], ['ended', 'خلص اشتراكه'],
  ['inactive', 'مش نشط']];
// 4.6ب: ready reasons, so the finance report can group them; another reason can still be typed
const LOST_REASONS = ['السعر', 'مش بيستخدم التطبيق', 'مفيش زباين كفاية من التطبيق', 'صعب في الاستخدام', 'اختار برنامج تاني', 'المحل قفل', 'مش بيرد'];
const PRIORITY: Record<string, string> = { high: 'عالية', normal: 'عادية', low: 'قليلة' };
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
const when = (iso: string) => new Date(iso).toLocaleDateString(uiLocale(), { day: 'numeric', month: 'short', timeZone: 'Africa/Cairo' });

export default function AdminCrm({ canEdit, canAssist = false }: { canEdit: boolean; canAssist?: boolean }) {
  const t = useT();
  const [data, setData] = useState<{ counts: Record<string, number>; due: number; items: Row[] } | null>(null);
  const [view, setView] = useState<'board' | 'table'>('board');
  const [stage, setStage] = useState('');
  const [due, setDue] = useState(false);
  const [mine, setMine] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<Row | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => { void call<{ id: string; name: string }[]>('admin_crm_staff').then(setStaff).catch(() => {}); }, []);
  const load = useCallback(() => call<NonNullable<typeof data>>('admin_crm', { p_stage: stage || null, p_owner: mine, p_due: due, p_q: q.trim() || null })
    .then((d) => { setData(d); setErr(null); }).catch((e) => setErr((e as Error).message)), [stage, mine, due, q]);
  useEffect(() => { const h = setTimeout(() => void load(), 250); return () => clearTimeout(h); }, [load]);
  // Shop id → has a photo. A team member who is not an admin can read only the shops customers see: the rest are unknown, not «no photo».
  const [photos, setPhotos] = useState<Map<string, boolean> | null>(null);
  const [noPhoto, setNoPhoto] = useState(false);
  useEffect(() => { void sb().from('shops').select('id, photos').is('deleted_at', null).limit(1000).then(({ data: rows }) => {
    if (rows) setPhotos(new Map((rows as { id: string; photos: string[] | null }[]).map((s) => [s.id, !!s.photos?.length])));
  }); }, []);
  const stageName = (k: string) => t(CRM_STAGES.find(([s]) => s === k)?.[1] ?? k);
  const card = (r: Row) => (
    <button key={r.id} type="button" className="crm-card" onClick={() => setOpen(r)}>
      <span className="between"><b>{r.name}</b>{r.priority !== 'normal' && <span className={`pill ${r.priority === 'high' ? 'busy' : ''}`}>{t(PRIORITY[r.priority])}</span>}</span>
      <span className="small muted">{[r.area, r.owner].filter(Boolean).join(' · ')}</span>
      {r.next_follow_up && <span className={`small ${r.next_follow_up <= today() ? 'err' : 'muted'}`}><Icon name="clock" size={12} /> {t('متابعة')} {when(r.next_follow_up)}</span>}
      {r.owner_staff_name && <span className="small muted">{t('مع {name}', { name: r.owner_staff_name })}</span>}
      {r.last_note && <span className="small muted crm-last">{t(CRM_KINDS[r.last_note.kind])}{r.last_note.outcome ? ` · ${t(CRM_OUTCOMES[r.last_note.outcome])}` : ''}: {r.last_note.body}</span>}
    </button>
  );
  const all = data?.items ?? [];
  const bare = all.filter((r) => photos?.get(r.id) === false);
  const unknown = photos ? all.filter((r) => !photos.has(r.id)).length : 0;
  const items = noPhoto ? bare : all;
  // Only shops still on screen count as ticked: a new filter must not assign hidden ones.
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const chosen = items.filter((r) => picked.has(r.id)).map((r) => r.id);
  const allPicked = items.length > 0 && chosen.length === items.length;
  const toggle = (id: string) => setPicked((p) => { const next = new Set(p); if (!next.delete(id)) next.add(id); return next; });
  const [assignTo, setAssignTo] = useState('');
  const [assigning, setAssigning] = useState(false);
  const [done, setDone] = useState('');
  const assign = async () => {
    setAssigning(true); setErr(null); setDone('');
    try {
      const count = await call<number>('admin_crm_assign', { p_shops: chosen, p_owner: assignTo === 'none' ? null : assignTo });
      setDone(t('اتحدّث المسؤول لـ{n} محل.', { n: count.toLocaleString(uiLocale()) })); setPicked(new Set()); setAssignTo('');
      await load();
    } catch (e) { setErr((e as Error).message); } finally { setAssigning(false); }
  };
  /** The shops the filters show, with the last contact. */
  const exportCsv = () => {
    const cols = [['name', 'المحل'], ['area', 'المنطقة'], ['owner', 'صاحب المحل'], ['phone', 'الموبايل'], ['stage', 'المرحلة'], ['priority', 'الأولوية'],
      ['next', 'ميعاد المتابعة الجاية'], ['staff', 'المسؤول'], ['reason', 'سبب عدم الاشتراك أو التجديد (لو فيه)'], ['last', 'آخر تواصل'], ['kind', 'نوع التواصل'],
      ['outcome', 'النتيجة'], ['body', 'حصل إيه؟']].map(([key, label]) => ({ key, label: t(label) }));
    downloadCsv(`ehlaqly-crm-${today()}.csv`, toCsv(items.map((r) => ({
      name: r.name, area: r.area, owner: r.owner, phone: r.phone, stage: stageName(r.stage), priority: t(PRIORITY[r.priority]), next: r.next_follow_up,
      staff: r.owner_staff_name, reason: r.lost_reason, last: r.last_note && new Date(r.last_note.at).toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }),
      kind: r.last_note && t(CRM_KINDS[r.last_note.kind]), outcome: r.last_note?.outcome && t(CRM_OUTCOMES[r.last_note.outcome]), body: r.last_note?.body,
    })), cols, { literalText: true }));
  };
  return (
    <section className="card grid gap-3">
      <h2 className="h3 between"><span className="row"><Icon name="users" size={22} />{t('متابعة المحلات')}</span>
        <span className="range-seg" role="tablist" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <button role="tab" aria-selected={view === 'board'} className={view === 'board' ? 'on' : ''} onClick={() => setView('board')}>{t('لوحة')}</button>
          <button role="tab" aria-selected={view === 'table'} className={view === 'table' ? 'on' : ''} onClick={() => setView('table')}>{t('جدول')}</button>
        </span></h2>
      <div className="row wrap gap-2">
        <input className="input sm" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('دوّر باسم المحل أو صاحبه')} aria-label={t('دوّر باسم المحل أو صاحبه')} />
        <button type="button" className={`chip${due ? ' on' : ''}`} aria-pressed={due} onClick={() => setDue(!due)}><Icon name="bell" size={14} />{t('متابعات النهارده')} ({data?.due ?? 0})</button>
        {photos && <button type="button" className={`chip${noPhoto ? ' on' : ''}`} aria-pressed={noPhoto} onClick={() => setNoPhoto(!noPhoto)}><Icon name="camera" size={14} />{t('من غير صورة')} ({bare.length})</button>}
        <select className="input sm" aria-label={t('المسؤول')} value={mine ?? ''} onChange={(e) => setMine(e.target.value || null)}>
          <option value="">{t('كل الفريق')}</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
        {view === 'table' && <select className="input sm" aria-label={t('المرحلة')} value={stage} onChange={(e) => setStage(e.target.value)}>
          <option value="">{t('كل المراحل')}</option>{CRM_STAGES.map(([k, l]) => <option key={k} value={k}>{t(l)} ({data?.counts[k] ?? 0})</option>)}</select>}
        <button type="button" className="chip" disabled={!items.length} onClick={exportCsv}><Icon name="download" size={14} />{t('صدّر CSV')}</button>
        {canEdit && <AdminTemplates kind="crm" />}
        {canEdit && <a className="btn sm ghost" href="#crm?view=leads"><Icon name="users" size={16} />{t('محلات لسه ما سجلتش')}</a>}
        {canEdit && <a className="btn sm ghost" href="#crm?view=sales"><Icon name="chart" size={16} />{t('أرقام فريق المبيعات')}</a>}
        <a className="btn sm ghost" href="#crm?view=health"><Icon name="chart" size={16} />{t('صحة المحلات')}</a>
        <a className="btn sm ghost" href="#crm?view=rules"><Icon name="sliders" size={16} />{t('قواعد المحلات')}</a>
        {canAssist && <a className="btn sm ghost" href="#shops"><Icon name="plus" size={16} />{t('ضيف محل لحلاق')}</a>}
      </div>
      {err && <p className="err">{err}</p>}
      {noPhoto && unknown > 0 && <p className="small muted">{t('{n} محل مش ظاهر للزباين، وصلاحيتك مش بتوضّح صوره، فمش محسوب هنا.', { n: unknown.toLocaleString(uiLocale()) })}</p>}
      {done && <p className="note ok" role="status"><span>{done}</span></p>}
      {canEdit && view === 'table' && chosen.length > 0 && <div className="row wrap gap-2" role="group" aria-label={t('تعيين مسؤول')}>
        <b className="small">{t('{n} محل مختار', { n: chosen.length.toLocaleString(uiLocale()) })}</b>
        <select className="input sm" aria-label={t('المسؤول الجديد')} value={assignTo} onChange={(e) => setAssignTo(e.target.value)}>
          <option value="">{t('اختار المسؤول')}</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}<option value="none">{t('مش متحدد')}</option></select>
        <button type="button" className="btn sm" disabled={!assignTo || assigning} onClick={() => void assign()}>{t('عيّن المسؤول')}</button>
      </div>}
      {!data ? <Loading /> : view === 'board' ? (
        <div className="crm-board" role="region" aria-label={t('لوحة متابعة المحلات')} tabIndex={0}>
          {CRM_STAGES.map(([k, l]) => (
            <div key={k} className="crm-col" role="group" aria-label={t(l)}>
              <b className="between small">{t(l)}<span className="num muted">{items.filter((r) => r.stage === k).length}</span></b>
              {items.filter((r) => r.stage === k).slice(0, 50).map(card)}
            </div>
          ))}
        </div>
      ) : !items.length ? <p className="small muted">{t('مفيش محلات بالشروط دي.')}</p> : (
        <div className="table-wrap" tabIndex={0}><table>
          <thead><tr>{canEdit && <th><input type="checkbox" aria-label={t('اختار كل المحلات اللي ظاهرة')} checked={allPicked} onChange={() => setPicked(new Set(allPicked ? [] : items.map((r) => r.id)))} /></th>}<th>{t('المحل')}</th><th>{t('المرحلة')}</th><th>{t('الأولوية')}</th><th>{t('المتابعة')}</th><th>{t('المسؤول')}</th><th>{t('آخر تواصل')}</th></tr></thead>
          <tbody>{items.map((r) => <tr key={r.id} onClick={() => setOpen(r)} style={{ cursor: 'pointer' }}>
            {canEdit && <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={t('اختار {name}', { name: r.name })} checked={picked.has(r.id)} onChange={() => toggle(r.id)} /></td>}
            <td><button type="button" className="link-row" onClick={() => setOpen(r)}>{r.name}</button></td><td>{stageName(r.stage)}</td><td>{t(PRIORITY[r.priority])}</td>
            <td>{r.next_follow_up ? when(r.next_follow_up) : '—'}</td><td>{r.owner_staff_name ?? '—'}</td>
            <td className="small">{r.last_note ? `${t(CRM_KINDS[r.last_note.kind])} · ${when(r.last_note.at)}` : '—'}</td></tr>)}</tbody>
        </table></div>
      )}
      {/* in a portal: a card can be the containing block of a fixed backdrop on some widths */}
      {open && createPortal(<CrmPanel row={open} staff={staff} canEdit={canEdit} stageName={stageName} onClose={() => setOpen(null)} onSaved={() => void load()} />, document.body)}
    </section>
  );
}

function CrmPanel({ row, staff, canEdit, stageName, onClose, onSaved }: { row: Row; staff: { id: string; name: string }[]; canEdit: boolean;
  stageName: (k: string) => string; onClose: () => void; onSaved: () => void }) {
  const t = useT();
  const [f, setF] = useState({ owner: row.owner_staff ?? '', priority: row.priority, next: row.next_follow_up ?? '', reason: row.lost_reason ?? '' });
  const [note, setNote] = useState({ kind: 'call', outcome: '', body: '' });
  const [notes, setNotes] = useState<Note[] | null>(null);
  const [tpls, setTpls] = useState<Tpl[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const loadNotes = useCallback(() => call<Note[]>('admin_crm_notes', { p_shop: row.id }).then(setNotes).catch(() => setNotes([])), [row.id]);
  useEffect(() => { void loadNotes(); void call<Tpl[]>('admin_crm_templates').then(setTpls).catch(() => {}); }, [loadNotes]);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setMsg(null);
    try { await fn(); setMsg({ ok: true, t: ok }); onSaved(); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(false); }
  };
  const setDnc = async () => {
    if (!await askDoNotContact(t, row.name, !row.dnc)) return;
    await run(async () => { await call('admin_do_not_contact', { p_lead: null, p_shop: row.id, p_on: !row.dnc }); onClose(); }, '');
  };
  const wa = (text: string) => {
    const base = bookingWhatsApp(row.phone);
    if (!base) return null;
    const msgText = text.replaceAll('{name}', row.owner || '').replaceAll('{shop}', row.name);
    return `${base}${base.includes('?') ? '&' : '?'}text=${encodeURIComponent(msgText)}`;
  };
  return (
    <div className="sheet-back drawer-back" onClick={onClose}>
      <aside className="sheet drawer" role="dialog" aria-modal="true" aria-label={row.name} onClick={(e) => e.stopPropagation()}>
        <div className="between"><h2 className="h3">{row.name}</h2>
          <button type="button" className="btn sm ghost" onClick={onClose} aria-label={t('اقفل')}><Icon name="x" size={18} /></button></div>
        <div className="chips"><span className="pill app">{stageName(row.stage)}</span>
          <button type="button" className="chip" onClick={() => window.dispatchEvent(new CustomEvent('admin-shop-detail', { detail: row.id }))}><Icon name="info" size={14} />{t('تفاصيل المحل')}</button>
          {row.phone && <a className="chip" href={`tel:${row.phone}`}><Icon name="phone" size={14} />{t('اتصل')}</a>}</div>
        {row.dnc && <p className="note"><span>{t('صاحب المحل طلب ما نتواصلش معاه، فرقمه مخفي هنا.')}</span></p>}

        {canEdit && <>
          <h3 className="h4">{t('المتابعة')}</h3>
          <label className="field"><span className="small muted">{t('المسؤول')}</span>
            <select className="input" value={f.owner} onChange={(e) => setF({ ...f, owner: e.target.value })}>
              <option value="">{t('مش متحدد')}</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <div className="row">
            <label className="field"><span className="small muted">{t('الأولوية')}</span>
              <select className="input" value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value as Row['priority'] })}>
                {Object.entries(PRIORITY).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select></label>
            <label className="field"><span className="small muted">{t('ميعاد المتابعة الجاية')}</span>
              <input className="input" type="date" min={today()} value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} /></label>
          </div>
          <label className="field"><span className="small muted">{t('سبب عدم الاشتراك أو التجديد (لو فيه)')}</span>
            <input className="input" list="crm-lost-reasons" maxLength={200} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
            <datalist id="crm-lost-reasons">{LOST_REASONS.map((x) => <option key={x} value={x}>{t(x)}</option>)}</datalist></label>
          <button className="btn sm" disabled={busy} onClick={() => void run(() => call('admin_crm_save', { p_shop: row.id, p_owner: f.owner || null,
            p_priority: f.priority, p_next: f.next || null, p_reason: f.reason }), t('اتحفظت المتابعة.'))}>{t('احفظ المتابعة')}</button>

          <h3 className="h4">{t('سجّل تواصل')}</h3>
          <div className="row">
            <select className="input" aria-label={t('نوع التواصل')} value={note.kind} onChange={(e) => setNote({ ...note, kind: e.target.value })}>
              {Object.entries(CRM_KINDS).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>
            <select className="input" aria-label={t('النتيجة')} value={note.outcome} onChange={(e) => setNote({ ...note, outcome: e.target.value })}>
              <option value="">{t('من غير نتيجة')}</option>{Object.entries(CRM_OUTCOMES).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>
          </div>
          <textarea className="input" rows={2} maxLength={1000} placeholder={t('حصل إيه؟')} aria-label={t('حصل إيه؟')} value={note.body} onChange={(e) => setNote({ ...note, body: e.target.value })} />
          <button className="btn sm" disabled={busy || !note.body.trim()} onClick={() => void run(async () => {
            await call('admin_crm_note_add', { p_shop: row.id, p_kind: note.kind, p_outcome: note.outcome || null, p_body: note.body });
            setNote({ ...note, body: '', outcome: '' }); await loadNotes(); }, t('اتسجّل.'))}>{t('سجّل')}</button>
        </>}
        {canEdit && (row.dnc || row.phone) && <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void setDnc()}>{t(row.dnc ? 'رجّع التواصل' : 'طلب ما نكلموش تاني')}</button>}
        {msg && <p className={msg.ok ? 'note' : 'err'} role="status"><span>{msg.t}</span></p>}

        {row.phone && tpls.length > 0 && <>
          <h3 className="h4">{t('رسايل واتساب جاهزة')}</h3>
          <p className="small muted">{t('بتفتح المحادثة والرسالة مكتوبة. انت اللي بتبعتها.')}</p>
          <div className="chips">{tpls.map((x) => { const href = wa(x.text); return href &&
            <a key={x.key} className="chip" href={href} target="_blank" rel="noreferrer"><Icon name="whatsapp" size={14} />{x.title}</a>; })}</div>
        </>}

        <h3 className="h4">{t('سجل التواصل')}</h3>
        {!notes ? <Loading /> : !notes.length ? <p className="small muted">{t('لسه مفيش تواصل متسجّل.')}</p> : <ul className="grid gap-2">
          {notes.map((n) => <li key={n.id} className="small"><b>{t(CRM_KINDS[n.kind])}{n.outcome ? ` · ${t(CRM_OUTCOMES[n.outcome])}` : ''}</b>
            <span className="muted"> · {when(n.at)}{n.by ? ` · ${n.by}` : ''}</span><div>{n.body}</div></li>)}</ul>}
      </aside>
    </div>
  );
}
