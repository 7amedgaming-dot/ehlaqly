'use client';
import { safeInternalPath } from '@/lib/auth';
import { useIosApp } from '@/lib/useNative';
import { isEhlaqlyIos } from '@/lib/ios-app';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSessionSignIn } from '@/lib/session';
import Icon from '@/components/Icon';
import { useSupport } from '@/lib/support-live';
import EmailReset from '@/components/EmailReset';
import UnifiedPhoneEntry from '@/components/UnifiedPhoneEntry';
import HomeLogo from '@/components/HomeLogo';
import PasswordInput from '@/components/PasswordInput';
import { COUNTRIES, DEFAULT_COUNTRY, profilePhone, toE164, type Country } from '@/lib/phone';
import { PW_MIN, newPasswordError } from '@/lib/password';
import { FacebookMark, GoogleMark, AppleMark } from '@/components/SocialMarks';
import TermsCheck from '@/components/TermsCheck';

import { usePrefs, useT } from '@/lib/prefs-context';
import {
  checkStatus, emailConfirm, emailResend, emailSignUp, myProfile, signInEmail, resetPassword, sbAvailable, sendCode, startCheck,
  signInPhone, signInSocial, signUpPhone, socialProviders, whoami,
  type ApiErr, type Role, type Social,
} from '@/lib/sb';
import { emailAccountsOn, emailError, resetWays, socialButtons, type ResetWay, type ServerAuth } from '@/lib/sign-in-options';
import { onlyDigits } from '@/lib/format';
import { newKey, track } from '@/lib/pixel';

type Mode = 'new' | 'have' | 'forgot';
type Via = 'phone' | 'email';


/** Country + number. The country list shows flag and code; Egypt is first. */
function PhoneField({ country, setCountry, phone, setPhone, id }: {
  country: Country; setCountry: (c: Country) => void; phone: string; setPhone: (v: string) => void; id: string;
}) {
  const t = useT();
  return (
    <div className="field"><label htmlFor={id}>{t('رقم الموبايل')}</label>
      <div className="phone-row" dir="ltr">
        <select className="input country" value={country.code} aria-label={t('الدولة')}
          onChange={(e) => setCountry(COUNTRIES.find((c) => c.code === e.target.value) ?? DEFAULT_COUNTRY)}>
          {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.flag} +{c.dial} {t(c.name)}</option>)}
        </select>
        <input id={id} className="input big num" inputMode="numeric" placeholder={country.code === 'EG' ? '01xxxxxxxxx' : t('رقمك')}
          value={phone} onChange={(e) => setPhone(onlyDigits(e.target.value, 15))} autoComplete="tel-national" />
      </div>
    </div>
  );
}

/**
 * The one sign-in screen: «إنت مين؟» customer or barber (two big icons), the admin as a small link.
 * New account → a code on WhatsApp → done. Sign in with the number and password. «نسيت كلمة السر» → code → new password.
 * Customers may also go in as a guest to look around; booking asks for an account.
 */
export default function LoginPage() {
  const ios = useIosApp();
  const t = useT();
  const { prefs, setPrefs } = usePrefs();
  const SUPPORT = useSupport();
  const router = useRouter();
  const signIn = useSessionSignIn();
  const [role, setRole] = useState<Role | null>(null);
  // ?pick=1 (landing «سجّل دلوقتي», owner 2026-12-19): choose the account type before the sign-in screen
  const [pick, setPick] = useState(false);
  const [mode, setMode] = useState<Mode>('new');
  const [next, setNext] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [country, setCountry] = useState<Country>(DEFAULT_COUNTRY);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');   // «تأكيد كلمة السر» on a new account
  const [agree, setAgree] = useState(false);   // «موافق على الشروط» before a new account is made (R9.8)
  const [linkAfter, setLinkAfter] = useState<string | null>(null);   // came to sign in so Google / Facebook can be linked
  const [show, setShow] = useState(false);
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState<string | null>(null);   // the number the code went to
  const [wait, setWait] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [social, setSocial] = useState<Record<Social, boolean>>({ google: true, apple: false, facebook: false });
  const [otp, setOtp] = useState<boolean | null>(null);
  const [mailOn, setMailOn] = useState(false);   // «نسيت كلمة السر» by e-mail available?   // WhatsApp codes on? (off → sign up straight away)
  const [reverse, setReverse] = useState(false);           // check by a WhatsApp message the person sends us
  const [check, setCheck] = useState<{ id: string; code: string; number: string; link: string; phone: string } | null>(null);
  const [checked, setChecked] = useState(false);
  const [srv, setSrv] = useState<ServerAuth>({ otp: false, channel: null, reverse: false, email: false });
  const [via, setVia] = useState<Via>('phone');            // new accounts: phone + password (or Google); signing in: phone or e-mail
  const [full, setFull] = useState(false);                 // false = «دخول سريع» (name + phone)
  const [email, setEmail] = useState('');
  const [resetWay, setResetWay] = useState<ResetWay | null>(null);   // «نسيت كلمة السر»: e-mail or WhatsApp code
  const ways = resetWays(srv);
  const way = resetWay && ways.includes(resetWay) ? resetWay : ways[0] ?? null;
  const mailAccounts = emailAccountsOn(srv);
  // a new account is made with the phone (WhatsApp code) or Google; e-mail + password only signs in older accounts
  // (an older e-mail account that was never confirmed still gets its confirm step: mode 'new' + a code sent to the address)
  const emailSwitch = mailAccounts && (mode !== 'new' || !!codeSent?.includes('@')) && !(mode === 'forgot' && way !== 'email');
  const byEmail = via === 'email' && emailSwitch;

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    setNext(safeInternalPath(p.get('next')));
    const as = p.get('as');
    if (as === 'barber' || as === 'customer') setRole(as);
    else if (p.get('pick') === '1') setPick(true);
    const legacy = p.get('legacy') === '1' || !!p.get('link');
    if (legacy) { setMode(p.get('mode') === 'signup' ? 'new' : p.get('mode') === 'forgot' ? 'forgot' : 'have'); setFull(true); }
    const lk = p.get('link');
    if (!isEhlaqlyIos(navigator.userAgent) && (lk === 'google' || lk === 'facebook' || lk === 'apple')) setLinkAfter(lk);
    // Show Google immediately; hide it if Supabase explicitly reports it is disabled.
    void socialProviders(true).then(setSocial);
    void fetch('/api/otp/send').then((r) => r.json()).then((j: { otp?: boolean; reverse?: boolean; email?: boolean; channel?: ServerAuth['channel'] }) => {
      setOtp(!!j.otp); setReverse(!!j.reverse); setMailOn(!!j.email);
      setSrv({ otp: !!j.otp, channel: j.channel ?? null, reverse: !!j.reverse, email: !!j.email });
    }).catch(() => setOtp(false));
  }, []);
  useEffect(() => { if (wait <= 0) return; const tm = setTimeout(() => setWait((w) => w - 1), 1000); return () => clearTimeout(tm); }, [wait]);

  const switchMode = (m: Mode) => { setMode(m); setErr(null); setInfo(null); setCodeSent(null); setCode(''); setCheck(null); setChecked(false); };

  // Waiting for the person's WhatsApp message: ask the server every 3 seconds.
  useEffect(() => {
    if (!check || checked) return;
    const iv = setInterval(async () => {
      const s = await checkStatus(check.id).catch(() => ({} as { verified?: boolean; expired?: boolean }));
      if (s.verified) { setChecked(true); clearInterval(iv); }
      else if (s.expired) { setErr(t('الوقت خلص. ابدأ من الأول.')); setCheck(null); clearInterval(iv); }
    }, 3000);
    return () => clearInterval(iv);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [check, checked]);

  // Sign-up finishes by itself once the message arrives.
  useEffect(() => {
    if (!checked || !check || mode !== 'new' || !role) return;
    setBusy(true);
    void signUpPhone({ name: name.trim(), phone: check.phone, password, role, verify: check.id })
      .then(() => afterSignUp(role))
      .catch((e) => { setErr((e as Error).message); setCheck(null); setChecked(false); })
      .finally(() => setBusy(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checked]);

  /** After any sign-in: each role goes to its own system. */
  const enter = async (chosen: Role) => {
    const me = await whoami();
    if (me?.is_admin) { signIn({ role: 'admin', name: t('إدارة احلقلي'), phone: '' }); router.replace('/admin'); return; }
    const prof = await myProfile();
    if (chosen === 'barber' || prof?.role === 'barber') { router.replace('/barber'); return; }
    signIn({ role: 'customer', name: prof?.full_name ?? name, phone: prof?.phone ?? '' });
    router.replace(next ?? '/explore');
  };

  /** A new account: the optional «اربط Google / Facebook» step, then into the app. */
  const afterSignUp = (chosen: Role) => {
    track('CompleteRegistration', newKey(), { role: chosen, method: byEmail ? 'email' : 'phone' });
    const prof = name.trim();
    if (chosen === 'customer') signIn({ role: 'customer', name: prof, phone: '' });
    const target = chosen === 'barber' ? '/barber' : (next ?? '/explore');
    router.replace(`/auth/connect?as=${chosen}&next=${encodeURIComponent(target)}`);
  };

  /** Signed in with the phone after choosing «عندي حساب» on a first Google / Facebook sign-in: link it now. */
  const afterSignIn = async (chosen: Role) => {
    track('Login', newKey(), { role: chosen, method: byEmail ? 'email' : 'phone' });
    if (!linkAfter) return enter(chosen);
    const target = chosen === 'barber' ? '/barber' : (next ?? '/explore');
    router.replace(`/auth/connect?as=${chosen}&link=${linkAfter}&next=${encodeURIComponent(target)}`);
  };

  const e164 = () => toE164(country, phone);

  const askCode = async (purpose: 'signup' | 'reset') => {
    const p = e164();
    if (!p) { setErr(country.code === 'EG' ? t('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.') : t('رقم الموبايل مش مظبوط.')); return null; }
    const r = await sendCode(p, purpose);
    if (r.otp) {
      setCodeSent(p); setWait(60); setCode(r.devCode ?? '');
      const via = r.channel === 'sms' ? t('في رسالة SMS') : t('على واتساب');
      setInfo(purpose === 'reset' ? t('لو الرقم ده عليه حساب، هيوصلك كود {via}.', { via }) : t('بعتنالك كود من 6 أرقام {via}.', { via }));
    }
    return r;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (!role) return;
    setBusy(true);
    try {
      if (byEmail && mode !== 'forgot') {   // e-mail + password account
        const addr = email.trim().toLowerCase();
        const bad = emailError(addr);
        if (bad) throw new Error(t(bad));
        if (mode === 'have') {
          try { await signInEmail(addr, password); }
          catch (e3) {
            if (!(e3 as ApiErr).unconfirmed) throw e3;
            // signed up but never confirmed: a new code, then the same confirm step as sign-up
            const r = await emailResend(addr);
            setMode('new'); setCodeSent(addr); setWait(60); setCode(r.devCode ?? '');
            setInfo(t('الإيميل لسه متأكدش. بعتنالك كود جديد على {email}.', { email: r.email }));
            return;
          }
          await afterSignIn(role);
          return;
        }
        if (!codeSent) {
          if (name.trim().length < 2) throw new Error(t('اكتب اسمك بالكامل.'));
          if (!agree) throw new Error(t('لازم توافق على الشروط وسياسة الخصوصية الأول.'));
          const badPw = newPasswordError(password, again); if (badPw) throw new Error(badPw);
          const ph = e164();
          if (!ph) throw new Error(country.code === 'EG' ? t('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.') : t('رقم الموبايل مش مظبوط.'));
          const r = await emailSignUp({ name: name.trim(), email: addr, password, role, phone: profilePhone(ph) });
          setCodeSent(addr); setWait(60); setCode(r.devCode ?? '');
          setInfo(t('بعتنالك كود من 6 أرقام على {email}. لو مش لاقيه، بص في الـ Spam.', { email: r.email }));
          return;
        }
        if (await emailConfirm(codeSent, code, password)) afterSignUp(role);
        else { switchMode('have'); setInfo(null); setErr(t('الإيميل اتأكد. ادخل بكلمة السر.')); }
        return;
      }
      if (mode === 'have') {
        const p = e164();
        if (!p) throw new Error(t('رقم الموبايل مش مظبوط.'));
        if (password.length < 6) throw new Error(t('اكتب كلمة السر.'));
        await signInPhone(p, password);
        await afterSignIn(role);
        return;
      }
      if (mode === 'new') {
        if (name.trim().length < 2) throw new Error(t('اكتب اسمك بالكامل.'));
        if (!agree) throw new Error(t('لازم توافق على الشروط وسياسة الخصوصية الأول.'));
        if (!codeSent) { const bad = newPasswordError(password, again); if (bad) throw new Error(bad); }
        if (reverse) {   // check by a WhatsApp message from the number
          const p = e164();
          if (!p) throw new Error(country.code === 'EG' ? t('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.') : t('رقم الموبايل مش مظبوط.'));
          const c = await startCheck(p, 'signup');
          setCheck({ ...c, phone: p }); setChecked(false);
          return;
        }
        if (!codeSent && otp === false) {   // codes are off: make the account straight away
          const p = e164();
          if (!p) throw new Error(country.code === 'EG' ? t('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.') : t('رقم الموبايل مش مظبوط.'));
          await signUpPhone({ name: name.trim(), phone: p, password, role });
          afterSignUp(role);
          return;
        }
        if (!codeSent) {
          const r = await askCode('signup');
          if (!r) return;
          if (!r.otp) {   // WhatsApp codes not connected yet: make the account straight away
            await signUpPhone({ name: name.trim(), phone: e164()!, password, role });
            afterSignUp(role);
          }
          return;
        }
        await signUpPhone({ name: name.trim(), phone: codeSent, password, role, code });
        afterSignUp(role);
        return;
      }
      // forgot
      if (reverse) {
        if (!check) {
          const p = e164();
          if (!p) throw new Error(t('رقم الموبايل مش مظبوط.'));
          const c = await startCheck(p, 'reset');
          setCheck({ ...c, phone: p }); setChecked(false);
          return;
        }
        if (!checked) throw new Error(t('ابعت رسالة التأكيد على واتساب الأول.'));
        if (password.length < PW_MIN) throw new Error(t('كلمة السر الجديدة 6 حروف أو أرقام على الأقل.'));
        await resetPassword(check.phone, '', password, check.id);
        await enter(role);
        return;
      }
      if (!codeSent) { await askCode('reset'); return; }
      if (password.length < PW_MIN) throw new Error(t('كلمة السر الجديدة 6 حروف أو أرقام على الأقل.'));
      await resetPassword(codeSent, code, password);
      await enter(role);
    } catch (e2) {
      const er = e2 as Error & { exists?: boolean };
      setErr(er.message);
      if (er.exists) { setMode('have'); setCodeSent(null); }
    } finally { setBusy(false); }
  };

  const viaSocial = async (p: Social) => {
    setErr(null);
    try { await signInSocial(p, role ?? 'customer', next ?? (role === 'barber' ? '/barber' : '/explore')); }
    catch (e) { setErr((e as Error).message); }
  };

  if (!sbAvailable) {
    return <main id="main" tabIndex={-1} className="onb"><div className="onb-in"><p className="note warn"><span>{t('تسجيل الدخول مش متاح دلوقتي.')}</span></p></div></main>;
  }

  const codeStep = !!codeSent && mode !== 'have';
  const entry = !full && !linkAfter;
  // a new account uses the same form everywhere; the older one below stays for when codes are off or reversed
  const signup = !entry && mode === 'new' && !codeSent && !check && otp !== false && !reverse;
  const label = busy ? <><span className="spin" aria-hidden="true" />{t('لحظة...')}</>
    : mode === 'have' ? t('ادخل')
    : mode === 'new' ? (codeSent ? t('تأكيد واعمل الحساب') : reverse ? t('كمّل وأكّد رقمك بواتساب') : otp ? t('ابعتلي كود على الرقم') : t('اعمل الحساب'))
    : reverse ? (check ? t('غيّر كلمة السر وادخل') : t('أكّد رقمك بواتساب'))
    : (codeSent ? t('غيّر كلمة السر وادخل') : t('ابعتلي كود على الرقم'));

  const picker = (
          <>
            <div className="grid gap-1 text-center">
              <h1 className="onb-title">{t('أهلًا بيك!')}</h1>
              <p className="muted" style={{ margin: 0 }}>{t('إنت داخل كـ إيه؟')}</p>
            </div>
            <div className="who-pick">
              <button className="who-card" onClick={() => setRole('customer')}>
                <span className="who-ico"><Icon name="user" size={44} /></span>
                <b>{t('زبون')}</b><span className="muted small">{t('عايز أحجز دوري')}</span>
              </button>
              <button className="who-card" onClick={() => setRole('barber')}>
                <span className="who-ico"><Icon name="scissors" size={44} /></span>
                <b>{t('حلاق')}</b><span className="muted small">{t('عندي محل')}</span>
              </button>
            </div>
            <Link href="/explore" className="btn ghost">{t('اتفرج على الحلاقين كضيف')}</Link>
          </>
  );

  return (
    <main id="main" tabIndex={-1} className="onb auth login-screen">
      <div className="onb-in">
        <div className="auth-top login-top">
          <HomeLogo size={38} />
          <div className="login-theme" role="group" aria-label={t('المظهر')}>
            {(['light', 'dark'] as const).map(theme => <button key={theme} type="button" aria-pressed={prefs.theme === theme} onClick={() => setPrefs({ theme })}>{t(theme === 'light' ? 'فاتح' : 'غامق')}</button>)}
          </div>
        </div>

        {pick && !role ? picker : entry || signup ? (
          <UnifiedPhoneEntry key={`${role ?? 'any'}-${signup}`} startSignup={signup} initialRole={role} onIn={linkAfter ? afterSignIn : enter} onForgot={(c, p) => { setRole(role ?? 'customer'); setCountry(c); setPhone(p); setVia('phone'); setFull(true); switchMode('forgot'); }} onLegacy={() => { setRole(role ?? 'customer'); setFull(true); switchMode('have'); }}
            onGoogle={() => viaSocial('google')} google={ios === false && !!social?.google}
            guest={role === 'barber' ? '/explore' : next ?? '/explore'} />
        ) : !role ? (
          picker
        ) : (
          <>
            <button className="back" onClick={() => { if (codeStep) { setCodeSent(null); setCode(''); setInfo(null); } else if (full && !linkAfter) { setFull(false); } else { setRole(null); } setErr(null); }}>
              <Icon name="arrowBack" size={20} />{t('رجوع')}</button>
            <section key={`${role}-${mode}-${codeStep ? 'code' : 'form'}`} className="auth-card grid gap-4 login-legacy-card">
            <div className="who-head">
              <span className="who-ico sm"><Icon name={role === 'barber' ? 'scissors' : 'user'} size={28} /></span>
              <h1 className="onb-title">{mode === 'forgot' ? t('نسيت كلمة السر') : role === 'barber' ? t('حساب الحلاق') : t('حساب الزبون')}</h1>
            </div>

            {mode !== 'forgot' && !codeStep && (
              <>
                <nav className="seg-tabs" role="tablist">
                  <button type="button" role="tab" aria-selected={mode === 'have'} className={mode === 'have' ? 'on' : ''} onClick={() => switchMode('have')}>{t('عندي حساب')}</button>
                  <button type="button" role="tab" aria-selected={mode === 'new'} className={mode === 'new' ? 'on' : ''} onClick={() => switchMode('new')}>{t('حساب جديد')}</button>
                </nav>
                {/* Only sign-in methods that are switched on in Supabase; none → the phone form alone. */}
                {/* New accounts start with the phone (Google / Facebook can be linked right after);
                    signing in can use a linked Google / Facebook account. */}
                {ios === false && !linkAfter && socialButtons(social).length > 0 && (
                  <>
                    <div className="grid gap-2">
                      {socialButtons(social).map((p) => (
                        <button type="button" key={p} className={`btn ghost social ${p}`} onClick={() => viaSocial(p)}>
                          {p === 'google' ? <GoogleMark /> : p === 'apple' ? <AppleMark /> : <FacebookMark />}
                          {p === 'google' ? t('كمّل بحساب Google') : p === 'apple' ? t('كمّل بحساب Apple') : t('كمّل بحساب Facebook')}
                        </button>
                      ))}
                    </div>
                    <div className="or-line"><span>{t('أو برقم الموبايل')}</span></div>
                  </>
                )}
                {linkAfter && mode === 'have' && (
                  <p className="note"><Icon name="shield" size={18} /><span>{t('ادخل برقم موبايلك وكلمة السر، وبعدها نربط')}{' '}{linkAfter === 'facebook' ? 'Facebook' : linkAfter === 'apple' ? 'Apple' : 'Google'}{' '}{t('بنفس حسابك.')}</span></p>
                )}
              </>
            )}

            <form className="grid gap-2.5" onSubmit={submit} noValidate>
              {check ? (
                <div className="grid gap-3 wa-check">
                  <p className="muted small" style={{ margin: 0 }}>{t('عشان نتأكد إن الرقم')}{' '}<b dir="ltr">{check.phone}</b>{' '}{t('بتاعك، ابعتلنا الرسالة دي من واتساب على نفس الرقم:')}</p>
                  <div className="wa-code num" dir="ltr">{check.code}</div>
                  <a className="btn xl wa-btn" href={check.link} target="_blank" rel="noreferrer"><Icon name="chat" size={22} />{t('افتح واتساب وابعت الرسالة')}</a>
                  {checked
                    ? <p className="note ok"><Icon name="check" size={18} /><span>{t('وصلتنا رسالتك واتأكد رقمك.')}{mode === 'new' ? ' ' + t('بنعمل حسابك...') : ''}</span></p>
                    : <p className="note"><Icon name="clock" size={18} /><span>{t('مستنيين رسالتك... أول ما توصل هنكمّل لوحدنا.')}</span></p>}
                  <span className="muted small">{t('لو واتساب مش على الموبايل ده: ابعت')}{' '}<b dir="ltr">{check.code}</b>{' '}{t('من واتساب الرقم بتاعك لـ')}{' '}<b dir="ltr">+{check.number}</b>.</span>
                  {mode === 'forgot' && checked && (
                    <div className="field"><label htmlFor="lg-new2">{t('كلمة السر الجديدة')}</label>
                      <PasswordInput id="lg-new2" value={password} onChange={setPassword} show={show} onToggle={() => setShow((x) => !x)} autoComplete="new-password" /></div>
                  )}
                  <button type="button" className="link-btn small" onClick={() => { setCheck(null); setChecked(false); }}>{t('غيّر الرقم أو ابدأ من الأول')}</button>
                </div>
              ) : codeStep ? (
                <>
                  <p className="note ok"><Icon name={byEmail ? 'mail' : 'phone'} size={18} /><span>{info}{!byEmail && <>{' '}{t('الرقم:')}{' '}<b dir="ltr">{codeSent}</b></>}</span></p>
                  <div className="field"><label htmlFor="lg-code">{t('الكود')}</label>
                    <input id="lg-code" className="input big num code-input" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                      value={code} onChange={(e) => setCode(onlyDigits(e.target.value, 6))} placeholder="••••••" autoFocus /></div>
                  {mode === 'forgot' && (
                    <div className="field"><label htmlFor="lg-new">{t('كلمة السر الجديدة')}</label>
                      <PasswordInput id="lg-new" value={password} onChange={setPassword} show={show} onToggle={() => setShow((x) => !x)} autoComplete="new-password" /></div>
                  )}
                  <button type="button" className="btn sm ghost" disabled={wait > 0 || busy}
                    onClick={async () => {
                      setErr(null);
                      try {
                        if (byEmail && codeSent) {
                          const r = await emailResend(codeSent); setWait(60); if (r.devCode) setCode(r.devCode);
                          setInfo(t('بعتنالك كود جديد على {email}.', { email: r.email })); return;
                        }
                        setCodeSent(null); await askCode(mode === 'forgot' ? 'reset' : 'signup');
                      } catch (e) { setErr((e as Error).message); }
                    }}>
                    {wait > 0 ? t('ابعت الكود تاني بعد {n} ثانية', { n: wait }) : t('ابعت الكود تاني')}</button>
                </>
              ) : (
                <>
                  {mode === 'new' && (
                    <div className="field"><label htmlFor="lg-name">{t('الاسم بالكامل')}</label>
                      <input id="lg-name" className="input big" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div>
                  )}
                  {mode === 'forgot' && ways.length > 1 && (
                    <div className="grid gap-1">
                      <span className="muted small">{t('عايز الكود يوصلك فين؟')}</span>
                      <nav className="seg-tabs sm" role="tablist" aria-label={t('الكود يوصل على')}>
                        {ways.map((w) => (
                          <button type="button" role="tab" key={w} aria-selected={way === w} className={way === w ? 'on' : ''}
                            onClick={() => { setResetWay(w); setErr(null); if (w !== 'email') setVia('phone'); }}>
                            <Icon name={w === 'email' ? 'mail' : w === 'whatsapp' ? 'chat' : 'phone'} size={16} />
                            {w === 'email' ? t('الإيميل') : w === 'whatsapp' ? t('واتساب') : t('رسالة SMS')}</button>
                        ))}
                      </nav>
                    </div>
                  )}
                  {emailSwitch && (
                    <nav className="seg-tabs sm" role="tablist" aria-label={t('تدخل بإيه؟')}>
                      <button type="button" role="tab" aria-selected={!byEmail} className={!byEmail ? 'on' : ''} onClick={() => { setVia('phone'); setErr(null); }}>
                        <Icon name="phone" size={16} />{t('رقم الموبايل')}</button>
                      <button type="button" role="tab" aria-selected={byEmail} className={byEmail ? 'on' : ''} onClick={() => { setVia('email'); setErr(null); }}>
                        <Icon name="mail" size={16} />{t('الجيميل')}</button>
                    </nav>
                  )}
                  {byEmail ? (
                    <div className="field"><label htmlFor="lg-email">{t('الجيميل')}</label>
                      <input id="lg-email" className="input big" dir="ltr" type="email" inputMode="email" autoComplete="email" placeholder="name@gmail.com"
                        value={email} onChange={(e) => setEmail(e.target.value.slice(0, 120))} /></div>
                  ) : (
                    <PhoneField id="lg-phone" country={country} setCountry={setCountry} phone={phone} setPhone={setPhone} />
                  )}
                  {mode !== 'forgot' && (
                    <div className="field"><label htmlFor="lg-pass">{t('كلمة السر')}</label>
                      <PasswordInput id="lg-pass" value={password} onChange={setPassword} show={show} onToggle={() => setShow((x) => !x)}
                        autoComplete={mode === 'new' ? 'new-password' : 'current-password'} />
                      {mode === 'new' && <span className="muted small">{t('6 حروف أو أرقام على الأقل.')}</span>}
                    </div>
                  )}
                  {mode === 'new' && (
                    <div className="field"><label htmlFor="lg-again">{t('تأكيد كلمة السر')}</label>
                      <PasswordInput id="lg-again" value={again} onChange={setAgain} show={show} onToggle={() => setShow((x) => !x)} autoComplete="new-password" />
                      {again && again !== password && <span className="err small">{t('كلمتين السر مش زي بعض.')}</span>}
                    </div>
                  )}
                  {mode === 'new' && <TermsCheck id="lg-terms" checked={agree} onChange={setAgree} />}
                  {mode === 'forgot' && way && way !== 'email' && (
                    <p className="muted small">{reverse ? t('هتبعتلنا رسالة على واتساب من الرقم ده نتأكد بيها، وبعدها تختار كلمة سر جديدة.')
                      : way === 'whatsapp' ? t('هنبعتلك كود على واتساب على الرقم ده، وبعدها تختار كلمة سر جديدة.')
                      : t('هنبعتلك كود على الرقم ده، وبعدها تختار كلمة سر جديدة.')}</p>
                  )}
                  {mode === 'forgot' && way === 'email' && mailOn && role && (
                    <EmailReset key={byEmail ? 'email' : 'phone'} kind={byEmail ? 'email' : 'phone'}
                      getTarget={() => (byEmail ? (emailError(email) ? null : email.trim().toLowerCase()) : e164())}
                      onDone={() => void enter(role)} />
                  )}
                  {mode === 'forgot' && (
                    <div className="note"><Icon name="chat" size={18} /><span>{t('مفيش إيميل موثّق مربوط بحسابك؟ كلّمنا على واتساب من نفس الرقم وهنساعدك.')}{' '}
                      {SUPPORT.whatsapp && <a className="underline" href={`https://wa.me/${SUPPORT.whatsapp}?text=${encodeURIComponent(t('نسيت كلمة السر بتاعة حسابي على احلقلي'))}`} target="_blank" rel="noreferrer">{t('كلّم الدعم')}</a>}</span></div>
                  )}
                </>
              )}
              {err && <p className="err-box" role="alert"><Icon name="alert" size={18} /><span>{err}</span></p>}
              {!(mode === 'forgot' && (!way || way === 'email')) && !(check && (mode === 'new' || !checked)) && <button className="btn xl" disabled={busy || (codeStep && code.length !== 6)}>{label}</button>}
            </form>

            {mode === 'have' && <button type="button" className="link-btn" onClick={() => switchMode('forgot')}>{t('نسيت كلمة السر؟')}</button>}
            {mode === 'forgot' && <button type="button" className="link-btn" onClick={() => switchMode('have')}>{t('افتكرتها، رجوع للدخول')}</button>}
            </section>
            {role === 'customer' && mode !== 'forgot' && <Link href={next ?? '/explore'} className="muted small underline text-center">{t('كمّل كضيف دلوقتي (الحجز محتاج حساب)')}</Link>}
            {role === 'barber' && <PlansLink />}
          </>
        )}
      </div>
    </main>
  );
}

/** «تصفح الباقات والأسعار» under the barber's sign-in: the plans page, prices from the `plans` table. */
function PlansLink() {
  const t = useT();
  return <Link href="/barbers" className="btn ghost plans-link"><Icon name="receipt" size={18} />{t('تصفح الباقات والأسعار')}</Link>;
}
