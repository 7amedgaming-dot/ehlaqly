'use client';
import { useCallback, useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import { askConfirm } from '@/components/Dialogs';
import { call } from '@/lib/sb';
import { deviceName } from '@/lib/device-name';

import { uiLocale } from '@/lib/format';
type Session = { id: string; created_at: string; last_seen: string; user_agent: string; ip: string | null; current: boolean };
const when = (iso: string) => new Date(iso).toLocaleString(uiLocale(), { day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });

/**
 * «الأجهزة اللي داخلة على حسابك» (master plan R8.10): every signed-in device, this one marked, and
 * «اخرج منه» for any other. The device can't refresh its sign-in any more; what it has open stops
 * working within the hour (Supabase access tokens live up to 1 hour).
 */
export function MyDevices() {
  const t = useT();
  const [list, setList] = useState<Session[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => call<Session[]>('my_sessions').then(setList).catch((e) => setErr((e as Error).message)), []);
  useEffect(() => { void load(); }, [load]);

  const out = async (s: Session) => {
    if (!(await askConfirm(t('تخرج من حسابك على «{name}»؟', { name: t(deviceName(s.user_agent)) }), { ok: t('اخرج منه'), danger: true }))) return;
    setErr(null);
    try { await call('sign_out_session', { p_session: s.id }); await load(); }
    catch (e) { setErr((e as Error).message); }
  };

  return (
    <section className="card grid gap-2" aria-labelledby="devices-h">
      <b id="devices-h" className="row"><Icon name="phone" size={20} />{t('الأجهزة اللي داخلة على حسابك')}</b>
      {list === null && !err && <span className="small muted">{t('بنحمّل...')}</span>}
      {list?.map((s) => (
        <div key={s.id} className="between">
          <span className="grid">
            <b className="small">{t(deviceName(s.user_agent))}</b>
            <span className="small muted">{t('آخر استخدام')}: {when(s.last_seen)}{s.ip ? <> · <span dir="ltr">{s.ip}</span></> : null}</span>
          </span>
          {s.current ? <span className="pill ok">{t('الجهاز ده')}</span>
            : <button type="button" className="btn sm ghost danger" style={{ width: 'auto' }} onClick={() => void out(s)}><Icon name="logout" size={16} />{t('اخرج منه')}</button>}
        </div>
      ))}
      <span className="small muted">{t('لو شفت جهاز مش بتاعك، اخرج منه وغيّر كلمة السر.')}</span>
      {err && <p className="err" role="alert">{t(err)}</p>}
    </section>
  );
}

/** «نزّل بياناتي» (master plan R8.11): everything احلقلي keeps about you, as one JSON file. */
export function ExportMyData() {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const go = async () => {
    setBusy(true); setMsg(null);
    try {
      const data = await call<unknown>('export_my_data');
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url; a.download = `ehlaqly-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      setMsg({ ok: true, t: t('الملف اتنزّل.') });
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    finally { setBusy(false); }
  };
  return (
    <section className="card grid gap-2">
      <b className="row"><Icon name="download" size={20} />{t('بياناتك')}</b>
      <span className="small muted">{t('نزّل نسخة من كل بياناتك على احلقلي: حسابك وحجوزاتك وتقييماتك ومحلاتك وفواتير الباقة.')}</span>
      <button type="button" className="btn ghost" disabled={busy} onClick={() => void go()}><Icon name="download" size={18} />{t(busy ? 'بنجهّز الملف...' : 'نزّل بياناتي')}</button>
      {msg && <p className={msg.ok ? 'small' : 'err'} role={msg.ok ? 'status' : 'alert'}>{t(msg.t)}</p>}
    </section>
  );
}
