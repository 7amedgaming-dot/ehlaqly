'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { useT } from '@/components/PrefsProvider';
import { call } from '@/lib/sb';

/** «ساعدنا نطور احلقلي»: a suggestion goes to the team as a support ticket (the same inbox as help requests). */
export default function AccountFeedback() {
  const t = useT();
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const key = useRef<string | null>(null);
  const inputId = useId();
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      key.current ??= crypto.randomUUID();
      await call('support_ticket_create', { p_key: key.current, p_subject: t('اقتراح لتطوير احلقلي'), p_body: body.trim() });
      key.current = null; setBody(''); setMsg({ ok: true, t: t('شكرًا! اقتراحك وصل للفريق.') });
    } catch (x) { setMsg({ ok: false, t: (x as Error).message }); } finally { setBusy(false); }
  };
  return (
    <form className="grid gap-2" onSubmit={send}>
      <label className="small muted" htmlFor={inputId}>{t('قولنا إيه اللي يخلّي احلقلي أحسن ليك.')}</label>
      <textarea id={inputId} className="input" rows={3} maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} />
      <button className="btn sm" disabled={busy || body.trim().length < 3}>{t('ابعت الاقتراح')}</button>
      {msg && <p className={`small ${msg.ok ? 'muted' : 'err'}`} role="status">{msg.t}</p>}
    </form>
  );
}
