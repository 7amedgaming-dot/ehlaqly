'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useT } from '@/lib/prefs-context';
import { uiLocale } from '@/lib/i18n';
import { call } from '@/lib/sb';

type Status = 'open' | 'resolved';
type Ticket = { id: string; subject: string; updated_at: string; status: Status };
type Thread = Ticket & { rating?: number | null; can_rate?: boolean; messages: { id: string; body: string; from_staff: boolean; created_at: string }[] };
type Page = { items: Ticket[]; hasMore: boolean };
type Cursor = Pick<Ticket, 'id' | 'updated_at'>;
const stamp = (value: string) => new Date(value).toLocaleString(uiLocale(), {
  timeZone: 'Africa/Cairo', dateStyle: 'short', timeStyle: 'short',
});

export default function SupportTickets({ staff = false }: { staff?: boolean }) {
  const t = useT();
  const [status, setStatus] = useState<Status | ''>(staff ? 'open' : '');
  const [pages, setPages] = useState<Cursor[]>([]);
  const [page, setPage] = useState<Page | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [thread, setThread] = useState<Thread | null>(null);
  const [creating, setCreating] = useState(false);
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refresh, setRefresh] = useState(0);
  const request = useRef<string | null>(null);
  const cursor = pages.at(-1);

  useEffect(() => {
    if (creating) return;
    let current = true;
    setError(null);
    const fail = (err: Error) => { if (current) setError(err.message); };
    if (selected) {
      void call<Thread>('support_ticket_read', { p_ticket: selected }).then(value => { if (current) setThread(value); }).catch(fail);
    } else {
      void call<Page>('support_ticket_list', {
        p_staff: staff, p_status: status || null, p_before_at: cursor?.updated_at ?? null, p_before_id: cursor?.id ?? null,
      }).then(value => { if (current) setPage(value); }).catch(fail);
    }
    return () => { current = false; };
  }, [creating, cursor, refresh, selected, staff, status]);

  const resetForm = () => { request.current = null; setSubject(''); setBody(''); setError(null); };
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true); setError(null);
    try {
      request.current ??= crypto.randomUUID();
      if (creating) {
        setSelected(await call<string>('support_ticket_create', { p_key: request.current, p_subject: subject, p_body: body }));
        setCreating(false); setPages([]);
      } else {
        await call('support_ticket_reply', { p_ticket: selected, p_key: request.current, p_body: body });
      }
      resetForm();
      setRefresh(value => value + 1);
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };

  const changeStatus = async (next: Status) => {
    setBusy(true); setError(null);
    try {
      await call('support_ticket_set_status', { p_ticket: selected, p_status: next });
      setRefresh(value => value + 1);
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };
  const back = () => { setSelected(null); setThread(null); setCreating(false); resetForm(); };
  const statusLabel = (value: Status) => t(value === 'open' ? 'مفتوح' : 'اتحلّ');

  return (
    <section className="grid gap-2" aria-label={t(staff ? 'تذاكر الدعم' : 'طلبات الدعم بتاعتك')}>
      {(creating || selected) ? <>
        <div className="between">
          <button type="button" className="btn sm ghost" onClick={back} disabled={busy}>{t('ارجع للطلبات')}</button>
          {thread && <span className="pill">{statusLabel(thread.status)}</span>}
        </div>
        {creating && <h3 className="h4">{t('طلب دعم جديد')}</h3>}
        {selected && !thread && !error && <p aria-busy="true">{t('بنحمّل...')}</p>}
        {thread && <>
          <h3 className="h4">{thread.subject}</h3>
          {thread.messages.map(message => <article className="card grid gap-1" key={message.id}>
            <div className="between small muted"><b>{t(message.from_staff ? 'فريق الدعم' : 'صاحب الطلب')}</b>
              <time dateTime={message.created_at}>{stamp(message.created_at)}</time></div>
            <p style={{ margin: 0, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>{message.body}</p>
          </article>)}
        </>}
        {(creating || thread?.status === 'open') && <form className="grid gap-2" onSubmit={submit}>
          {creating && <label className="field">{t('عنوان طلب الدعم')}
            <input className="input" required minLength={3} maxLength={120} value={subject} disabled={busy}
              onChange={event => { request.current = null; setSubject(event.target.value); }} />
          </label>}
          <label className="field">{t(creating ? 'اكتب تفاصيل المشكلة' : 'الرد')}
            <textarea className="input" rows={4} required maxLength={3000} value={body} disabled={busy}
              onChange={event => { request.current = null; setBody(event.target.value); }} />
          </label>
          <button type="submit" className="btn sm" disabled={busy || !body.trim() || (creating && subject.trim().length < 3)}>
            {t(creating ? 'ابعت طلب الدعم' : 'ابعت الرد')}
          </button>
        </form>}
        {thread?.can_rate && <RateSupport key={thread.id} ticket={thread.id} saved={thread.rating ?? 0} />}
        {thread && <button type="button" className="btn sm ghost" disabled={busy} onClick={() => void changeStatus(thread.status === 'open' ? 'resolved' : 'open')}>
          {t(thread.status === 'open' ? 'اقفل طلب الدعم' : 'افتح الطلب تاني')}
        </button>}
      </> : <>
        <div className="between"><h3 className="h4">{t(staff ? 'تذاكر الدعم' : 'طلبات الدعم بتاعتك')}</h3>
          {!staff && <button type="button" className="btn sm" onClick={() => { resetForm(); setCreating(true); }}>{t('طلب دعم جديد')}</button>}
        </div>
        {staff && <label className="field">{t('حالة الطلب')}
          <select className="input" value={status} onChange={event => { setStatus(event.target.value as Status | ''); setPages([]); setPage(null); }}>
            <option value="">{t('الكل')}</option>
            <option value="open">{statusLabel('open')}</option>
            <option value="resolved">{statusLabel('resolved')}</option>
          </select>
        </label>}
        {!page && !error && <p aria-busy="true">{t('بنحمّل...')}</p>}
        {page?.items.length === 0 && <p className="muted">{t('مفيش طلبات دعم هنا.')}</p>}
        {page?.items.map(item => <button key={item.id} className="between link-row" type="button" onClick={() => setSelected(item.id)}>
          <span className="grid"><b>{item.subject}</b><time className="small muted" dateTime={item.updated_at}>{stamp(item.updated_at)}</time></span>
          <span className="pill">{statusLabel(item.status)}</span>
        </button>)}
        {(pages.length > 0 || page?.hasMore) && <div className="actions two">
          <button type="button" className="btn sm ghost" disabled={!pages.length} onClick={() => {
            setPages(stack => stack.slice(0, -1)); setPage(null);
          }}>{t('الصفحة السابقة')}</button>
          <button type="button" className="btn sm ghost" disabled={!page?.hasMore} onClick={() => {
            const last = page?.items.at(-1);
            if (last) { setPages(stack => [...stack, last]); setPage(null); }
          }}>{t('الصفحة التالية')}</button>
        </div>}
      </>}
      {error && <p className="err" role="alert">{error}</p>}
    </section>
  );
}

/** 4.5ب: the person who opened the ticket rates the support, once it is closed and the team had answered. */
function RateSupport({ ticket, saved }: { ticket: string; saved: number }) {
  const t = useT();
  const [stars, setStars] = useState(saved);
  const [state, setState] = useState<'idle' | 'busy' | 'done'>('idle');
  const [error, setError] = useState<string | null>(null);
  const save = async () => {
    setState('busy'); setError(null);
    try { await call('support_ticket_rate', { p_ticket: ticket, p_rating: stars }); setState('done'); }
    catch (err) { setError((err as Error).message); setState('idle'); }
  };
  return (
    <fieldset className="card grid gap-2 rate-card" style={{ gridTemplateColumns: 'minmax(0, 1fr)' }} disabled={state === 'busy'}>
      <b id="rate-support">{t('الدعم ساعدك؟ قيّم الخدمة')}</b>
      <div className="star-pick" role="radiogroup" aria-labelledby="rate-support">
        {[1, 2, 3, 4, 5].map((n) => <label key={n} className={`rating-star${n <= stars ? ' on' : ''}`}>
          <input className="sr-only" type="radio" name="rate-support" checked={stars === n}
            aria-label={n === 1 ? t('نجمة واحدة') : t('نجوم التقييم: {n}', { n })} onChange={() => { setStars(n); setState('idle'); }} />
          <span aria-hidden="true">★</span>
        </label>)}
      </div>
      {state === 'done' ? <p className="note" role="status"><span>{t('شكرًا، تقييمك وصل.')}</span></p>
        : <button type="button" className="btn sm" disabled={!stars || state === 'busy'} onClick={() => void save()}>{t('ابعت التقييم')}</button>}
      {error && <p className="err" role="alert"><span>{error}</span></p>}
    </fieldset>
  );
}
