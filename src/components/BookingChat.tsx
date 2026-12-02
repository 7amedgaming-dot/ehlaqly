'use client';

import { useId, useRef, useState } from 'react';
import Icon from '@/components/Icon';
import SafetyActions from '@/components/SafetyActions';
import { usePrefs } from '@/components/PrefsProvider';
import { call } from '@/lib/sb';
import { usePoll } from '@/lib/poll';
import { mergeBookingMessages, type BookingMessage } from './booking-chat';

export function useBookingChatBadges(groups: (string | null)[]) {
  const key = [...new Set(groups.filter((id): id is string => !!id))].slice(0, 100).join(',');
  const [result, setResult] = useState<{ key: string; badges: Record<string, boolean> }>();
  usePoll(async () => {
    const badges = await call<Record<string, boolean>>('booking_chat_badges', { p_groups: key.split(',') });
    setResult({ key, badges });
  }, 6000, !!key);
  return result?.key === key ? result.badges : {};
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
  }, 12000, open);
  return <details className="card" onToggle={(e) => setOpen(e.currentTarget.open)}>
    <summary>{t('رسايل الحجوزات اللي خلصت')}</summary>
    {open && <div className="grid gap-2">
      {error && <p className="err" role="alert">{t('مقدرناش نجيب الرسايل. جرّب تاني.')}</p>}
      {recent?.length === 0 && <p className="muted small">{t('مفيش حجوزات خلصت من أقل من ٢٤ ساعة.')}</p>}
      {recent?.map((r) => <div key={r.id} className="grid gap-1"><b>{t(r.name)}</b><BookingChat group={r.id} unread={badges[r.id] ?? false} /></div>)}
    </div>}
  </details>;
}

export default function BookingChat({ group, unread }: { group: string; unread: boolean }) {
  const { t, prefs } = usePrefs();
  const panel = useId();
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<BookingMessage[]>([]);
  const [older, setOlder] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [paging, setPaging] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  const load = async (before?: number) => {
    try {
      const more = await call<BookingMessage[]>('booking_chat_list', { p_group: group, p_before: before ?? null });
      if (before !== undefined || !loaded) setOlder(more.length === 100);
      const atEnd = !box.current || box.current.scrollHeight - box.current.clientHeight - box.current.scrollTop < 56;
      setMessages((current) => before === undefined
        ? [...current.filter((m) => more.length === 100 && m.id < more[0].id), ...more]
        : mergeBookingMessages(current, more));
      setLoaded(true);
      if (before === undefined && atEnd) requestAnimationFrame(() => box.current?.scrollTo({ top: box.current.scrollHeight }));
    } catch (e) { setErr((e as Error).message); }
  };
  usePoll(load, 5000, open);

  const send = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busy || !text.trim()) return;
    setBusy(true); setErr(null);
    try {
      await call('booking_chat_send', { p_group: group, p_body: text });
      setText('');
      await load();
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <div className="grid gap-2">
      <button type="button" className="btn sm ghost" aria-expanded={open} aria-controls={panel}
        aria-label={t(unread && !open ? 'رسايل جديدة' : 'رسايل')} onClick={() => { setOpen(!open); setErr(null); }}>
        <Icon name="chat" size={18} />{t('رسايل')}{unread && !open && <i className="live-dot" aria-hidden="true" />}
      </button>
      {open && <section id={panel} className="chat card" aria-label={t('رسايل الحجز')}>
        {older && <button type="button" className="link-btn" disabled={paging} onClick={async () => {
          setPaging(true); await load(messages[0]?.id); setPaging(false);
        }}>{t('رسايل أقدم')}</button>}
        <div className="chat-msgs" ref={box} role="log" aria-label={t('رسايل الحجز')}>
          {!messages.length && <span className="muted small">{t(loaded ? 'ابدأ الكلام مع الطرف التاني.' : 'بنحمّل الرسايل...')}</span>}
          {messages.map((m) => <div className={`bubble${m.mine ? ' mine' : ''}`} key={m.id}>
            <span dir="auto" style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{t(m.body)}</span>
            <time className="muted" dateTime={m.at}>{new Date(m.at).toLocaleTimeString(prefs.lang === 'ar' ? 'ar-EG' : 'en', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' })}</time>
            {!m.mine && <SafetyActions kind="booking" id={m.id} onBlock={() => { setMessages([]); void load(); }} />}
          </div>)}
        </div>
        {err && <p className="err small" role="alert">{t(err)}</p>}
        <form className="chat-send" onSubmit={send}>
          <input className="input" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} aria-label={t('رسالة')} placeholder={t('اكتب رسالة...')} />
          <button className="btn" disabled={busy || !text.trim()}>{t('ابعت')}</button>
        </form>
      </section>}
    </div>
  );
}
