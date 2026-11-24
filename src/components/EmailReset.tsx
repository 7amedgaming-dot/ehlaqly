'use client';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import PasswordInput from '@/components/PasswordInput';
import { newPasswordError } from '@/lib/password';
import { emailAccountResetFinish, emailAccountResetStart, emailResetCheck, emailResetFinish, emailResetStart } from '@/lib/sb';

/**
 * «نسيت كلمة السر» by e-mail → a 6-digit code → a new password (twice). Every other session of the
 * account ends. The page never says whether the account or the e-mail exists.
 *  - kind 'phone': the number → the code goes to the account's proven e-mail (linked Google, or a
 *    confirmed recovery e-mail).
 *  - kind 'email': an e-mail account → the code goes to that address.
 */
export default function EmailReset({ kind = 'phone', getTarget, onDone }: {
  kind?: 'phone' | 'email'; getTarget: () => string | null; onDone: () => void;
}) {
  const [step, setStep] = useState<'start' | 'code' | 'password'>('start');
  const [target, setTarget] = useState<string | null>(null);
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
    const t = step === 'start' ? getTarget() : target;
    if (!t) return setErr(kind === 'email' ? 'اكتب إيميلك صح الأول.' : 'اكتب رقم موبايلك صح الأول.');
    setBusy(true);
    try {
      if (kind === 'email') {
        const r = await emailAccountResetStart(t);
        setNote(`لو الإيميل ${r.email} عليه حساب، هيوصله كود.`); setCode(r.devCode ?? '');
      } else {
        const r = await emailResetStart(t);
        setNote(r.message); setCode(r.devCode ?? '');
      }
      setTarget(t); setStep('code'); setWait(60);
    } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const check = async () => {
    setErr(null);
    if (kind === 'email') { setStep('password'); return; }   // checked with the new password
    setBusy(true);
    try { await emailResetCheck(target!, code); setStep('password'); } catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const finish = async () => {
    setErr(null);
    const bad = newPasswordError(password, again);
    if (bad) return setErr(bad);
    setBusy(true);
    try {
      const signed = kind === 'email' ? await emailAccountResetFinish(target!, code, password) : await emailResetFinish(target!, code, password);
      if (signed) onDone(); else setErr('اتغيرت كلمة السر. ادخل بيها دلوقتي.');
    } catch (e) { const er = e as Error & { code?: boolean }; setErr(er.message); if (er.code) setStep('code'); }
    setBusy(false);
  };

  return (
    <div className="card grid gap-2">
      {step === 'start' && (
        <>
          <b className="row"><Icon name="mail" size={18} />ابعتلي كود على الإيميل</b>
          <span className="muted small">{kind === 'email'
            ? 'هنبعت كود على الإيميل ده.'
            : 'لو حسابك مربوط بـ Google أو ضفت إيميل استرجاع، هيوصلك عليه كود.'}</span>
          <button type="button" className="btn ghost" disabled={busy} onClick={send}>{busy ? 'بنبعت...' : 'ابعت الكود'}</button>
        </>
      )}
      {step === 'code' && (
        <>
          <p className="note ok"><Icon name="check" size={18} /><span>{note} لو مش لاقيه، بص في الـ Spam.</span></p>
          <div className="field"><label htmlFor="er-code">الكود (6 أرقام، شغال 5 دقايق)</label>
            <input id="er-code" className="input big num code-input" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
              value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="••••••" autoFocus /></div>
          <button type="button" className="btn xl" disabled={busy || code.length !== 6} onClick={check}>{busy ? 'لحظة...' : 'تأكيد الكود'}</button>
          <button type="button" className="btn sm ghost" disabled={busy || wait > 0} onClick={send}>
            {wait > 0 ? `ابعت الكود تاني بعد ${wait} ثانية` : 'ابعت الكود تاني'}</button>
        </>
      )}
      {step === 'password' && (
        <>
          <p className="note ok"><Icon name="check" size={18} /><span>{kind === 'email' ? 'اختار كلمة سر جديدة.' : 'الكود صح. اختار كلمة سر جديدة.'}</span></p>
          <div className="field"><label htmlFor="er-pass">كلمة السر الجديدة</label>
            <PasswordInput id="er-pass" value={password} onChange={setPassword} show={show} onToggle={() => setShow((x) => !x)} autoComplete="new-password" /></div>
          <div className="field"><label htmlFor="er-again">تأكيد كلمة السر</label>
            <PasswordInput id="er-again" value={again} onChange={setAgain} show={show} onToggle={() => setShow((x) => !x)} autoComplete="new-password" /></div>
          <span className="muted small">بعد التغيير هنخرجك من حسابك على أي جهاز تاني.</span>
          <button type="button" className="btn xl" disabled={busy} onClick={finish}>{busy ? 'بنغيّر...' : 'غيّر كلمة السر وادخل'}</button>
        </>
      )}
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  );
}
