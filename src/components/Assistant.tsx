'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import Hamada from '@/components/Hamada';
import Icon from '@/components/Icon';
import { usePrefs } from '@/lib/prefs-context';
import { useSession } from '@/lib/session';
import { call, sb } from '@/lib/sb';
import { aiFlag, ASK_EVENT, type AiAction, type AiReply, type AiRole } from '@/lib/ai';

type Line = { role: 'user' | 'assistant'; content: string; more?: AiReply };

const HELLO: Record<AiRole, string> = {
  admin: 'هساعدك تدير احلقلي وتفهم أرقامه. اسألني عن أي رقم أو قرار.',
  barber: 'هساعدك تدير محلك. اسألني عن المبيعات والأرباح والمخزون، أو خد رأيي.',
  customer: 'هساعدك تلاقي الحلاق المناسب، وتعرف الأسعار والمواعيد ودورك.',
};
const TRY: Record<AiRole, string[]> = {
  admin: ['اعملي تقرير أداء المشروع الشهر ده', 'قارن الشهر ده بالشهر اللي فات وقولي نعمل إيه', 'منين بييجي أكتر محلات جديدة؟'],
  barber: ['اعملي تقرير مبيعات الشهر', 'مين أكتر عامل حقق مبيعات؟', 'إزاي أزوّد أرباحي؟'],
  customer: ['رشحلي حلاق قريب وسعره كويس', 'فاضل كام على دوري؟', 'إزاي أحجز ميعاد؟'],
};

/** «حمادة», the face and name of Ehlaqly AI (owner 2026-12-24): the floating button and the chat. Hidden until the admin turns on this role's switch.
 * It floats on every admin screen, and only in the account for a customer or a barber (owner 2026-12-24): `button` off
 * hides the button but keeps the conversation. */
export default function Assistant({ role, shop, button = true }: { role: AiRole; shop?: string; button?: boolean }) {
  const { ai, t } = usePrefs();
  const [open, setOpen] = useState(false);
  const [lines, setLines] = useState<Line[]>([]);   // shortcut: lives until the page is reloaded, saved history needs its own table
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(ASK_EVENT, show);
    return () => window.removeEventListener(ASK_EVENT, show);
  }, []);
  if (!ai?.includes(aiFlag(role))) return null;
  return <>
    {button && <button type="button" className="ai-fab" onClick={() => setOpen(true)} aria-label={t('اسأل حمادة')} title={t('اسأل حمادة')}><Hamada role={role} size={58} /></button>}
    {open && <Chat role={role} shop={shop} lines={lines} setLines={setLines} onClose={() => setOpen(false)} />}
  </>;
}

function Chat({ role, shop, lines, setLines, onClose }: {
  role: AiRole; shop?: string; lines: Line[]; setLines: React.Dispatch<React.SetStateAction<Line[]>>; onClose: () => void;
}) {
  const { t } = usePrefs();
  const { location, locationSet } = useSession();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const stop = useRef<AbortController | null>(null);
  useEffect(() => () => stop.current?.abort(), []);
  useEffect(() => {
    const log = box.current, end = log?.lastElementChild as HTMLElement | null | undefined;
    // a long answer opens at its first line, anything else at the bottom
    log?.scrollTo({ top: lines.at(-1)?.role === 'assistant' && end ? end.offsetTop - log.offsetTop : log.scrollHeight });
  }, [lines, busy]);

  const send = async (question: string) => {
    const q = question.trim();
    if (!q || busy) return;
    const next: Line[] = [...lines, { role: 'user', content: q }];
    setLines(next); setDraft(''); setErr(null); setBusy(true);
    const ctl = new AbortController(); stop.current = ctl;
    try {
      const { data } = await sb().auth.getSession();
      const r = await fetch('/api/ai/chat', {
        method: 'POST', signal: ctl.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` },
        body: JSON.stringify({
          role, shop, page: window.location.pathname + window.location.hash,
          place: role === 'customer' && locationSet && location ? { lat: location.lat, lng: location.lng } : undefined,
          messages: next.slice(-8).map(({ role: who, content }) => ({ role: who, content })),
        }),
      });
      const j = (await r.json().catch(() => ({}))) as Partial<AiReply> & { error?: string };
      if (!r.ok || !j.reply) throw new Error(j.error || t('مقدرناش نكمل دلوقتي. جرّب تاني.'));
      setLines([...next, { role: 'assistant', content: j.reply, more: j as AiReply }]);
    } catch (e) {
      if (ctl.signal.aborted) return;
      setLines(lines); setDraft(q);   // the question goes back to the box, ready to send again
      setErr(e instanceof TypeError ? t('النت فاصل أو ضعيف. اتأكد من الاتصال وجرّب تاني.') : t((e as Error).message));
    } finally { if (stop.current === ctl) setBusy(false); }
  };
  const submit = (e: FormEvent) => { e.preventDefault(); void send(draft); };
  const last = lines.at(-1);
  const chips = !lines.length ? TRY[role] : last?.more?.followups ?? [];

  return (
    <div className="sheet-back" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <section className="ai-sheet" role="dialog" aria-modal="true" aria-label={t('حمادة')}>
        <header className="ai-head">
          <span className="ai-mark"><Hamada role={role} mood={busy ? 'thinking' : 'idle'} size={46} /></span>
          <span className="ai-title"><b>{t('حمادة')}</b><span className="muted small">{t('مساعدك الذكي من احلقلي')}</span></span>
          {lines.length > 0 && <button type="button" className="btn sm ghost" disabled={busy} onClick={() => { setLines([]); setErr(null); }} aria-label={t('محادثة جديدة')} title={t('محادثة جديدة')}><Icon name="plus" size={18} /></button>}
          <button type="button" data-close className="btn sm ghost" onClick={onClose} aria-label={t('إغلاق')}><Icon name="x" size={18} /></button>
        </header>
        <div className="ai-log" ref={box} role="log" aria-live="polite" aria-label={t('المحادثة')}>
          {!lines.length && <div className="ai-hello"><Hamada role={role} mood="hello" bust size={190} /><b>{t('أهلاً بيك، أنا حمادة')}</b><p className="muted">{t(HELLO[role])}</p></div>}
          {lines.map((l, i) => l.role === 'user'
            ? <p key={i} className="ai-msg mine" dir="auto">{l.content}</p>
            : <div key={i} className="ai-msg"><p dir="auto">{l.content}</p>{l.more && <Extras more={l.more} onClose={onClose} />}<Copy text={l.content} /></div>)}
          {busy && <p className="ai-msg ai-wait muted" role="status"><span className="ai-dots" aria-hidden><i /><i /><i /></span>{t('حمادة بيفكر...')}</p>}
        </div>
        {err && <p className="err small" role="alert">{err}</p>}
        {!busy && chips.length > 0 && <div className="ai-chips">{chips.map((q) => <button key={q} type="button" className="chip" onClick={() => void send(lines.length ? q : t(q))}>{lines.length ? q : t(q)}</button>)}</div>}
        <form className="ai-form" onSubmit={submit}>
          <input className="input" value={draft} maxLength={600} dir="auto" onChange={(e) => setDraft(e.target.value)} placeholder={t('اكتب سؤالك...')} aria-label={t('اكتب سؤالك...')} />
          <button className="btn" disabled={busy || !draft.trim()}>{t('ابعت')}</button>
        </form>
        <p className="muted ai-note">{t('الرد من موديل ذكاء اصطناعي خارجي وممكن يغلط. متكتبش كلمات سر أو أرقام كروت.')}</p>
      </section>
    </div>
  );
}

function Extras({ more, onClose }: { more: AiReply; onClose: () => void }) {
  const { t } = usePrefs();
  return <>
    {more.cards.map((c, i) => <div key={i} className="ai-card">
      <div className="between small"><b>{t(c.title)}</b>{c.period && <span className="muted" dir="ltr">{c.period}</span>}</div>
      <dl>{c.rows.map(([k, v], n) => <div key={n}><dt>{t(k)}</dt><dd className="num">{v}</dd></div>)}</dl>
      <span className="muted ai-note">{t('من بيانات احلقلي الفعلية')}</span>
    </div>)}
    {more.actions.map((a, i) => <ExpenseAction key={i} action={a} />)}
    {more.links.length > 0 && <div className="ai-chips">{more.links.map((l) => <Link key={l.href} className="btn sm ghost" href={l.href} onClick={onClose}>{t(l.label)}</Link>)}</div>}
  </>;
}

/** Saves only on the person's own press, through the same RPC as the accounts screen. One press per card. */
function ExpenseAction({ action: a }: { action: AiAction }) {
  const { t } = usePrefs();
  const [state, setState] = useState<'ask' | 'busy' | 'done' | 'no' | 'failed'>('ask');
  const [err, setErr] = useState('');
  const pressed = useRef(false);
  const save = async () => {
    if (pressed.current) return;
    pressed.current = true; setState('busy');
    try {
      await call('acc_expense_add', { p_shop: a.shop, p_category: a.category, p_amount: a.amount, p_note: a.note });
      setState('done');
    } catch (e) { setErr((e as Error).message); setState('failed'); }
  };
  return <div className="ai-card" role="group" aria-label={t('تسجيل مصروف')}>
    <b>{t('تسجيل مصروف')}</b>
    <dl><div><dt>{t(a.categoryName)}</dt><dd className="num">{a.amount.toLocaleString('en-US')} {t('ج')}</dd></div>{a.note && <div><dt>{t('ملاحظة')}</dt><dd>{a.note}</dd></div>}</dl>
    {(state === 'ask' || state === 'busy') && <div className="row">
      <button type="button" className="btn sm" disabled={state === 'busy'} onClick={() => void save()}>{t('سجّل')}</button>
      <button type="button" className="btn sm ghost" disabled={state === 'busy'} onClick={() => setState('no')}>{t('إلغاء')}</button></div>}
    {state === 'done' && <p className="small" role="status">{t('اتسجل.')}</p>}
    {state === 'no' && <p className="muted small" role="status">{t('ما اتسجلش.')}</p>}
    {/* the save may have reached the database before the line dropped: never offer a second press */}
    {state === 'failed' && <p className="err small" role="alert">{err} {t('راجع المصروفات قبل ما تسجله تاني.')}</p>}
  </div>;
}

function Copy({ text }: { text: string }) {
  const { t } = usePrefs();
  const [done, setDone] = useState(false);
  return <button type="button" className="link-btn ai-note" onClick={() => void navigator.clipboard?.writeText(text).then(() => setDone(true), () => {})}>{t(done ? 'اتنسخ' : 'انسخ الرد')}</button>;
}
