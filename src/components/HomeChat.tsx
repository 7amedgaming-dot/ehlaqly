'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { call } from '@/lib/sb';
import Icon from '@/components/Icon';

type Msg = { id: number; mine: boolean; body: string; at: string };

/** In-app chat between the customer and the chosen home-visit barber. Opens only after an offer is chosen. */
export default function HomeChat({ requestId, other }: { requestId: string; other: string }) {
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const last = useRef(0);
  const box = useRef<HTMLDivElement>(null);

  const load = useCallback(async () => {
    try {
      const more = await call<Msg[]>('home_messages_list', { p_request: requestId, p_after: last.current });
      if (more.length) {
        last.current = more[more.length - 1].id;
        setMsgs((m) => [...m, ...more]);
        requestAnimationFrame(() => box.current?.scrollTo({ top: box.current.scrollHeight }));
      }
      setErr(null);
    } catch (e) { setErr((e as Error).message); }
  }, [requestId]);
  useEffect(() => { void load(); const t = setInterval(load, 3000); return () => clearInterval(t); }, [load]);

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
