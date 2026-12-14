'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { COUNTRIES, DEFAULT_COUNTRY, toE164 } from '@/lib/phone';
import { onlyDigits } from '@/lib/format';
import { sendCode, verifyUnifiedPhone, registerUnifiedPhone } from '@/lib/sb';
import { useT } from '@/lib/prefs-context';
import { GoogleMark } from '@/components/SocialMarks';
import TermsCheck from '@/components/TermsCheck';

export default function UnifiedPhoneEntry({ onIn, onLegacy, onGoogle, onBarber, guest, google }: {
  onIn: () => Promise<void> | void; onLegacy: () => void; onGoogle: () => Promise<void> | void;
  onBarber?: () => void; guest?: string; google: boolean;
}) {
  const t = useT();
  const [country, setCountry] = useState(DEFAULT_COUNTRY);
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [proof, setProof] = useState('');
  const [agree, setAgree] = useState(false);
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState('');
  const [channel, setChannel] = useState<'sms' | 'whatsapp' | 'beon' | null>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const nameInput = useRef<HTMLInputElement>(null);
  const step = proof ? 'name' : sent ? 'code' : 'phone';
  useEffect(() => { if (wait <= 0) return; const id = setTimeout(() => setWait(w => w - 1), 1000); return () => clearTimeout(id); }, [wait]);
  useEffect(() => { if (step === 'code') codeInput.current?.focus(); if (step === 'name') nameInput.current?.focus(); }, [step]);

  async function run(job: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setError('');
    try { await job(); } catch (e) { setError((e as Error).message); }
    finally { lock.current = false; setBusy(false); }
  }
  async function send() {
    const p = toE164(country, phone);
    if (!p) throw new Error(t('رقم الموبايل مش مظبوط.'));
    const r = await sendCode(p, 'signup');
    if (!r.otp) throw new Error(t('تسجيل الدخول مش متاح دلوقتي.'));
    setSent(p); setChannel(r.channel ?? null); setCode(r.devCode ?? ''); setWait(60);
  }
  async function verify(c: string) {
    const result = await verifyUnifiedPhone(sent, c);
    if (result.step === 'name') { setProof(result.proof); setCode(''); }
    else await onIn();
  }
  function reset() { setSent(''); setCode(''); setProof(''); setName(''); setAgree(false); setError(''); }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    await run(async () => {
      if (step === 'phone') await send();
      else if (step === 'code') { if (code.length !== 6) return; await verify(code); }
      else { if (name.trim().length < 2 || !agree) return; await registerUnifiedPhone(proof, name.trim()); await onIn(); }
    });
  }
  return <section className="auth-card grid gap-4 unified-login" aria-busy={busy}>
    <div className="grid gap-1 text-center">
      <h1 className="onb-title">{t(step === 'phone' ? 'أهلًا بيك في احلقلي' : step === 'code' ? 'تأكيد الكود' : 'كمّل بيانات حسابك')}</h1>
      <p className="muted small" style={{ margin: 0 }}>{t(step === 'phone' ? 'رقم واحد للدخول أو إنشاء الحساب.' : step === 'code' ? 'اكتب الكود اللي وصلك.' : 'اسمك بس عشان نجهز حسابك.')}</p>
    </div>
    <form className="grid gap-3" onSubmit={submit} noValidate>
      {step === 'phone' ? <div className="field"><label htmlFor="unified-phone">{t('رقم الموبايل')}</label>
        <div className="phone-row" dir="ltr">
          <select className="input country" aria-label={t('الدولة')} value={country.code} disabled={busy} onChange={e => setCountry(COUNTRIES.find(c => c.code === e.target.value) ?? DEFAULT_COUNTRY)}>
            {COUNTRIES.map(c => <option value={c.code} key={c.code}>{c.flag} +{c.dial} {t(c.name)}</option>)}
          </select>
          <input id="unified-phone" className="input big num" autoComplete="tel-national" inputMode="tel" placeholder="01xxxxxxxxx" value={phone} disabled={busy} onChange={e => setPhone(onlyDigits(e.target.value, 15))} />
        </div>
      </div> : step === 'code' ? <>
        <p className="note"><span>{t(channel === 'sms' ? 'في رسالة SMS' : 'على واتساب')} · <b dir="ltr">{sent}</b></span></p>
        <div className="field"><label htmlFor="unified-code">{t('الكود')}</label>
          <input ref={codeInput} id="unified-code" className="input big num code-input" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} disabled={busy} value={code} onChange={e => {
            const c = onlyDigits(e.target.value, 6); setCode(c);
            if (c.length === 6) void run(() => verify(c));
          }} placeholder="••••••" />
        </div>
        <button type="button" className="btn ghost sm" disabled={busy || wait > 0} onClick={() => void run(send)}>{wait > 0 ? t('ابعت الكود تاني بعد {n} ثانية', { n: wait }) : t('ابعت الكود تاني')}</button>
      </> : <>
        <div className="field"><label htmlFor="unified-name">{t('اسمك')}</label>
          <input ref={nameInput} id="unified-name" className="input big" autoComplete="name" maxLength={60} value={name} disabled={busy} onChange={e => setName(e.target.value)} />
        </div>
        <TermsCheck id="unified-terms" checked={agree} onChange={setAgree} />
      </>}
      {error && <p className="err-box" role="alert">{t(error)}</p>}
      <button type="submit" className="btn xl" disabled={busy || (step === 'code' && code.length !== 6) || (step === 'name' && (name.trim().length < 2 || !agree))}>{busy ? t('لحظة...') : t(step === 'phone' ? 'كمّل برقم الموبايل' : step === 'code' ? 'تأكيد الكود' : 'ابدأ دلوقتي')}</button>
      {step !== 'phone' && <button type="button" className="link-btn" disabled={busy} onClick={reset}>{t('غيّر الرقم أو ابدأ من الأول')}</button>}
    </form>
    {step === 'phone' && <>
      {guest && <Link className="btn ghost" href={guest}>{t('دخول سريع')}</Link>}
      {google && <button type="button" className="btn ghost social google" disabled={busy} onClick={() => void run(async () => { await onGoogle(); })}><GoogleMark />{t('كمّل بحساب Google')}</button>}
    </>}
    <button type="button" className="link-btn small" disabled={busy} onClick={onLegacy}>{t('الدخول بكلمة السر أو الإيميل')}</button>
    {onBarber && step === 'phone' && <button type="button" className="link-btn small" disabled={busy} onClick={onBarber}>{t('حساب الحلاق')}</button>}
  </section>;
}
