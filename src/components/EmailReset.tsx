'use client';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import PasswordInput from '@/components/PasswordInput';
import { newPasswordError } from '@/lib/password';
import { emailResetCheck, emailResetFinish, emailResetStart } from '@/lib/sb';
import { useT } from '@/components/PrefsProvider';

/**
 * «نسيت كلمة السر» by e-mail: the number → a 6-digit code to the account's proven e-mail (linked
 * Google, or a confirmed recovery e-mail) → the code → a new password (twice). Every other session
 * of the account ends. The page never says whether the number has an account or an e-mail.
 */
export default function EmailReset({ getPhone, onDone }: { getPhone: () => string | null; onDone: () => void }) {
  const t = useT();
  const [step, setStep] = useState<'start' | 'code' | 'password'>('start');
  const [phone, setPhone] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait((w) => w - 1), 1000); return () => clearTimeout(t); }, [wait]);

  const send = async () => {
    setErr(null);
    const p = step === 'start' ? getPhone() : phone;
    if (!p) return setErr(t('اكتب رقم موبايلك صح الأول.'));
    setBusy(true);
    try {
      const r = await emailResetStart(p);
      setPhone(p); setNote(r.message); setStep('code'); setWait(60); setCode(r.devCode ?? '');
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const check = async () => {
    setErr(null); setBusy(true);
    try { await emailResetCheck(phone!, code); setStep('password'); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const finish = async () => {
    setErr(null);
    const bad = newPasswordError(password, again);
    if (bad) return setErr(bad);
    setBusy(true);
    try { const signed = await emailResetFinish(phone!, code, password); if (signed) onDone(); else setErr(t('اتغيرت كلمة السر. ادخل بيها دلوقتي.')); }
    catch (e) { const er = e as Error & { code?: boolean }; setErr(er.message); if (er.code) setStep('code'); }
    setBusy(false);
  };

  return (
    <div className="card grid gap-2">
      {step === 'start' && (
        <>
          <b className="row"><Icon name="mail" size={18} />{t('ابعتلي كود على الإيميل')}</b>
          <span className="muted small">{t('لو حسابك مربوط بـ Google أو ضفت إيميل استرجاع، هيوصلك عليه كود.')}</span>
          <button type="button" className="btn ghost" disabled={busy} onClick={send}>{busy ? t('بنبعت...') : t('ابعت الكود')}</button>
        </>
      )}
      {step === 'code' && (
        <>
          <p className="note ok"><Icon name="check" size={18} /><span>{note}{' '}{t('لو مش لاقيه، بص في الـ Spam.')}</span></p>
          <div className="field"><label htmlFor="er-code">{t('الكود (6 أرقام، شغال 5 دقايق)')}</label>
            <input id="er-code" className="input big num code-input" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
              value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="••••••" autoFocus /></div>
          <button type="button" className="btn xl" disabled={busy || code.length !== 6} onClick={check}>{busy ? t('لحظة...') : t('تأكيد الكود')}</button>
          <button type="button" className="btn sm ghost" disabled={busy || wait > 0} onClick={send}>
            {wait > 0 ? t('ابعت الكود تاني بعد {n} ثانية', { n: wait }) : t('ابعت الكود تاني')}</button>
        </>
      )}
      {step === 'password' && (
        <>
          <p className="note ok"><Icon name="check" size={18} /><span>{t('الكود صح. اختار كلمة سر جديدة.')}</span></p>
          <div className="field"><label htmlFor="er-pass">{t('كلمة السر الجديدة')}</label>
            <PasswordInput id="er-pass" value={password} onChange={setPassword} show={show} onToggle={() => setShow((x) => !x)} autoComplete="new-password" /></div>
          <div className="field"><label htmlFor="er-again">{t('تأكيد كلمة السر')}</label>
            <PasswordInput id="er-again" value={again} onChange={setAgain} show={show} onToggle={() => setShow((x) => !x)} autoComplete="new-password" /></div>
          <span className="muted small">{t('بعد التغيير هنخرجك من حسابك على أي جهاز تاني.')}</span>
          <button type="button" className="btn xl" disabled={busy} onClick={finish}>{busy ? t('بنغيّر...') : t('غيّر كلمة السر وادخل')}</button>
        </>
      )}
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  );
}
