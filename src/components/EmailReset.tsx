'use client';
import { useState } from 'react';
import Icon from '@/components/Icon';
import { emailResetFinish, emailResetStart } from '@/lib/sb';

/** «نسيت كلمة السر»: a 6-digit code to the account's recovery e-mail, then a new password. */
export default function EmailReset({ getPhone, onDone }: { getPhone: () => string | null; onDone: () => void }) {
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [phone, setPhone] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const start = async () => {
    setErr(null);
    const p = getPhone();
    if (!p) return setErr('اكتب رقم موبايلك صح الأول.');
    setBusy(true);
    try { const r = await emailResetStart(p); setPhone(p); setSentTo(r.email); if (r.devCode) setCode(r.devCode); }
    catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  const finish = async () => {
    setErr(null);
    if (password.length < 6) return setErr('كلمة السر لازم تكون 6 حروف أو أرقام على الأقل.');
    setBusy(true);
    try { const signed = await emailResetFinish(phone!, code, password); if (signed) onDone(); else setErr('اتغيرت كلمة السر. ادخل بيها دلوقتي.'); }
    catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };

  return (
    <div className="card grid gap-2">
      {!sentTo ? (
        <>
          <b className="row"><Icon name="chat" size={18} />ابعتلي كود على الإيميل</b>
          <span className="muted small">لو ضفت إيميل استرجاع في «حسابي»، هيوصلك عليه كود.</span>
          <button type="button" className="btn ghost" disabled={busy} onClick={start}>{busy ? 'بنبعت...' : 'ابعت الكود على إيميلي'}</button>
        </>
      ) : (
        <>
          <p className="note ok"><Icon name="check" size={18} /><span>بعتنا كود من 6 أرقام على <b dir="ltr">{sentTo}</b>. لو مش لاقيه، بص في الـ Spam.</span></p>
          <div className="field"><label htmlFor="er-code">الكود</label>
            <input id="er-code" className="input big num code-input" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
              value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="••••••" autoFocus /></div>
          <div className="field"><label htmlFor="er-pass">كلمة السر الجديدة</label>
            <input id="er-pass" className="input big" dir="ltr" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></div>
          <button type="button" className="btn xl" disabled={busy || code.length !== 6} onClick={finish}>{busy ? 'بنغيّر...' : 'غيّر كلمة السر وادخل'}</button>
          <button type="button" className="link-btn small" onClick={() => { setSentTo(null); setCode(''); }}>ابعت كود جديد</button>
        </>
      )}
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  );
}
