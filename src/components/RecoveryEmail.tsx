'use client';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { call, recoveryEmailConfirm, recoveryEmailStart } from '@/lib/sb';

import { useT } from '@/lib/prefs-context';
import { onlyDigits } from '@/lib/format';

/**
 * The e-mail linked to a phone account, confirmed with a code: it signs in with the same password and
 * gets «نسيت كلمة السر» codes. `bare` = inside «طرق الدخول» (no card of its own).
 */
export default function RecoveryEmail({ bare = false, suggest = '', onChange }: { bare?: boolean; suggest?: string; onChange?: () => void } = {}) {
  const t = useT();
  const [current, setCurrent] = useState<string | null | undefined>(undefined);
  const [on, setOn] = useState(false);
  const [edit, setEdit] = useState(false);
  const [typed, setEmail] = useState<string | null>(null);
  const email = typed ?? suggest;
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);

  useEffect(() => {
    void call<string | null>('my_recovery_email').then(setCurrent).catch(() => setCurrent(null));
    void fetch('/api/otp/send').then((r) => r.json()).then((j: { email?: boolean }) => setOn(!!j.email)).catch(() => {});
  }, []);
  if (current === undefined || (!on && !current)) return null;

  const send = async () => {
    setMsg(null); setBusy(true);
    try { const r = await recoveryEmailStart(email); setSent(true); if (r.devCode) setCode(r.devCode); setMsg({ ok: true, t: t('بعتنا كود من 6 أرقام على الإيميل ده. لو مش لاقيه، بص في الـ Spam.') }); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    setBusy(false);
  };
  const confirm = async () => {
    setMsg(null); setBusy(true);
    try { const r = await recoveryEmailConfirm(code); setCurrent(r.email); setEdit(false); setSent(false); setCode(''); setEmail(''); setMsg({ ok: true, t: t('اتربط الإيميل. تقدر تدخل بيه بنفس كلمة السر، ولو نسيتها هيوصلك عليه كود.') }); onChange?.(); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    setBusy(false);
  };
  const remove = async () => {
    setMsg(null);
    try { await call('recovery_email_remove'); setCurrent(null); onChange?.(); } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
  };

  const Box = bare ? 'div' : 'section';
  return (
    <Box className={bare ? 'grid gap-2' : 'card grid gap-2'} aria-label={t('الإيميل المربوط')}>
      {!bare && <b className="row"><Icon name="key" size={20} />{t('الإيميل المربوط')}</b>}
      {current && !edit ? (
        <div className="between">
          <span className="row"><Icon name="mail" size={18} /><b dir="ltr">{current}</b> <span className="pill ok">{t('متأكد')}</span></span>
          <span className="row"><button type="button" className="link-btn small" onClick={() => setEdit(true)}>{t('غيّره')}</button>
            <button type="button" className="link-btn small" onClick={remove}>{t('شيله')}</button></span>
        </div>
      ) : (
        <>
          {!bare && <span className="muted small">{t('اربط إيميل: تدخل بيه بنفس كلمة السر، ويوصلك عليه كود لو نسيتها.')}</span>}
          {!sent ? (
            <div className="row">
              <input className="input" dir="ltr" type="email" inputMode="email" autoComplete="email" placeholder="name@gmail.com" aria-label="name@gmail.com" value={email} onChange={(e) => setEmail(e.target.value)} />
              <button type="button" className="btn sm" disabled={busy || !email.includes('@')} onClick={send}>{busy ? '...' : t('ابعت كود')}</button>
            </div>
          ) : (
            <div className="row">
              <input className="input num code-input" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••" aria-label="••••••"
                value={code} onChange={(e) => setCode(onlyDigits(e.target.value, 6))} />
              <button type="button" className="btn sm" disabled={busy || code.length !== 6} onClick={confirm}>{busy ? '...' : t('تأكيد')}</button>
            </div>
          )}
          {sent && <button type="button" className="link-btn small" onClick={() => { setSent(false); setCode(''); }}>{t('غيّر الإيميل أو ابعت تاني')}</button>}
        </>
      )}
      {msg && <p className={msg.ok ? 'note ok' : 'err'}><span>{msg.t}</span></p>}
    </Box>
  );
}
