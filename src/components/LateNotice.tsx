'use client';
import { useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import { call } from '@/lib/sb';

/**
 * «هتأخر» (Ehlaqly 2.0 decision 71), for either side of a confirmed booking: 5–30 minutes or another value (1–120),
 * at most 3 times. The other side is told and the chat gets a line; the booking's time never moves.
 */
export default function LateNotice({ group, label, inline = false, onDone }: { group: string; label?: string; inline?: boolean; onDone?: () => void }) {
  const t = useT();
  const [open, setOpen] = useState(inline);
  const [busy, setBusy] = useState(false);
  const [other, setOther] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const send = async (minutes: number) => {
    setBusy(true); setMsg(null);
    try {
      const left = await call<number>('booking_late', { p_group: group, p_minutes: minutes });
      setOpen(inline); setOther('');
      setMsg({ ok: true, t: left > 0 ? t('بلّغنا الطرف التاني إنك هتتأخر {v0} دقيقة.', { v0: minutes }) : t('بلّغناه. دي آخر مرة تقدر تبلّغ منها، بعد كده كلّمه على طول.') });
      onDone?.();
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(false); }
  };
  const n = Number(other);
  return (
    <div className="grid gap-2">
      {open ? (
        <div className="card grid gap-2">
          <b>{t('هتتأخر قد إيه؟')}</b>
          <div className="chips">
            {[5, 10, 15, 20, 30].map((m) => <button key={m} type="button" className="chip" disabled={busy} onClick={() => void send(m)}>{t('{v0} دقيقة', { v0: m })}</button>)}
          </div>
          <form className="chat-send" onSubmit={(e) => { e.preventDefault(); if (n >= 1 && n <= 120) void send(Math.round(n)); }}>
            <input className="input" type="number" inputMode="numeric" min={1} max={120} value={other} onChange={(e) => setOther(e.target.value)}
              aria-label={t('مدة تانية بالدقايق')} placeholder={t('مدة تانية بالدقايق')} />
            <button className="btn" disabled={busy || !(n >= 1 && n <= 120)}>{t('بلّغ')}</button>
          </form>
          {!inline && <button type="button" className="btn ghost sm" onClick={() => setOpen(false)}>{t('إلغاء')}</button>}
        </div>
      ) : (
        <button type="button" className="btn ghost" onClick={() => setOpen(true)}><Icon name="clock" size={20} />{label ?? t('هتأخر')}</button>
      )}
      {msg && <p className={`small ${msg.ok ? 'muted' : 'err'}`} role="status">{msg.t}</p>}
    </div>
  );
}
