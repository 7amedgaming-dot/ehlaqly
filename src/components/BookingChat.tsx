'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import Icon from '@/components/Icon';
import SafetyActions from '@/components/SafetyActions';
import LateNotice from '@/components/LateNotice';
import { usePrefs } from '@/components/PrefsProvider';
import { call, sb } from '@/lib/sb';
import { usePoll } from '@/lib/poll';
import { useLive } from '@/lib/live';
import { shrink } from '@/components/barber/ShopEditor';
import { mergeBookingMessages, systemLine, type BookingMessage } from './booking-chat';

type Head = {
  booking_no: number | null; at: string | null; created_at: string; status: string; shop: string; customer: string;
  staff: boolean; open: boolean; closes_at: string | null; arrival: 'none' | 'on_way' | 'arrived' | 'late';
  late_min: number | null; staff_late_min: number | null; can_act: boolean; can_location: boolean; quick: string[];
};
type Pending = { client: string; body: string; failed: boolean };

const STATUS: Record<string, string> = {
  requested: 'قيد التأكيد', booked: 'ميعاد مؤكد', queued: 'في الدور', called: 'الدور جه', serving: 'بيحلق دلوقتي',
  done: 'خلصت', paid: 'خلصت', cancelled: 'اتلغى', rejected: 'اترفض', expired: 'اتقفل', no_show: 'ماجاش',
};
export const ARRIVAL: Record<string, string> = { none: 'لسه ماتحركش', on_way: 'في الطريق', arrived: 'وصل المحل', late: 'هيتأخر' };
const EMOJI = ['👍', '🙏', '😊', '✂️', '💈', '⏰', '📍', '✅'];

/** Unread chat messages per booking (counts). Refreshes when a notification arrives (Realtime), not by polling. */
export function useBookingChatBadges(groups: (string | null)[]) {
  const key = [...new Set(groups.filter((id): id is string => !!id))].slice(0, 100).join(',');
  const [result, setResult] = useState<{ key: string; badges: Record<string, number> }>();
  const load = useCallback(async () => {
    if (!key) return;
    const badges = await call<Record<string, number>>('booking_chat_badges', { p_groups: key.split(',') }).catch(() => null);
    if (badges) setResult({ key, badges });
  }, [key]);
  useLive(load, [{ table: 'mine' }], 60000, !!key);
  return result?.key === key ? result.badges : {};
}

/** Opens a booking's chat in the desk's chat sheet (the queue row, a push link). */
export function openBookingChat(group: string) {
  window.dispatchEvent(new CustomEvent('ehlaqly:booking-chat', { detail: group }));
}

/** The desk's chat sheet: opened by openBookingChat or by a push link (/barber?chat=<booking>). */
export function BookingChatSheet() {
  const { t } = usePrefs();
  const [group, setGroup] = useState<string | null>(null);
  useEffect(() => {
    const id = new URLSearchParams(location.search).get('chat');
    if (id && /^[0-9a-f-]{36}$/.test(id)) setGroup(id);
    const on = (e: Event) => setGroup((e as CustomEvent<string>).detail);
    window.addEventListener('ehlaqly:booking-chat', on);
    return () => window.removeEventListener('ehlaqly:booking-chat', on);
  }, []);
  if (!group) return null;
  return <div className="chat-sheet" role="dialog" aria-modal="false" aria-label={t('رسايل الحجز')}>
    <button type="button" className="btn sm ghost" onClick={() => {
      setGroup(null);
      if (location.search.includes('chat=')) history.replaceState(null, '', location.pathname);
    }}><Icon name="x" size={16} />{t('اقفل')}</button>
    <BookingChat key={group} group={group} unread={0} startOpen />
  </div>;
}

export function RecentBookingChats({ shop }: { shop: string }) {
  const { t } = usePrefs();
  const [open, setOpen] = useState(false);
  const [recent, setRecent] = useState<{ id: string; name: string }[] | null>(null);
  const [error, setError] = useState(false);
  const badges = useBookingChatBadges(open ? recent?.map((r) => r.id) ?? [] : []);
  usePoll(async () => {
    try { setRecent(await call<typeof recent>('shop_recent_booking_chats', { p_shop: shop })); setError(false); }
    catch { setError(true); }
  }, 60000, open);
  return <details className="card" onToggle={(e) => setOpen(e.currentTarget.open)}>
    <summary>{t('رسايل الحجوزات اللي خلصت')}</summary>
    {open && <div className="grid gap-2">
      {error && <p className="err" role="alert">{t('مقدرناش نجيب الرسايل. جرّب تاني.')}</p>}
      {recent?.length === 0 && <p className="muted small">{t('مفيش حجوزات خلصت من أقل من ٢٤ ساعة.')}</p>}
      {recent?.map((r) => <div key={r.id} className="grid gap-1"><b>{t(r.name)}</b><BookingChat group={r.id} unread={badges[r.id] ?? 0} /></div>)}
    </div>}
  </details>;
}

/**
 * One booking's conversation: «تواصل مع الحلاق» on the customer side, «تواصل مع الزبون» on the shop side.
 * New messages, read receipts and arrival changes come through Realtime (booking_chat_events); typing goes through a
 * Realtime broadcast. The database decides who may read or send (booking_chat_access).
 */
export default function BookingChat({ group, unread, startOpen = false, onChange }: {
  group: string; unread: number | boolean; startOpen?: boolean; onChange?: () => void;
}) {
  const { t, prefs } = usePrefs();
  const panel = useId();
  const locale = prefs.lang === 'ar' ? 'ar-EG' : 'en-GB';
  const [open, setOpen] = useState(startOpen);
  const [head, setHead] = useState<Head | null>(null);
  const [messages, setMessages] = useState<BookingMessage[]>([]);
  const [pending, setPending] = useState<Pending[]>([]);
  const [older, setOlder] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [late, setLate] = useState(false);
  const [typing, setTyping] = useState(false);
  const [urls, setUrls] = useState<Record<number, string | null>>({});
  const box = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const typingChannel = useRef<ReturnType<ReturnType<typeof sb>['channel']> | null>(null);
  const lastTyping = useRef(0);
  const draftKey = `chat-draft:${group}`;

  // saved draft
  useEffect(() => { if (open) setText(localStorage.getItem(draftKey) ?? ''); }, [open, draftKey]);
  useEffect(() => {
    if (!open) return;
    if (text) localStorage.setItem(draftKey, text); else localStorage.removeItem(draftKey);
  }, [text, open, draftKey]);

  const load = useCallback(async (before?: number) => {
    try {
      const [h, more] = await Promise.all([
        before === undefined ? call<Head>('booking_chat_head', { p_group: group }) : Promise.resolve(null),
        call<BookingMessage[]>('booking_chat_list', { p_group: group, p_before: before ?? null }),
      ]);
      if (h) setHead(h);
      if (before !== undefined || !loaded) setOlder(more.length === 50);
      const atEnd = !box.current || box.current.scrollHeight - box.current.clientHeight - box.current.scrollTop < 56;
      setMessages((current) => before === undefined
        ? mergeBookingMessages(current.filter((m) => more.length === 50 && m.id < more[0].id), more)
        : mergeBookingMessages(current, more));
      setLoaded(true); setErr(null);
      if (before === undefined && atEnd) requestAnimationFrame(() => box.current?.scrollTo({ top: box.current.scrollHeight }));
    } catch (e) { setErr((e as Error).message); }
  }, [group, loaded]);
  useLive(() => load(), [{ table: 'booking_chat_events', filter: `group_id=eq.${group}` }], 60000, open);

  // «I'm looking at it»: no chat push while the panel is on screen
  usePoll(async () => { await call('booking_chat_seen', { p_group: group, p_viewing: true }).catch(() => undefined); }, 20000, open);
  useEffect(() => {
    if (!open) return;
    return () => { void call('booking_chat_seen', { p_group: group, p_viewing: false }).catch(() => undefined); };
  }, [open, group]);

  // typing indicator: a broadcast, never stored
  useEffect(() => {
    if (!open) return;
    const client = sb();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const channel = client.channel(`typing:${group}`, { config: { broadcast: { self: false } } });
    channel.on('broadcast', { event: 'typing' }, () => {
      setTyping(true); clearTimeout(timer); timer = setTimeout(() => setTyping(false), 5000);
    }).subscribe();
    typingChannel.current = channel;
    return () => { clearTimeout(timer); typingChannel.current = null; void client.removeChannel(channel); };
  }, [open, group]);

  // signed links for photos
  useEffect(() => {
    const need = messages.filter((m) => m.kind === 'image' && !(m.id in urls)).map((m) => m.id);
    if (!need.length) return;
    void (async () => {
      const token = (await sb().auth.getSession()).data.session?.access_token;
      const res = await fetch('/api/booking-chat/image-url', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ group, ids: need }) }).then((r) => r.json()).catch(() => null) as { urls?: Record<number, string | null> } | null;
      setUrls((u) => ({ ...u, ...Object.fromEntries(need.map((id) => [id, res?.urls?.[id] ?? null])) }));
    })();
  }, [messages, urls, group]);

  const typed = (v: string) => {
    setText(v);
    if (Date.now() - lastTyping.current > 3000 && typingChannel.current) {
      lastTyping.current = Date.now();
      void typingChannel.current.send({ type: 'broadcast', event: 'typing', payload: {} });
    }
  };

  const sendText = async (body: string, client = crypto.randomUUID()) => {
    if (!body.trim()) return;
    setPending((p) => [...p.filter((x) => x.client !== client), { client, body, failed: false }]);
    try {
      await call('booking_chat_send', { p_group: group, p_body: body, p_client: client });
      await load();
      setPending((p) => p.filter((x) => x.client !== client));
    } catch (e) {
      setErr((e as Error).message);
      setPending((p) => p.map((x) => x.client === client ? { ...x, failed: true } : x));
    }
  };
  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const body = text.trim();
    if (!body) return;
    setText(''); void sendText(body);
  };
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr(null);
    try { await fn(); await load(); onChange?.(); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  const sendPhoto = (f: File) => act(async () => {
    if (!/^image\//.test(f.type)) throw new Error(t('ابعت صورة JPG أو PNG أو WebP.'));
    const blob = await shrink(f, 1280);
    const form = new FormData();
    form.set('group', group); form.set('client', crypto.randomUUID()); form.set('file', blob, 'photo.jpg');
    const token = (await sb().auth.getSession()).data.session?.access_token;
    const res = await fetch('/api/booking-chat/image', { method: 'POST', body: form, headers: { authorization: `Bearer ${token}` } });
    if (!res.ok) throw new Error((await res.json().catch(() => null))?.error ?? t('مقدرناش نرفع الصورة. جرّب تاني.'));
  });

  const when = (iso: string) => new Date(iso).toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });
  const count = typeof unread === 'number' ? unread : unread ? 1 : 0;
  const label = head?.staff === false ? 'تواصل مع الحلاق' : head?.staff ? 'تواصل مع الزبون' : 'رسايل';
  const tick = (m: BookingMessage) => m.state === 'read' ? '✓✓' : m.state === 'delivered' ? '✓✓' : '✓';

  return (
    <div className="grid gap-2">
      <button type="button" className="btn ghost" aria-expanded={open} aria-controls={panel}
        aria-label={count && !open ? t('{v0} رسايل جديدة', { v0: count }) : t(label)} onClick={() => { setOpen(!open); setErr(null); }}>
        <Icon name="chat" size={18} />{t(label)}{count > 0 && !open && <span className="pill">{count.toLocaleString(locale)}</span>}
      </button>
      {open && <section id={panel} className="chat card" aria-label={t('رسايل الحجز')}>
        {head && <header className="chat-top">
          <div className="grid">
            <b>{head.staff ? t(head.customer) : t(head.shop)}</b>
            <span className="muted small">
              {head.booking_no != null && <>{t('حجز رقم')} <span className="num">{head.booking_no.toLocaleString(locale)}</span> · </>}
              {head.at && new Date(head.at).toLocaleString(locale, { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' })}
              {head.at && ' · '}{t(STATUS[head.status] ?? head.status)}
            </span>
          </div>
          {head.arrival !== 'none' && <span className={`pill${head.arrival === 'late' ? ' warn' : ''}`}>{t(ARRIVAL[head.arrival])}{head.arrival === 'late' && head.late_min ? ` ${head.late_min}′` : ''}</span>}
        </header>}
        {older && <button type="button" className="link-btn" disabled={busy} onClick={() => void act(() => load(messages[0]?.id))}>{t('رسايل أقدم')}</button>}
        <div className="chat-msgs" ref={box} role="log" aria-live="polite" aria-label={t('رسايل الحجز')}>
          {!messages.length && !pending.length && <span className="muted small">{t(loaded ? 'ابدأ الكلام مع الطرف التاني.' : 'بنحمّل الرسايل...')}</span>}
          {messages.map((m) => m.kind === 'system'
            ? <div className="chat-sys" key={m.id}><span dir="auto">{t(...systemLine(m.body ?? ''))}</span> <time dateTime={m.at}>{when(m.at)}</time></div>
            : <div className={`bubble${m.mine ? ' mine' : ''}`} key={m.id}>
              {m.kind === 'image'
                ? (urls[m.id] ? <a href={urls[m.id]!} target="_blank" rel="noreferrer"><img className="chat-img" src={urls[m.id]!} alt={t('صورة')} loading="lazy" /></a>
                  : <span className="muted">{t('📷 صورة')}</span>)
                : m.kind === 'location'
                  ? <a className="row" href={m.body ?? '#'} target="_blank" rel="noreferrer"><Icon name="pin" size={18} />{t('موقع المحل على الخريطة')}</a>
                  : <span dir="auto" style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{m.body}</span>}
              <time dateTime={m.at}>{when(m.at)}{m.mine && m.state && <span className={`chat-tick${m.state === 'read' ? ' read' : ''}`} aria-label={t(m.state === 'read' ? 'اتقرت' : m.state === 'delivered' ? 'وصلت' : 'اتبعتت')}> {tick(m)}</span>}</time>
              {!m.mine && <SafetyActions kind="booking" id={m.id} onBlock={() => { setMessages([]); void load(); }} />}
            </div>)}
          {pending.map((p) => <div className="bubble mine" key={p.client}>
            <span dir="auto" style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{p.body}</span>
            {p.failed
              ? <button type="button" className="link-btn" onClick={() => void sendText(p.body, p.client)}>{t('ماوصلتش. ابعت تاني')}</button>
              : <time className="muted">{t('بتتبعت...')}</time>}
          </div>)}
          {typing && <span className="muted small" role="status">{t(head?.staff ? 'الزبون بيكتب...' : 'المحل بيكتب...')}</span>}
        </div>
        {err && <p className="err small" role="alert">{t(err)}</p>}
        {head && !head.open && <p className="note small">{t('الرسايل اتقفلت للحجز ده. الكلام القديم لسه موجود.')}</p>}
        {head?.open && <>
          {head.closes_at && <p className="muted small">{t('الشات بيقفل {v0}.', { v0: new Date(head.closes_at).toLocaleString(locale, { weekday: 'short', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' }) })}</p>}
          <div className="quick-strip" role="group" aria-label={t('ردود سريعة')}>
            {!head.staff && head.can_act && head.arrival !== 'arrived' && head.arrival !== 'on_way' &&
              <button type="button" className="chip" disabled={busy} onClick={() => void act(() => call('booking_arrival', { p_group: group, p_state: 'on_way' }))}>🚶 {t('أنا في الطريق')}</button>}
            {!head.staff && head.can_act && head.arrival !== 'arrived' &&
              <button type="button" className="chip" disabled={busy} onClick={() => void act(() => call('booking_arrival', { p_group: group, p_state: 'arrived' }))}>📍 {t('وصلت المحل')}</button>}
            {head.can_act !== false && ['booked', 'queued', 'called'].includes(head.status) &&
              <button type="button" className="chip" disabled={busy} onClick={() => setLate(!late)}>⏳ {t('هتأخر')}</button>}
            {head.staff && head.can_location &&
              <button type="button" className="chip" disabled={busy} onClick={() => void act(() => call('booking_chat_send', { p_group: group, p_kind: 'location', p_client: crypto.randomUUID() }))}>📍 {t('إرسال موقع المحل')}</button>}
            {head.quick.map((q) => <button key={q} type="button" className="chip" disabled={busy} onClick={() => void sendText(q)}>{t(q)}</button>)}
          </div>
          {late && <LateNotice group={group} inline onDone={() => { setLate(false); void load(); onChange?.(); }} />}
          <div className="quick-strip" role="group" aria-label={t('إيموجي')}>
            {EMOJI.map((e) => <button key={e} type="button" className="chip emoji" onClick={() => typed(text + e)} aria-label={e}>{e}</button>)}
          </div>
          <form className="chat-send" onSubmit={submit}>
            <input ref={file} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void sendPhoto(f); }} />
            <button type="button" className="btn ghost icon-btn" disabled={busy} onClick={() => file.current?.click()} aria-label={t('ابعت صورة')}><Icon name="camera" size={18} /></button>
            <input className="input" value={text} onChange={(e) => typed(e.target.value)} maxLength={1000} aria-label={t('رسالة')} placeholder={t('اكتب رسالة...')} />
            <button className="btn" disabled={!text.trim()}>{t('ابعت')}</button>
          </form>
        </>}
      </section>}
    </div>
  );
}
