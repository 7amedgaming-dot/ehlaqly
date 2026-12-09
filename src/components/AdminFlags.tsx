'use client';
import { useT } from '@/components/PrefsProvider';

import { useCallback, useEffect, useState } from 'react';
import { call } from '@/lib/sb';
import { uiLocale } from '@/lib/i18n';
import { askConfirm } from '@/components/Dialogs';

type Flag = { key: string; enabled: boolean; message: string; note: string; rollout_pct?: number; updated_at: string };
type Change = { id: number; at: string; by: string; table: string; key: string; action: string; before: unknown; after: unknown; can_undo: boolean };
const GLOBAL = ['maintenance', 'shops_signup_closed'];
const show = (v: unknown) => { const s = JSON.stringify(v); return s && s.length > 140 ? `${s.slice(0, 140)}…` : s ?? '—'; };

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
  const [history, setHistory] = useState<Change[] | null>(null);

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
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr(null);
    try { await fn(); await load(); if (history) setHistory(await call<Change[]>('admin_config_history')); }
    catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };
  const undo = async (c: Change) => {
    if (!await askConfirm(t('ترجّع «{key}» للي كان عليه قبل التغيير ده؟', { key: c.key }), { title: t('رجوع لإعداد قبل كده'), ok: t('رجّعه'), cancel: t('إلغاء') })) return;
    await run(() => call('admin_config_rollback', { p_audit: c.id }));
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
      {!GLOBAL.includes(f.key) && <label className="row small">{t('بيظهر لـ')}
        <select className="input sm" value={f.rollout_pct ?? 100} disabled={busy} aria-label={t('نسبة الإطلاق')}
          onChange={(e) => void run(() => call('admin_set_flag_rollout', { p_key: f.key, p_pct: Number(e.target.value) }))}>
          {[0, 5, 10, 25, 50, 75, 100].map((p) => <option key={p} value={p}>{p === 100 ? t('كل الناس') : `${p}%`}</option>)}
        </select></label>}
      {f.key === 'maintenance' && <input className="input" value={msgs[f.key] ?? ''} maxLength={300} aria-label={t('رسالة الصيانة')}
        onChange={(e) => setMsgs({ ...msgs, [f.key]: e.target.value })} />}
    </div>)}
    <div className="row">
      <input className="input" dir="ltr" placeholder="new_switch" value={key} onChange={(e) => setKey(e.target.value.toLowerCase().trim())} aria-label={t('مفتاح جديد')} />
      <button className="btn sm ghost" disabled={busy || key.length < 2} onClick={() => void set(key, false).then(() => setKey(''))}>{t('زوّد مفتاح')}</button>
    </div>
    {err && <p className="err" role="alert">{err}</p>}
    <div className="grid gap-2">
      <button type="button" className="link-btn small" onClick={() => void (history ? setHistory(null) : call<Change[]>('admin_config_history').then(setHistory).catch((e) => setErr((e as Error).message)))}>
        {t(history ? 'اخفي تاريخ الإعدادات' : 'تاريخ الإعدادات والرجوع')}</button>
      {history && (!history.length ? <span className="muted small">{t('مفيش تغييرات لسه.')}</span> : history.map((c) => (
        <div key={c.id} className="qitem">
          <div className="qmain" style={{ minWidth: 0 }}><b dir="ltr">{c.key}</b>
            <span className="muted small">{new Date(c.at).toLocaleString(uiLocale(), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Africa/Cairo' })} · {c.by || '—'}</span>
            <span className="small muted" dir="ltr" style={{ overflowWrap: 'anywhere' }}>{show(c.before)} → {show(c.after)}</span></div>
          {c.can_undo && <button className="btn sm ghost" disabled={busy} onClick={() => void undo(c)}>{t('رجّع')}</button>}
        </div>)))}
    </div>
  </section>;
}
