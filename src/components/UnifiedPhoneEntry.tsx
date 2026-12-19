'use client';
import Link from 'next/link';
import Image from 'next/image';
import LogoMark from '@/components/Logo';
import './login-logo.css';
import { useEffect, useRef, useState } from 'react';
import { COUNTRIES, DEFAULT_COUNTRY, toE164 } from '@/lib/phone';
import { onlyDigits } from '@/lib/format';
import { newPasswordError } from '@/lib/password';
import { newKey, track } from '@/lib/pixel';
import { sendCode, signUpPhone, signInPhone, whoami, type Role } from '@/lib/sb';
import Icon from '@/components/Icon';
import { useT } from '@/lib/prefs-context';
import { GoogleMark } from '@/components/SocialMarks';
import PasswordInput from '@/components/PasswordInput';

/**
 * Owner decision 2026-12-15: sign in with phone → password; OTP for registration only here.
 * Password recovery uses the existing reset flow; no account lookup before authentication.
 */
export default function UnifiedPhoneEntry({ onIn, onLegacy, onGoogle, onForgot, initialRole = null, guest, google, startSignup = false, legacyLabel = 'الدخول بالإيميل' }: {
  onIn: (role: Role) => Promise<void> | void; onLegacy: () => void; onGoogle: () => Promise<void> | void;
  onForgot?: (country: typeof DEFAULT_COUNTRY, phone: string) => void;
  initialRole?: Role | null; guest?: string; google: boolean; startSignup?: boolean; legacyLabel?: string;
}) {
  const t = useT();
  const [started, setStarted] = useState(!guest);
  const [signup, setSignup] = useState(startSignup);
  const phoneInput = useRef<HTMLInputElement>(null);
  const [country, setCountry] = useState(DEFAULT_COUNTRY);
  const [phone, setPhone] = useState('');
  const [sent, setSent] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [accountRole, setAccountRole] = useState<Role | null>(initialRole);
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [passwordStep, setPasswordStep] = useState(false);
  const [loginPhone, setLoginPhone] = useState('');
  const [shopOnly, setShopOnly] = useState(false);   // came from «سجّل محلك»: no account-type choice
  const [wait, setWait] = useState(0);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const [error, setError] = useState('');
  const [channel, setChannel] = useState<'sms' | 'whatsapp' | 'beon' | null>(null);
  const codeInput = useRef<HTMLInputElement>(null);
  const step = sent ? 'code' : signup ? 'signup' : passwordStep ? 'password' : started ? 'phone' : 'welcome';
  const details = step === 'signup';
  const barberWelcome = initialRole === 'barber';
  useEffect(() => { if (wait <= 0) return; const id = setTimeout(() => setWait(w => w - 1), 1000); return () => clearTimeout(id); }, [wait]);
  useEffect(() => { if (step === 'phone' && guest) phoneInput.current?.focus(); if (step === 'code') codeInput.current?.focus(); }, [step, guest]);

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
    if (!signup || !accountRole) return;
    await signUpPhone({ name: name.trim(), phone: sent, password, role: accountRole, code: c });
    await registered(accountRole);
  }
  async function registered(role: Role) {
    track('CompleteRegistration', newKey(), { role, method: 'phone' });
    await onIn(role);
  }
  function reset() {
    setSent(''); setCode(''); setError('');
    if (signup) return;   // back to the form as it was filled
    setPasswordStep(false); setLoginPhone(''); setPassword(''); setShow(false);
  }
  function openSignup(on: boolean) { setSignup(on); setError(''); setPassword(''); setPasswordStep(false); setLoginPhone(''); }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    await run(async () => {
      if (step === 'phone') {
        const p = toE164(country, phone);
        if (!p) throw new Error(t('رقم الموبايل مش مظبوط.'));
        setLoginPhone(p); setPasswordStep(true); setPassword('');
      } else if (step === 'password') {
        if (!password) throw new Error(t('اكتب كلمة السر.'));
        await signInPhone(loginPhone, password);
        const me = await whoami();
        if (me?.is_admin) { window.location.assign('/admin'); return; }
        if (me?.role !== 'customer' && me?.role !== 'barber') throw new Error(t('تسجيل الدخول مش متاح دلوقتي.'));
        await onIn(me.role);
      }
      else if (step === 'code') { if (code.length !== 6) return; await verify(code); }
      else {
        if (name.trim().length < 2 || !accountRole) return;
        const bad = newPasswordError(password, password);
        if (bad) throw new Error(bad);
        await send();
      }
    });
  }
  if (step === 'welcome') return <section className="auth-card unified-login unified-welcome" aria-busy={busy}>
    <div className="unified-hero">
      <div className="unified-hero-brand">
        <span className="login-logo-scene" aria-hidden="true">
          <Image className="unified-hero-logo" src="/brand/logo.png" alt="" width={112} height={112} priority />
          <span className="login-logo-vector"><LogoMark size={112} stemId="login-logo-stem" /></span>
          <span className="login-logo-pole"><i /><b /><i /></span>
        </span>
        <span className="unified-hero-name">{t('احلقلي')}</span>
      </div>
      <h1 className="onb-title">{t('أهلًا بيك!')}</h1>
      <p>{t(initialRole === 'barber' ? 'سجّل محلك واستقبل حجوزاتك بسهولة' : 'احجز عند أفضل الحلاقين في منطقتك')}</p>
    </div>
    <div className="grid gap-2.5 unified-actions">
      <button type="button" className="btn xl unified-primary" onClick={() => setStarted(true)}><Icon name="phone" size={20} />{t('المتابعة برقم الموبايل')}</button>
      {/* «دخول سريع» is for customers only: straight into the app, no extra screen */}
      {guest && !barberWelcome && <Link className="btn ghost xl" href={guest}><Icon name="user" size={20} />{t('دخول سريع')}</Link>}
      {google && <button type="button" className="btn ghost xl social google" disabled={busy} onClick={() => void run(async () => { await onGoogle(); })}><GoogleMark />{t('كمّل بحساب Google')}</button>}
      {!barberWelcome && <button type="button" className="btn ghost xl" onClick={() => { setAccountRole('barber'); setShopOnly(true); openSignup(true); }}><Icon name="scissors" size={20} />{t('سجّل محلك')}</button>}
      {error && <p className="err-box" role="alert">{t(error)}</p>}
      {!barberWelcome && <button type="button" className="link-btn small" disabled={busy} onClick={onLegacy}>{t(legacyLabel)}</button>}
      <p className="muted small text-center unified-policy"><Link href="/terms">{t('الشروط')}</Link> · <Link href="/privacy">{t('سياسة الخصوصية')}</Link></p>
    </div>
  </section>;
  const phoneField = <div className="field"><label htmlFor="unified-phone">{t('رقم الموبايل')}</label>
    <div className="phone-row" dir="ltr">
      <select className="input country" aria-label={t('الدولة')} value={country.code} disabled={busy} onChange={e => setCountry(COUNTRIES.find(c => c.code === e.target.value) ?? DEFAULT_COUNTRY)}>
        {COUNTRIES.map(c => <option value={c.code} key={c.code}>{c.flag} +{c.dial} {t(c.name)}</option>)}
      </select>
      <input ref={phoneInput} id="unified-phone" className="input big num" autoComplete="tel-national" inputMode="tel" placeholder="01xxxxxxxxx" value={phone} disabled={busy} onChange={e => setPhone(onlyDigits(e.target.value, 15))} />
    </div>
  </div>;
  return <section key={step} className="auth-card grid gap-4 unified-login unified-step" aria-busy={busy}>
    {guest && <button type="button" className="back unified-back" disabled={busy} onClick={() => { if (step === 'phone' || step === 'signup') { openSignup(false); setStarted(false); } else reset(); }}><Icon name="arrowBack" size={20} />{t('رجوع')}</button>}
    <div className="grid gap-2 text-center unified-heading">
      <span className="who-ico sm"><Icon name={step === 'phone' ? 'phone' : step === 'code' || step === 'password' ? 'shield' : 'user'} size={30} /></span>
      <h1 className="onb-title">{t(step === 'phone' ? 'أدخل رقم الموبايل' : step === 'code' ? 'أدخل كود التحقق' : step === 'signup' ? 'حساب جديد' : 'كلمة السر')}</h1>
      <p className="muted small" style={{ margin: 0 }}>{t(step === 'signup' ? 'هنبعتلك كود عشان نتأكد من رقمك.' : step === 'code' ? 'اكتب الكود اللي وصلك.' : step === 'password' ? 'اكتب كلمة السر.' : 'أدخل رقم الموبايل')}</p>
    </div>
    <form className="grid gap-3" onSubmit={submit} noValidate>
      {step === 'phone' ? phoneField : step === 'password' ? <>
        <p className="note"><b dir="ltr">{loginPhone}</b></p>
        <div className="field"><label htmlFor="unified-pass">{t('كلمة السر')}</label>
          <PasswordInput id="unified-pass" value={password} onChange={setPassword} show={show} onToggle={() => setShow(x => !x)} autoComplete="current-password" />
        </div>
      </> : step === 'code' ? <>
        <p className="note"><span>{t(channel === 'sms' ? 'في رسالة SMS' : 'على واتساب')} · <b dir="ltr">{sent}</b></span></p>
        <div className="field"><label htmlFor="unified-code">{t('الكود')}</label>
          <div className="unified-otp" dir="ltr">
            <div className="unified-otp-cells" aria-hidden="true">{Array.from({ length: 6 }, (_, i) => <span key={i} className={i === code.length ? 'active' : ''}>{code[i] ?? '·'}</span>)}</div>
            <input ref={codeInput} id="unified-code" className="unified-otp-input" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} disabled={busy} value={code} onChange={e => {
              const c = onlyDigits(e.target.value, 6); setCode(c);
              if (c.length === 6) void run(() => verify(c));
            }} />
          </div>
        </div>
        <button type="button" className="btn ghost sm" disabled={busy || wait > 0} onClick={() => void run(send)}>{wait > 0 ? t('ابعت الكود تاني بعد {n} ثانية', { n: wait }) : t('ابعت الكود تاني')}</button>
      </> : <>
        {shopOnly ? <button type="button" className="link-btn small" disabled={busy} onClick={() => { setShopOnly(false); setAccountRole('customer'); }}>{t('مش حلاق؟ اعمل حساب زبون')}</button> : <fieldset className="grid gap-2" style={{ border: 0, padding: 0, margin: 0, minWidth: 0 }}>
          <legend className="small" style={{ marginBottom: 8 }}>{t('نوع الحساب')}</legend>
          <div className="who-pick" role="group" aria-label={t('نوع الحساب')}>
            {(['customer', 'barber'] as const).map(kind => (
              <button key={kind} type="button" className="who-card" disabled={busy} aria-pressed={accountRole === kind}
                style={{ minWidth: 0, outline: accountRole === kind ? '2px solid currentColor' : undefined, outlineOffset: -2 }} onClick={() => setAccountRole(kind)}>
                <span className="who-ico sm"><Icon name={kind === 'customer' ? 'user' : 'scissors'} size={28} /></span>
                <b>{t(kind === 'customer' ? 'حساب عادي (زبون)' : 'حساب حلاق')}</b>
                <span className="muted small">{t(kind === 'customer' ? 'اكتشف المحلات واحجز دورك' : 'سجّل محلك وأدِر شغلك')}</span>
                {accountRole === kind && <Icon name="check" size={18} />}
              </button>
            ))}
          </div>
        </fieldset>}
        <div className="field"><label htmlFor="unified-name">{t('اسمك')}</label>
          <input id="unified-name" className="input big" autoComplete="name" maxLength={60} value={name} disabled={busy} onChange={e => setName(e.target.value)} />
        </div>
        {phoneField}
        <div className="field"><label htmlFor="unified-pass">{t('كلمة السر')}</label>
          <PasswordInput id="unified-pass" value={password} onChange={setPassword} show={show} onToggle={() => setShow(x => !x)} autoComplete="new-password" describedBy="unified-pass-hint" />
          <span id="unified-pass-hint" className="muted small">{t('8 حروف أو أرقام على الأقل.')}</span>
        </div>
        <p className="muted small" style={{ margin: 0 }}>{t('بتسجيلك إنت موافق على')} <Link href="/terms" target="_blank" className="underline">{t('الشروط')}</Link> {t('و')} <Link href="/privacy" target="_blank" className="underline">{t('سياسة الخصوصية')}</Link></p>
      </>}
      {error && <p className="err-box" role="alert">{t(error)}</p>}
      <button type="submit" className="btn xl unified-primary" disabled={busy || (step === 'code' && code.length !== 6) || (details && (name.trim().length < 2 || !accountRole))}>{busy ? t('لحظة...') : t(step === 'phone' ? 'متابعة' : step === 'code' ? 'تأكيد الكود' : step === 'signup' ? 'ابعتلي كود على الرقم' : 'ادخل')}</button>
      {(step === 'code' || step === 'password') && <button type="button" className="link-btn" disabled={busy} onClick={reset}>{t('غيّر الرقم أو ابدأ من الأول')}</button>}
    </form>
    {step === 'password' && <button type="button" className="btn ghost" disabled={busy} onClick={() => { setShopOnly(false); openSignup(true); }}><Icon name="user" size={18} />{t('أول مرة؟ اعمل حساب')}</button>}
    {step === 'password' && onForgot && <button type="button" className="link-btn" disabled={busy} onClick={() => onForgot(country, phone)}>{t('نسيت كلمة السر؟')}</button>}
    {step === 'phone' && <button type="button" className="link-btn" disabled={busy} onClick={() => { setShopOnly(false); openSignup(true); }}>{t('حساب جديد')}</button>}
    {step === 'phone' && !guest && google && <button type="button" className="btn ghost social google" disabled={busy} onClick={() => void run(async () => { await onGoogle(); })}><GoogleMark />{t('كمّل بحساب Google')}</button>}
    <button type="button" className="link-btn small" disabled={busy} onClick={onLegacy}>{t(legacyLabel)}</button>
  </section>;
}
