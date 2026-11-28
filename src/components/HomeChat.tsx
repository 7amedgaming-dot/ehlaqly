'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { call } from '@/lib/sb';
import { useLive } from '@/lib/live';
import Icon from '@/components/Icon';
import SafetyActions from '@/components/SafetyActions';

type Msg = { id: number; mine: boolean; body: string; at: string };

/** In-app chat between the customer and the chosen home-visit barber. Opens only after an offer is chosen. */
export default function HomeChat({ requestId, other }: { requestId: string; other: string }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);

  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const more = await call<Msg[]>('home_messages_list', { p_request: requestId, p_after: 0 });
      const atEnd = !box.current || box.current.scrollHeight - box.current.clientHeight - box.current.scrollTop < 56;
      setMsgs(more);
      if (atEnd) requestAnimationFrame(() => box.current?.scrollTo({ top: box.current.scrollHeight }));
      setErr(null);
    } catch (e) { setErr((e as Error).message); }
  }, [requestId]);
  useLive(load, [{ table: 'mine' }], 15000);

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    setText('');
    try { await call('home_send', { p_request: requestId, p_body: body }); await load(); }
    catch (e2) { setErr((e2 as Error).message); setText(body); }
  };

  return (
    <div className="chat card">
      <b className="chat-head"><Icon name="users" size={18} />الشات مع {other}</b>
      <div className="chat-msgs" ref={box} aria-live="polite">
        {msgs.length ? msgs.map((m) => (
          <div key={m.id} className={`bubble${m.mine ? ' mine' : ''}`}>
            <span>{m.body}</span>
            <time className="muted">{new Date(m.at).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' })}</time>
            {!m.mine && <SafetyActions kind="home" id={m.id} onBlock={() => { setMsgs([]); void load(); }} />}
          </div>
        )) : <span className="muted small text-center">ابدأ الكلام: اتفقوا على العنوان والتفاصيل.</span>}
      </div>
      {err && <p className="err small">{err}</p>}
      <form className="chat-send" onSubmit={send}>
        <input className="input" value={text} onChange={(e) => setText(e.target.value)} placeholder="اكتب رسالة..." aria-label="رسالة" maxLength={1000} />
        <button className="btn" aria-label="ابعت">ابعت</button>
      </form>
    </div>
  );
}
