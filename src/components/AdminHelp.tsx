'use client';
import { askConfirm } from '@/components/Dialogs';
import { useCallback, useEffect, useState } from 'react';
import { uiLocale } from '@/lib/i18n';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import { call } from '@/lib/sb';
import { resetSupport } from '@/lib/support-live';
import FaqBot, { FAQ_SECTIONS, type Faq, type FaqSection } from './FaqBot';

type PlanRow = { key: string; name: string };
type Msg = { ok: boolean; t: string } | null;
const AUDIENCE = { all: 'الكل', customer: 'الزباين', barber: 'الحلاقين' } as const;
const EMPTY = { id: null as string | null, section: 'bookings' as FaqSection, audience: 'all' as Faq['audience'], plans: [] as string[],
  q_ar: '', a_ar: '', q_en: '', a_en: '', sort: '100', active: true };

/** «رقم ودعم احلقلي»: the WhatsApp and e-mail every «كلمنا» button uses (master plan R24.3). */
export function AdminSupport() {
  const t = useT();
  const [w, setW] = useState('');
  const [e, setE] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    call<{ whatsapp?: string; email?: string }>('support_contacts').then((s) => { setW(s?.whatsapp ?? ''); setE(s?.email ?? ''); })
      .catch((x) => setMsg({ ok: false, t: (x as Error).message }));
  }, []);
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const s = await call<{ whatsapp?: string; email?: string }>('admin_set_support', { p_whatsapp: w, p_email: e });
      setW(s?.whatsapp ?? ''); setE(s?.email ?? ''); resetSupport();
      setMsg({ ok: true, t: t('اتحفظت وسايل التواصل.') });
    } catch (x) { setMsg({ ok: false, t: (x as Error).message }); }
    finally { setBusy(false); }
  };
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="chat" size={22} />{t('وسايل التواصل مع الدعم')}</h2>
      <span className="muted small">{t('بتظهر في «محتاج مساعدة؟» وفي البوت وفي آخر صفحات الموقع. سيب الخانة فاضية عشان تخفيها.')}</span>
      <label className="grid gap-1 small">{t('واتساب (بكود الدولة)')}
        <input className="input num" dir="ltr" inputMode="tel" placeholder="201012345678" maxLength={20} value={w} onChange={(x) => setW(x.target.value)} /></label>
      <label className="grid gap-1 small">{t('الإيميل')}
        <input className="input" dir="ltr" type="email" placeholder="support@example.com" maxLength={120} value={e} onChange={(x) => setE(x.target.value)} /></label>
      <button className="btn" disabled={busy} onClick={save}>{t('احفظ')}</button>
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status"><span>{msg.t}</span></p>}
    </section>
  );
}

type Video = { title: string; url: string };
const NL = String.fromCharCode(10);

/** «فيديوهات الشرح» in «محتاج مساعدة؟» (master plan R8.9): one per line, «العنوان | اللينك». */
export function AdminHelpVideos() {
  const t = useT();
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const show = (v: Video[]) => setText(v.map((x) => `${x.title} | ${x.url}`).join(NL));
  useEffect(() => { call<Video[]>('help_videos').then(show).catch((x) => setMsg({ ok: false, t: (x as Error).message })); }, []);
  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      const list = text.split(NL).map((l) => l.trim()).filter(Boolean).map((l) => {
        const at = l.lastIndexOf('|');
        return at < 0 ? { title: '', url: l } : { title: l.slice(0, at).trim(), url: l.slice(at + 1).trim() };
      });
      show(await call<Video[]>('admin_set_help_videos', { p_videos: list }));
      setMsg({ ok: true, t: t('اتحفظت الفيديوهات.') });
    } catch (x) { setMsg({ ok: false, t: (x as Error).message }); }
    finally { setBusy(false); }
  };
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="monitor" size={22} />{t('فيديوهات الشرح')}</h2>
      <span className="muted small">{t('كل سطر فيديو: العنوان | اللينك. لينكات يوتيوب أو فيسبوك أو تيك توك أو جوجل درايف. بتظهر في «محتاج مساعدة؟».')}</span>
      <textarea className="input" rows={5} dir="auto" value={text} onChange={(x) => setText(x.target.value)} aria-label={t('فيديوهات الشرح')} />
      <button className="btn" disabled={busy} onClick={save}>{t('احفظ')}</button>
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status"><span>{msg.t}</span></p>}
    </section>
  );
}

/**
 * «الأسئلة الشائعة»: the help bot's questions and answers (master plan R24.2). The admin adds, edits,
 * hides and deletes them, in Arabic (required) and English, for customers, barbers or everyone, and
 * optionally only for some plans. The database checks every rule (migration faq_help_bot).
 */
export default function AdminFaq() {
  const t = useT();
  const [list, setList] = useState<Faq[] | null>(null);
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [f, setF] = useState(EMPTY);
  const [open, setOpen] = useState<FaqSection | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => call<Faq[]>('admin_faq_list').then(setList).catch((e) => setMsg({ ok: false, t: (e as Error).message })), []);
  useEffect(() => { void load(); void call<PlanRow[]>('admin_plans').then(setPlans).catch(() => {}); }, [load]);

  const run = async (fn: () => Promise<unknown>, ok: string) => {
    setBusy(true); setMsg(null);
    try { await fn(); await load(); setMsg({ ok: true, t: ok }); return true; }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); return false; }
    finally { setBusy(false); }
  };
  const save = async () => {
    const ok = await run(() => call('admin_faq_save', {
      p_id: f.id, p_section: f.section, p_audience: f.audience, p_plans: f.audience === 'customer' || !f.plans.length ? null : f.plans,
      p_q_ar: f.q_ar, p_a_ar: f.a_ar, p_q_en: f.q_en, p_a_en: f.a_en, p_sort: Number(f.sort) || 100, p_active: f.active,
    }), f.id ? t('اتعدّل السؤال.') : t('اتضاف السؤال.'));
    if (ok) setF(EMPTY);
  };
  const edit = (q: Faq) => {
    setF({ id: q.id, section: q.section, audience: q.audience, plans: q.plans ?? [], q_ar: q.q_ar, a_ar: q.a_ar,
      q_en: q.q_en ?? '', a_en: q.a_en ?? '', sort: String(q.sort), active: q.active });
    setMsg(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const remove = async (q: Faq) => {
    if (!await askConfirm(`${t('تمسح السؤال')} «${q.q_ar}»؟`, { title: t('حذف السؤال'), note: t('مش هينفع يرجع.'), ok: t('تأكيد الحذف'), cancel: t('إلغاء') })) return;
    void run(() => call('admin_faq_delete', { p_id: q.id }), t('اتمسح السؤال.'));
    if (f.id === q.id) setF(EMPTY);
  };
  const planName = (k: string) => plans.find((p) => p.key === k)?.name ?? k;
  const label = (k: FaqSection) => t(FAQ_SECTIONS.find((s) => s.k === k)!.ar);

  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="chat" size={22} />{t('الأسئلة الشائعة (البوت)')}</h2>
      <span className="muted small">{t('البوت مش ذكاء اصطناعي: الزبون أو الحلاق بيختار القسم والسؤال ويشوف الإجابة اللي هنا. لو مالقاش إجابته بيلاقي زراير الواتساب والإيميل.')}</span>

      <div className="grid gap-2">
        <b>{f.id ? t('تعديل سؤال') : t('سؤال جديد')}</b>
        <div className="row flex-wrap">
          <select className="input" style={{ flex: '1 1 140px' }} aria-label={t('القسم')} value={f.section} onChange={(e) => setF({ ...f, section: e.target.value as FaqSection })}>
            {FAQ_SECTIONS.map((s) => <option key={s.k} value={s.k}>{t(s.ar)}</option>)}
          </select>
          <select className="input" style={{ flex: '1 1 140px' }} aria-label={t('مين يشوفه')} value={f.audience}
            onChange={(e) => setF({ ...f, audience: e.target.value as Faq['audience'] })}>
            {(Object.keys(AUDIENCE) as Faq['audience'][]).map((k) => <option key={k} value={k}>{t(AUDIENCE[k])}</option>)}
          </select>
          <label className="row small" style={{ flex: '0 1 120px' }}>{t('الترتيب')}
            <input className="input num" dir="ltr" inputMode="numeric" maxLength={4} value={f.sort} onChange={(e) => setF({ ...f, sort: e.target.value.replace(/\D/g, '') })} /></label>
        </div>
        {f.audience !== 'customer' && plans.length > 0 && (
          <div className="row flex-wrap small" role="group" aria-label={t('الباقات')}>
            <span className="muted">{t('للحلاقين على:')}</span>
            {plans.map((p) => (
              <label key={p.key} className="row" style={{ gap: 4 }}>
                <input type="checkbox" checked={f.plans.includes(p.key)}
                  onChange={(e) => setF({ ...f, plans: e.target.checked ? [...f.plans, p.key] : f.plans.filter((x) => x !== p.key) })} />{p.name}
              </label>
            ))}
            <span className="muted">{t('(ولا واحدة = كل الباقات)')}</span>
          </div>
        )}
        <input className="input" aria-label={t('السؤال بالعربي')} placeholder={t('السؤال بالعربي')} maxLength={200} value={f.q_ar} onChange={(e) => setF({ ...f, q_ar: e.target.value })} />
        <textarea className="input" rows={3} aria-label={t('الإجابة بالعربي')} placeholder={t('الإجابة بالعربي')} maxLength={2000} value={f.a_ar} onChange={(e) => setF({ ...f, a_ar: e.target.value })} />
        <input className="input" dir="ltr" aria-label="Question in English (optional)" placeholder="Question in English (optional)" maxLength={200} value={f.q_en} onChange={(e) => setF({ ...f, q_en: e.target.value })} />
        <textarea className="input" dir="ltr" rows={3} aria-label="Answer in English (optional)" placeholder="Answer in English (optional)" maxLength={2000} value={f.a_en} onChange={(e) => setF({ ...f, a_en: e.target.value })} />
        <label className="row small"><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />{t('ظاهر في البوت')}</label>
        <div className="row">
          <button className="btn" disabled={busy || f.q_ar.trim().length < 3 || f.a_ar.trim().length < 3} onClick={save}>
            <Icon name={f.id ? 'check' : 'plus'} size={18} />{f.id ? t('احفظ التعديل') : t('ضيف السؤال')}</button>
          {f.id && <button className="btn ghost" disabled={busy} onClick={() => setF(EMPTY)}>{t('إلغاء')}</button>}
        </div>
      </div>
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status"><span>{msg.t}</span></p>}

      {list === null ? <div className="empty">{t('بنحمّل...')}</div> : list.length === 0 ? <span className="muted small">{t('مفيش أسئلة لسه.')}</span> : FAQ_SECTIONS.map((s) => {
        const qs = list.filter((q) => q.section === s.k);
        if (!qs.length) return null;
        return (
          <div key={s.k} className="grid gap-1">
            <button type="button" className="between link-row" aria-expanded={open === s.k} onClick={() => setOpen(open === s.k ? null : s.k)}>
              <b className="row"><Icon name={s.icon} size={18} />{label(s.k)} <span className="muted small">({qs.length.toLocaleString('ar-EG')})</span></b>
              <Icon name="chevron" size={18} /></button>
            {open === s.k && qs.map((q) => (
              <div key={q.id} className="qitem">
                <div className="qmain">
                  <b>{q.q_ar}</b>
                  <span className="muted small">
                    {' · '}{t(AUDIENCE[q.audience])}{q.plans ? ` · ${q.plans.map(planName).join('، ')}` : ''}
                    {q.q_en ? '' : ` · ${t('من غير إنجليزي')}`}{q.active ? '' : ` · ${t('مخفي')}`}
                  </span>
                </div>
                <span className="row">
                  <button className="btn sm ghost" disabled={busy} onClick={() => edit(q)}>{t('عدّل')}</button>
                  <button className="btn sm ghost" disabled={busy} onClick={() => remove(q)}>{t('امسح')}</button>
                </span>
              </div>
            ))}
          </div>
        );
      })}
    </section>
  );
}

type BotState = { enabled: boolean; top: { id: string; q: string; section: FaqSection; n: number }[];
  misses: { id: string; section: FaqSection | null; audience: 'customer' | 'barber'; body: string; at: string }[]; open_misses: number };

/**
 * Admin 2.0 §23: the help bot's controls. On / off, the questions people open most (30 days), the questions it
 * could not answer (no person stored), and a test run of every question, hidden ones too, before they go live.
 */
export function AdminHelpBot() {
  const t = useT();
  const [s, setS] = useState<BotState | null>(null);
  const [msg, setMsg] = useState<Msg>(null);
  const [busy, setBusy] = useState(false);
  const [test, setTest] = useState<'customer' | 'barber' | null>(null);
  const [all, setAll] = useState<Faq[] | null>(null);
  const load = useCallback(() => call<BotState>('admin_help_bot').then((x) => { if (x && 'enabled' in x) setS(x); }).catch((e) => setMsg({ ok: false, t: (e as Error).message })), []);
  useEffect(() => { void load(); }, [load]);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setMsg(null);
    try { await fn(); await load(); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(false); }
  };
  const startTest = (who: 'customer' | 'barber') => {
    setTest(test === who ? null : who);
    if (!all) void call<Faq[]>('admin_faq_list').then(setAll).catch((e) => setMsg({ ok: false, t: (e as Error).message }));
  };
  if (!s) return msg ? <p className="err">{msg.t}</p> : null;
  return (
    <section className="card grid gap-3">
      <h2 className="desk-h"><Icon name="chat" size={22} />{t('مساعد احلقلي (البوت)')}</h2>
      <span className="muted small">{t('البوت بيعرض الإجابات الجاهزة بس، ومش بيغيّر أي حاجة في أي حساب. الأسئلة اللي ماعندوش إجابتها بتتسجل من غير اسم أو رقم.')}</span>
      <label className="row"><input type="checkbox" checked={s.enabled} disabled={busy} onChange={(e) => void run(() => call('admin_help_bot_set', { p_enabled: e.target.checked }))} />
        {t(s.enabled ? 'البوت شغّال للزباين والحلاقين' : 'البوت متوقف (بيظهر واتساب وإيميل بس)')}</label>
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status"><span>{msg.t}</span></p>}
      <div className="grid gap-1"><b>{t('أكتر أسئلة بتتفتح (آخر 30 يوم)')}</b>
        {!s.top.length ? <span className="muted small">{t('لسه مفيش.')}</span> : s.top.map((x) => (
          <div key={x.id} className="between small"><span>{x.q}</span><b className="num">{x.n.toLocaleString(uiLocale())}</b></div>))}
      </div>
      <div className="grid gap-1"><b>{t('أسئلة البوت مالقاش إجابتها')} ({s.open_misses.toLocaleString(uiLocale())})</b>
        {!s.misses.length ? <span className="muted small">{t('مفيش.')}</span> : s.misses.map((m) => (
          <div key={m.id} className="qitem">
            <div className="qmain"><b>{m.body}</b>
              <span className="muted small">{t(m.audience === 'barber' ? 'حلاق' : 'زبون')}{m.section ? ` · ${t(FAQ_SECTIONS.find((x) => x.k === m.section)?.ar ?? m.section)}` : ''} · {new Date(m.at).toLocaleDateString(uiLocale())}</span></div>
            <button className="btn sm ghost" disabled={busy} onClick={() => void run(() => call('admin_faq_miss_handle', { p_id: m.id }))}>{t('اتعامل معاه')}</button>
          </div>))}
      </div>
      <div className="grid gap-2"><b>{t('جرّب البوت قبل النشر')}</b>
        <span className="muted small">{t('التجربة بتعرض كل الأسئلة حتى المخفية، ومش بتتحسب في الإحصائيات.')}</span>
        <div className="chips">
          <button type="button" className={`chip${test === 'customer' ? ' on' : ''}`} onClick={() => startTest('customer')}>{t('زي الزبون')}</button>
          <button type="button" className={`chip${test === 'barber' ? ' on' : ''}`} onClick={() => startTest('barber')}>{t('زي الحلاق')}</button>
        </div>
        {test && all && <FaqBot key={test} audience={test} preview={all.filter((q) => q.audience === 'all' || q.audience === test)} />}
      </div>
    </section>
  );
}
