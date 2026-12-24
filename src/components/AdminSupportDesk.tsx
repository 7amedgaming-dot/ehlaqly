'use client';
// Admin 2.0 §21: the support desk. Same tickets the customer sees («open» / «resolved»); staff add a stage, priority,
// category, who handles it, internal notes the customer never sees, and ready replies. Replies still go through
// support_ticket_reply, so the customer gets them exactly as before.
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { call } from '@/lib/sb';
import { fmtCode, uiLocale } from '@/lib/i18n';
import { useT } from '@/lib/prefs-context';
import { Loading } from '@/components/ui';
import AdminTemplates from './AdminTemplates';
import Icon from './Icon';

type Row = { id: string; no: number; subject: string; stage: string; priority: string; category: string; assignee: string | null; assignee_name: string | null;
  requester: string; requester_role: string; shop: { id: string; shop_code?: number; name: string } | null; created_at: string; updated_at: string; last_from_staff: boolean | null };
type Detail = { id: string; no: number; subject: string; stage: string; priority: string; category: string; assignee: string | null; requester_id: string;
  requester: { name: string; role: string }; shop: { id: string; shop_code?: number; name: string } | null; created_at: string; first_response_at: string | null; resolved_at: string | null; rating?: number | null;
  messages: { id: string; body: string; from_staff: boolean; at: string; by: string | null }[]; notes: { id: string; body: string; at: string; by: string }[] };
type Canned = { key: string; title: string; text: string };
type Report = { opened: number; resolved: number; first_response_min: number | null; resolution_hours: number | null; waiting_first_reply: number; rated?: number; rating_avg?: number | null; by_category: Record<string, number> };

const STAGES: [string, string][] = [['new', 'جديدة'], ['reviewing', 'قيد المراجعة'], ['in_progress', 'قيد التنفيذ'],
  ['waiting_customer', 'مستنية رد العميل'], ['resolved', 'اتحلت'], ['closed', 'مقفولة']];
const PRIORITY: Record<string, string> = { urgent: 'عاجلة', high: 'عالية', normal: 'عادية', low: 'قليلة' };
const CATEGORY: Record<string, string> = { account: 'الحساب', booking: 'حجز', payment: 'دفع واشتراك', shop: 'المحل', technical: 'مشكلة تقنية', other: 'تاني' };
const when = (iso: string) => new Date(iso).toLocaleString(uiLocale(), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' });
const iso = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });

export default function AdminSupportDesk() {
  const t = useT();
  const [f, setF] = useState({ q: '', stage: '', priority: '', category: '', who: '' });
  const [data, setData] = useState<{ counts: Record<string, number>; items: Row[] } | null>(null);
  const [staff, setStaff] = useState<{ id: string; name: string }[]>([]);
  const [open, setOpen] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [report, setReport] = useState<Report | null>(null);
  useEffect(() => {
    void call<{ id: string; name: string }[]>('admin_crm_staff').then(setStaff).catch(() => {});
    void call<Report>('admin_support_report', { p_from: iso(new Date(Date.now() - 29 * 86400000)), p_to: iso(new Date()) })
      .then((r) => { if (r && 'opened' in r) setReport(r); }).catch(() => {});
  }, []);
  const load = useCallback(() => call<NonNullable<typeof data>>('admin_tickets', { p_q: f.q.trim() || null, p_stage: f.stage || null,
    p_priority: f.priority || null, p_category: f.category || null, p_assignee: f.who && f.who !== 'none' ? f.who : null, p_unassigned: f.who === 'none' })
    .then((d) => { if (d?.items) { setData(d); setErr(null); } }).catch((e) => setErr((e as Error).message)), [f]);
  useEffect(() => { const h = setTimeout(() => void load(), 250); return () => clearTimeout(h); }, [load]);
  return (
    <section className="card grid gap-3">
      <div className="between wrap"><h2 className="h3 row"><Icon name="chat" size={22} />{t('طلبات الدعم')}</h2><AdminTemplates kind="support" /></div>
      {report && <div className="kpi-grid">
        <div className="kpi"><b className="num">{report.opened}</b><span>{t('طلب في آخر 30 يوم')}</span></div>
        <div className={`kpi${report.waiting_first_reply ? ' warn' : ''}`}><b className="num">{report.waiting_first_reply}</b><span>{t('مستنية أول رد')}</span></div>
        <div className="kpi"><b className="num">{report.first_response_min ?? '—'}</b><span>{t('متوسط أول رد (دقيقة)')}</span></div>
        <div className="kpi"><b className="num">{report.resolution_hours ?? '—'}</b><span>{t('متوسط وقت الحل (ساعة)')}</span></div>
        {report.rated != null && <div className="kpi" data-kpi="rating"><b className="num">{report.rating_avg ?? '—'}</b><span>{t('رضا العملاء من 5 ({n} تقييم)', { n: report.rated })}</span></div>}
      </div>}
      <div className="chips">
        <button type="button" className={`chip${!f.stage ? ' on' : ''}`} onClick={() => setF({ ...f, stage: '' })}>{t('الكل')}</button>
        {STAGES.map(([k, l]) => <button key={k} type="button" className={`chip${f.stage === k ? ' on' : ''}`} aria-pressed={f.stage === k}
          onClick={() => setF({ ...f, stage: k })}>{t(l)} <b className="num">{data?.counts[k] ?? 0}</b></button>)}
      </div>
      <div className="row wrap gap-2">
        <input className="input sm" type="search" value={f.q} maxLength={80} placeholder={t('رقم الطلب أو العنوان أو الاسم')} aria-label={t('رقم الطلب أو العنوان أو الاسم')} onChange={(e) => setF({ ...f, q: e.target.value })} />
        <select className="input sm" aria-label={t('الأولوية')} value={f.priority} onChange={(e) => setF({ ...f, priority: e.target.value })}>
          <option value="">{t('كل الأولويات')}</option>{Object.entries(PRIORITY).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>
        <select className="input sm" aria-label={t('نوع المشكلة')} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>
          <option value="">{t('كل الأنواع')}</option>{Object.entries(CATEGORY).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>
        <select className="input sm" aria-label={t('المسؤول')} value={f.who} onChange={(e) => setF({ ...f, who: e.target.value })}>
          <option value="">{t('كل الفريق')}</option><option value="none">{t('من غير مسؤول')}</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
      </div>
      {err && <p className="err">{err}</p>}
      {!data ? !err && <Loading /> : !data.items.length ? <p className="muted small">{t('مفيش طلبات بالشروط دي.')}</p> : data.items.map((r) => (
        <button key={r.id} type="button" className="crm-card" onClick={() => setOpen(r.id)}>
          <span className="between"><b>#{r.no} · {r.subject}</b><span className={`pill${r.priority === 'urgent' || r.priority === 'high' ? ' busy' : ''}`}>{t(PRIORITY[r.priority])}</span></span>
          <span className="small muted">{r.requester}{r.shop ? ` · ${r.shop.name}${r.shop.shop_code != null ? ` #${fmtCode(r.shop.shop_code)}` : ''}` : ''} · {t(CATEGORY[r.category])} · {t(STAGES.find(([k]) => k === r.stage)?.[1] ?? r.stage)}</span>
          <span className="small muted">{t('آخر تحديث')} {when(r.updated_at)}{r.assignee_name ? ` · ${t('مع {name}', { name: r.assignee_name })}` : ''}{r.last_from_staff === false ? ` · ${t('مستني رد مننا')}` : ''}</span>
        </button>
      ))}
      {open && createPortal(<TicketPanel id={open} staff={staff} onClose={() => setOpen(null)} onChanged={() => void load()} />, document.body)}
    </section>
  );
}

function TicketPanel({ id, staff, onClose, onChanged }: { id: string; staff: { id: string; name: string }[]; onClose: () => void; onChanged: () => void }) {
  const t = useT();
  const [d, setD] = useState<Detail | null>(null);
  const [form, setForm] = useState({ stage: '', priority: '', category: '', assignee: '' });
  const [reply, setReply] = useState('');
  const [note, setNote] = useState('');
  const [canned, setCanned] = useState<Canned[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const load = useCallback(() => call<Detail>('admin_ticket_detail', { p_ticket: id }).then((x) => {
    setD(x); setForm({ stage: x.stage, priority: x.priority, category: x.category, assignee: x.assignee ?? '' });
  }).catch((e) => setMsg({ ok: false, t: (e as Error).message })), [id]);
  useEffect(() => { void load(); void call<Canned[]>('admin_support_canned').then(setCanned).catch(() => {}); }, [load]);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setMsg(null);
    try { await fn(); await load(); onChanged(); setMsg({ ok: true, t: ok }); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(false); }
  };
  return (
    <div className="sheet-back drawer-back" onClick={onClose}>
      <aside className="sheet drawer" role="dialog" aria-modal="true" aria-label={t('طلب دعم')} onClick={(e) => e.stopPropagation()}>
        <div className="between"><h2 className="h3">{d ? `#${d.no} · ${d.subject}` : t('طلب دعم')}</h2>
          <button type="button" className="btn sm ghost" onClick={onClose} aria-label={t('اقفل')}><Icon name="x" size={18} /></button></div>
        {!d ? <Loading /> : <>
          <div className="chips">
            <span className="chip">{d.requester.name}</span>
            {d.shop && <button type="button" className="chip" onClick={() => window.dispatchEvent(new CustomEvent('admin-shop-detail', { detail: d.shop!.id }))}><Icon name="store" size={14} />{d.shop.name}{d.shop.shop_code != null && ` #${fmtCode(d.shop.shop_code)}`}</button>}
            <span className="chip small">{t('اتفتح')} {when(d.created_at)}</span>
            {d.first_response_at && <span className="chip small">{t('أول رد')} {when(d.first_response_at)}</span>}
            {d.rating != null && <span className="chip small">{t('تقييم العميل: {n} من 5', { n: d.rating })}</span>}
          </div>
          <div className="row wrap gap-2">
            <select className="input sm" aria-label={t('الحالة')} value={form.stage} onChange={(e) => setForm({ ...form, stage: e.target.value })}>
              {STAGES.map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>
            <select className="input sm" aria-label={t('الأولوية')} value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })}>
              {Object.entries(PRIORITY).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>
            <select className="input sm" aria-label={t('نوع المشكلة')} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {Object.entries(CATEGORY).map(([k, l]) => <option key={k} value={k}>{t(l)}</option>)}</select>
            <select className="input sm" aria-label={t('المسؤول')} value={form.assignee} onChange={(e) => setForm({ ...form, assignee: e.target.value })}>
              <option value="">{t('من غير مسؤول')}</option>{staff.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>
            <button type="button" className="btn sm" disabled={busy} onClick={() => void run(() => call('admin_ticket_update', { p_ticket: d.id, p_stage: form.stage,
              p_priority: form.priority, p_category: form.category, p_assignee: form.assignee || null }), t('اتحفظ.'))}>{t('احفظ')}</button>
          </div>
          <h3 className="h4">{t('المحادثة')}</h3>
          <ol className="grid gap-2">{d.messages.map((m) => <li key={m.id} className={`note${m.from_staff ? '' : ' busy'}`} style={{ display: 'grid', gap: 4 }}>
            <span className="small muted">{m.from_staff ? (m.by || t('فريق احلقلي')) : d.requester.name} · {when(m.at)}</span><span style={{ whiteSpace: 'pre-wrap' }}>{m.body}</span></li>)}</ol>
          {d.stage !== 'resolved' && d.stage !== 'closed' && <div className="grid gap-2">
            {canned.length > 0 && <div className="chips">{canned.map((c) => <button key={c.key} type="button" className="chip" onClick={() => setReply(c.text)}>{c.title}</button>)}</div>}
            <textarea className="input" rows={3} maxLength={3000} placeholder={t('ردك على العميل')} aria-label={t('ردك على العميل')} value={reply} onChange={(e) => setReply(e.target.value)} />
            <button type="button" className="btn sm" disabled={busy || !reply.trim()} onClick={() => void run(async () => {
              await call('support_ticket_reply', { p_ticket: d.id, p_key: crypto.randomUUID(), p_body: reply }); setReply(''); }, t('الرد اتبعت.'))}>{t('ابعت الرد')}</button>
          </div>}
          <h3 className="h4">{t('ملاحظات داخلية (العميل مش بيشوفها)')}</h3>
          {d.notes.map((n) => <p key={n.id} className="small"><b>{n.by || t('النظام')}</b> <span className="muted">· {when(n.at)}</span><br />{n.body}</p>)}
          <textarea className="input" rows={2} maxLength={2000} placeholder={t('ملاحظة للفريق')} aria-label={t('ملاحظة للفريق')} value={note} onChange={(e) => setNote(e.target.value)} />
          <button type="button" className="btn sm ghost" disabled={busy || !note.trim()} onClick={() => void run(async () => {
            await call('admin_ticket_note_add', { p_ticket: d.id, p_body: note }); setNote(''); }, t('الملاحظة اتسجلت.'))}>{t('سجّل الملاحظة')}</button>
          {msg && <p className={msg.ok ? 'note' : 'err'} role="status"><span>{msg.t}</span></p>}
        </>}
      </aside>
    </div>
  );
}
