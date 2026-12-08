'use client';
import { useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import { call } from '@/lib/sb';

/** «هتأخر» (Ehlaqly 2.0 decision 71): tell the shop how late, at most 3 times; the shop decides what to do. */
export default function LateNotice({ group, label }: { group: string; label?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const send = async (minutes: number) => {
    setBusy(true); setMsg(null);
    try {
      const left = await call<number>('booking_late', { p_group: group, p_minutes: minutes });
      setOpen(false);
      setMsg({ ok: true, t: left > 0 ? t('بلّغنا المحل إنك هتتأخر {v0} دقيقة.', { v0: minutes }) : t('بلّغنا المحل. دي آخر مرة تقدر تبلّغ منها، بعد كده كلّمه على طول.') });
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); } finally { setBusy(false); }
  };
  return (
    <div className="grid gap-2">
      {open ? (
        <div className="card grid gap-2">
          <b>{t('هتتأخر قد إيه؟')}</b>
          <div className="chips">
            {[5, 10, 15, 20, 30].map((m) => <button key={m} type="button" className="chip" disabled={busy} onClick={() => void send(m)}>{t('{v0} دقيقة', { v0: m })}</button>)}
          </div>
          <button type="button" className="btn ghost sm" onClick={() => setOpen(false)}>{t('إلغاء')}</button>
        </div>
      ) : (
        <button type="button" className="btn ghost" onClick={() => setOpen(true)}><Icon name="clock" size={20} />{label ?? t('هتأخر')}</button>
      )}
      {msg && <p className={`small ${msg.ok ? 'muted' : 'err'}`} role="status">{msg.t}</p>}
    </div>
  );
}
