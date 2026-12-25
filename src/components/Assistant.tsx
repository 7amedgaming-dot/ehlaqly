'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import Hamada from '@/components/Hamada';
import Icon from '@/components/Icon';
import { askConfirm } from '@/components/Dialogs';
import { usePrefs } from '@/lib/prefs-context';
import { useSession } from '@/lib/session';
import { call, sb } from '@/lib/sb';
import { aiFlag, ASK_EVENT, type AiAction, type AiLine, type AiReply, type AiRole } from '@/lib/ai';

/** What is on the screen, and the saved chat it belongs to (null until the first answer). */
type Talk = { id: string | null; lines: AiLine[] };
const EMPTY: Talk = { id: null, lines: [] };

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
 * hides the button but keeps the conversation. `preview`: the admin tries the barber's or the customer's one, nothing is saved. */
export default function Assistant({ role, shop, button = true, preview }: { role: AiRole; shop?: string; button?: boolean; preview?: boolean }) {
  const { ai, t } = usePrefs();
  const [open, setOpen] = useState(false);
  const [talk, setTalk] = useState(EMPTY);
  useEffect(() => {
    const show = () => setOpen(true);
    window.addEventListener(ASK_EVENT, show);
    return () => window.removeEventListener(ASK_EVENT, show);
  }, []);
  if (!ai?.includes(aiFlag(preview ? 'admin' : role))) return null;
  return <>
    {button && <button type="button" className="ai-fab" onClick={() => setOpen(true)} aria-label={t('اسأل حمادة')} title={t('اسأل حمادة')}><Hamada role={role} size={58} /></button>}
    {open && <Chat role={role} shop={shop} preview={preview} talk={talk} setTalk={setTalk} onClose={() => setOpen(false)} />}
  </>;
}

function Chat({ role, shop, preview, talk, setTalk, onClose }: { role: AiRole; shop?: string; preview?: boolean; talk: Talk; setTalk: (t: Talk) => void; onClose: () => void }) {
  const { id, lines } = talk;
  const [past, setPast] = useState(false);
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
    const next: AiLine[] = [...lines, { role: 'user', content: q }];
    setTalk({ id, lines: next }); setDraft(''); setErr(null); setBusy(true);
    const ctl = new AbortController(); stop.current = ctl;
    try {
      const { data } = await sb().auth.getSession();
      const r = await fetch('/api/ai/chat', {
        method: 'POST', signal: ctl.signal,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token ?? ''}` },
        body: JSON.stringify({
          role, shop, preview, chat: id, page: window.location.pathname + window.location.hash,
          place: role === 'customer' && locationSet && location ? { lat: location.lat, lng: location.lng } : undefined,
          messages: next.slice(-8).map(({ role: who, content }) => ({ role: who, content })),
        }),
      });
      const j = (await r.json().catch(() => ({}))) as Partial<AiReply> & { error?: string; chat?: string | null };
      if (!r.ok || !j.reply) throw new Error(j.error || t('مقدرناش نكمل دلوقتي. جرّب تاني.'));
      if (j.saved) await new Promise((done) => setTimeout(done, 900 + Math.random() * 900));   // a ready answer is instant: it takes a breath like the others
      if (ctl.signal.aborted) return;
      setTalk({ id: j.chat ?? null, lines: [...next, { role: 'assistant', content: j.reply, more: j as AiReply }] });
    } catch (e) {
      if (ctl.signal.aborted) return;
      setTalk({ id, lines }); setDraft(q);   // the question goes back to the box, ready to send again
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
          {!preview && <button type="button" className="btn sm ghost" disabled={busy} aria-pressed={past} onClick={() => setPast(!past)} aria-label={t('المحادثات السابقة')} title={t('المحادثات السابقة')}><Icon name="clock" size={18} /></button>}
          {lines.length > 0 && <button type="button" className="btn sm ghost" disabled={busy} onClick={() => { setTalk(EMPTY); setErr(null); setPast(false); }} aria-label={t('محادثة جديدة')} title={t('محادثة جديدة')}><Icon name="plus" size={18} /></button>}
          <button type="button" data-close className="btn sm ghost" onClick={onClose} aria-label={t('إغلاق')}><Icon name="x" size={18} /></button>
        </header>
        {past ? <Past role={role} shop={shop} current={id} onOpen={(x) => { setTalk(x); setErr(null); setPast(false); }} onGone={() => setTalk(EMPTY)} /> : <>
        {preview && <p className="note small">{t(role === 'barber' ? 'تجربة للأدمن بس: محل وهمي وأرقام تجريبية، ومفيش حاجة بتتسجل.' : 'تجربة للأدمن بس: المحلات حقيقية والحجوزات من حسابك إنت.')}</p>}
        <div className="ai-log" ref={box} role="log" aria-live="polite" aria-label={t('المحادثة')}>
          {!lines.length && <div className="ai-hello"><Hamada role={role} mood="hello" bust size={190} /><b>{t('أهلاً بيك، أنا حمادة')}</b><p className="muted">{t(HELLO[role])}</p></div>}
          {lines.map((l, i) => l.role === 'user'
            ? <p key={i} className="ai-msg mine" dir="auto">{l.content}</p>
            : <div key={i} className="ai-msg"><p dir="auto">{l.content}</p>{l.more && <Extras more={l.more} demo={preview && role === 'barber'} onClose={onClose} />}<Copy text={l.content} /></div>)}
          {busy && <p className="ai-msg ai-wait muted" role="status"><span className="ai-dots" aria-hidden><i /><i /><i /></span>{t('حمادة بيفكر...')}</p>}
        </div>
        {err && <p className="err small" role="alert">{err}</p>}
        {!busy && chips.length > 0 && <div className="ai-chips">{chips.map((q) => <button key={q} type="button" className="chip" onClick={() => void send(lines.length ? q : t(q))}>{lines.length ? q : t(q)}</button>)}</div>}
        <form className="ai-form" onSubmit={submit}>
          <input className="input" value={draft} maxLength={600} dir="auto" onChange={(e) => setDraft(e.target.value)} placeholder={t('اكتب سؤالك...')} aria-label={t('اكتب سؤالك...')} />
          <button className="btn" disabled={busy || !draft.trim()}>{t('ابعت')}</button>
        </form>
        <p className="muted ai-note">{t('بعض الردود جاهزة، والباقي من موديل ذكاء اصطناعي خارجي وممكن يغلط. متكتبش كلمات سر أو أرقام كروت.')}</p>
        </>}
      </section>
    </div>
  );
}

/** The person's own saved chats: open one to carry on, or delete it for good. */
function Past({ role, shop, current, onOpen, onGone }: { role: AiRole; shop?: string; current: string | null; onOpen: (t: Talk) => void; onGone: () => void }) {
  const { t, prefs } = usePrefs();
  const [chats, setChats] = useState<{ id: string; title: string; at: string }[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let live = true;
    call<NonNullable<typeof chats>>('ai_chats_mine', { p_role: role, p_shop: shop ?? null }).then((x) => { if (live) setChats(x); }, (e: Error) => { if (live) setErr(e.message); });
    return () => { live = false; };
  }, [role, shop]);
  const run = async (work: () => Promise<void>) => {
    setBusy(true); setErr(null);
    try { await work(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const open = (id: string) => run(async () => onOpen({ id, lines: await call<AiLine[]>('ai_chat_open', { p_chat: id }) }));
  const remove = async (id: string) => {
    if (!(await askConfirm(t('تمسح المحادثة دي؟ مش هترجع تاني.'), { ok: t('امسح') }))) return;
    await run(async () => { await call('ai_chat_delete', { p_chat: id }); setChats((x) => x?.filter((c) => c.id !== id) ?? x); if (id === current) onGone(); });
  };
  return <div className="ai-log">
    <b>{t('المحادثات السابقة')}</b>
    {err && <p className="err small" role="alert">{t(err)}</p>}
    {!chats && !err && <p className="muted" role="status">{t('لحظة...')}</p>}
    {chats?.length === 0 && <p className="muted">{t('لسه مفيش محادثات محفوظة.')}</p>}
    {chats?.map((c) => <div key={c.id} className="ai-past">
      <button type="button" disabled={busy} onClick={() => void open(c.id)}><b dir="auto">{c.title}</b>
        <span className="muted small">{new Date(c.at).toLocaleString(prefs.lang === 'en' ? 'en-GB' : 'ar-EG', { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' })}</span></button>
      <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void remove(c.id)} aria-label={`${t('امسح المحادثة')}: ${c.title}`}><Icon name="trash" size={18} /></button>
    </div>)}
    <p className="muted ai-note">{t('بنحفظ آخر 50 محادثة ليك، ومحدش غيرك بيشوفها في التطبيق.')}</p>
  </div>;
}

function Extras({ more, demo, onClose }: { more: AiReply; demo?: boolean; onClose: () => void }) {
  const { t } = usePrefs();
  return <>
    {more.cards.map((c, i) => <div key={i} className="ai-card">
      <div className="between small"><b>{t(c.title)}</b>{c.period && <span className="muted" dir="ltr">{c.period}</span>}</div>
      <dl>{c.rows.map(([k, v], n) => <div key={n}><dt>{t(k)}</dt><dd className="num">{v}</dd></div>)}</dl>
      <span className="muted ai-note">{t(demo ? 'أرقام تجريبية' : 'من بيانات احلقلي الفعلية')}</span>
    </div>)}
    {more.actions.map((a, i) => <ExpenseAction key={i} action={a} demo={demo} />)}
    {more.links.length > 0 && <div className="ai-chips">{more.links.map((l) => <Link key={l.href} className="btn sm ghost" href={l.href} onClick={onClose}>{t(l.label)}</Link>)}</div>}
  </>;
}

/** Saves only on the person's own press, through the same RPC as the accounts screen. One press per card. */
function ExpenseAction({ action: a, demo }: { action: AiAction; demo?: boolean }) {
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
      <button type="button" className="btn sm" disabled={demo || state === 'busy'} onClick={() => void save()}>{t('سجّل')}</button>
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
