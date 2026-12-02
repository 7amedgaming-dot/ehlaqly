'use client';
import { useT } from '@/components/PrefsProvider';

import { useCallback, useEffect, useState } from 'react';
import { call } from '@/lib/sb';

type Flag = { key: string; enabled: boolean; message: string; note: string; updated_at: string };

/**
 * Super admin: feature switches and the maintenance switch (admin_flags / admin_set_flag). A change is a
 * sensitive action (2FA code from the last 15 minutes once the account has one) and goes to the audit log.
 */
export default function AdminFlags() {
  const t = useT();
  const [flags, setFlags] = useState<Flag[] | null>(null);
  const [msgs, setMsgs] = useState<Record<string, string>>({});
  const [key, setKey] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const list = await call<Flag[]>('admin_flags');
      setFlags(list); setMsgs(Object.fromEntries(list.map((f) => [f.key, f.message]))); setErr(null);
    } catch (e) { setErr((e as Error).message); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const set = async (k: string, on: boolean, message: string | null = null) => {
    setBusy(true); setErr(null);
    try { await call('admin_set_flag', { p_key: k, p_enabled: on, p_message: message }); await load(); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  return <section className="card grid gap-3">
    <h2 className="h3">{t('المفاتيح والصيانة')}</h2>
    <p className="muted small">{t('«maintenance» بيوقف الحجز الجديد وتسجيل المحلات الجديدة، وبيظهر الرسالة دي لكل الناس. المحلات بتكمّل مع الحجوزات اللي عندها.')}</p>
    <p className="muted small">{t('مفتاح google_nearby بيتحكّم في نتائج الحلاقين الخارجية. الحصة والاستهلاك في')} <a className="underline" href="https://console.cloud.google.com/google/maps-apis/metrics" target="_blank" rel="noreferrer">Google Cloud</a>.</p>
    {flags?.map((f) => <div className="grid gap-2" key={f.key}>
      <div className="between">
        <span><b dir="ltr">{f.key}</b>{f.note && <span className="muted small"> · {t(f.note)}</span>}</span>
        <button className={`btn sm${f.enabled ? ' danger' : ' ghost'}`} disabled={busy}
          onClick={() => void set(f.key, !f.enabled, f.key === 'maintenance' ? (msgs[f.key] ?? '') : null)}>
          {f.enabled ? t('شغّال · اقفله') : t('مقفول · شغّله')}
        </button>
      </div>
      {f.key === 'maintenance' && <input className="input" value={msgs[f.key] ?? ''} maxLength={300} aria-label={t('رسالة الصيانة')}
        onChange={(e) => setMsgs({ ...msgs, [f.key]: e.target.value })} />}
    </div>)}
    <div className="row">
      <input className="input" dir="ltr" placeholder="new_switch" value={key} onChange={(e) => setKey(e.target.value.toLowerCase().trim())} aria-label={t('مفتاح جديد')} />
      <button className="btn sm ghost" disabled={busy || key.length < 2} onClick={() => void set(key, false).then(() => setKey(''))}>{t('زوّد مفتاح')}</button>
    </div>
    {err && <p className="err" role="alert">{err}</p>}
  </section>;
}
