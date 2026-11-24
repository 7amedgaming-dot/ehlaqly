'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/lib/session';
import Icon from '@/components/Icon';
import { SUPPORT } from '@/lib/support';
import EmailReset from '@/components/EmailReset';
import HomeLogo from '@/components/HomeLogo';
import PasswordInput from '@/components/PasswordInput';
import { COUNTRIES, DEFAULT_COUNTRY, toE164, type Country } from '@/lib/phone';
import { isDemoLogin } from '@/lib/demo-login';
import { newPasswordError } from '@/lib/password';
import { FacebookMark, GoogleMark } from '@/components/SocialMarks';
import { useT } from '@/components/PrefsProvider';
import {
  checkStatus, myProfile, signInDemo, resetPassword, sbAvailable, sendCode, startCheck, signInPhone, signInSocial, signUpPhone, socialProviders, whoami,
  type Role, type Social,
} from '@/lib/sb';

const SOCIAL: { key: Social; label: string }[] = [
  { key: 'google', label: 'Google' },
  { key: 'apple', label: 'Apple' },
  { key: 'facebook', label: 'Facebook' },
];
type Mode = 'new' | 'have' | 'forgot';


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
          {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.flag} +{c.dial} {c.name}</option>)}
        </select>
        <input id={id} className="input big num" inputMode="numeric" placeholder={country.code === 'EG' ? '01xxxxxxxxx' : t('رقمك')}
          value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d]/g, '').slice(0, 15))} autoComplete="tel-national" />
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
  const t = useT();
  const router = useRouter();
  const { signIn } = useSession();
  const [role, setRole] = useState<Role | null>(null);
  const [mode, setMode] = useState<Mode>('new');
  const [next, setNext] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [country, setCountry] = useState<Country>(DEFAULT_COUNTRY);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');   // «تأكيد كلمة السر» on a new account
  const [linkAfter, setLinkAfter] = useState<string | null>(null);   // came to sign in so Google / Facebook can be linked
  const [show, setShow] = useState(false);
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState<string | null>(null);   // the number the code went to
  const [wait, setWait] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [social, setSocial] = useState<Record<Social, boolean> | null>(null);
  const [otp, setOtp] = useState<boolean | null>(null);
  const [mailOn, setMailOn] = useState(false);   // «نسيت كلمة السر» by e-mail available?   // WhatsApp codes on? (off → sign up straight away)
  const [reverse, setReverse] = useState(false);           // check by a WhatsApp message the person sends us
  const [check, setCheck] = useState<{ id: string; code: string; number: string; link: string; phone: string } | null>(null);
  const [checked, setChecked] = useState(false);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const n = p.get('next');
    if (n && n.startsWith('/') && !n.startsWith('//')) setNext(n);
    const as = p.get('as');
    if (as === 'barber' || as === 'customer') setRole(as);
    if (p.get('mode') === 'signin') setMode('have');
    const lk = p.get('link');
    if (lk === 'google' || lk === 'facebook') setLinkAfter(lk);
    void socialProviders().then(setSocial);
    void fetch('/api/otp/send').then((r) => r.json()).then((j: { otp?: boolean; reverse?: boolean; email?: boolean }) => { setOtp(!!j.otp); setReverse(!!j.reverse); setMailOn(!!j.email); }).catch(() => setOtp(false));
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
    const prof = name.trim();
    if (chosen === 'customer') signIn({ role: 'customer', name: prof, phone: '' });
    const target = chosen === 'barber' ? '/barber' : (next ?? '/explore');
    router.replace(`/auth/connect?as=${chosen}&next=${encodeURIComponent(target)}`);
  };

  /** Signed in with the phone after choosing «عندي حساب» on a first Google / Facebook sign-in: link it now. */
  const afterSignIn = async (chosen: Role) => {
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
      const via = r.channel === 'whatsapp' || r.channel === 'beon' ? t('على واتساب') : t('في رسالة SMS');
      setInfo(purpose === 'reset' ? t('لو الرقم ده عليه حساب، هيوصلك كود {via}.', { via }) : t('بعتنالك كود من 6 أرقام {via}.', { via }));
    }
    return r;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (!role) return;
    setBusy(true);
    try {
      if (mode === 'have') {
        if (isDemoLogin(phone, password)) {   // the owner's demo account: goes where the person chose
          await signInDemo(phone, password);
          if (role === 'barber') router.replace('/barber');
          else { signIn({ role: 'customer', name: t('تيست'), phone: '' }); router.replace(next ?? '/explore'); }
          return;
        }
        const p = e164();
        if (!p) throw new Error(t('رقم الموبايل مش مظبوط.'));
        if (password.length < 6) throw new Error(t('اكتب كلمة السر.'));
        await signInPhone(p, password);
        await afterSignIn(role);
        return;
      }
      if (mode === 'new') {
        if (name.trim().length < 2) throw new Error(t('اكتب اسمك بالكامل.'));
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
        if (password.length < 6) throw new Error(t('كلمة السر الجديدة 6 حروف أو أرقام على الأقل.'));
        await resetPassword(check.phone, '', password, check.id);
        await enter(role);
        return;
      }
      if (!codeSent) { await askCode('reset'); return; }
      if (password.length < 6) throw new Error(t('كلمة السر الجديدة 6 حروف أو أرقام على الأقل.'));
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
    return <div className="onb"><div className="onb-in"><p className="note warn"><span>{t('تسجيل الدخول مش متاح دلوقتي.')}</span></p></div></div>;
  }

  const codeStep = !!codeSent && mode !== 'have';
  const label = busy ? <><span className="spin" aria-hidden="true" />{t('لحظة...')}</>
    : mode === 'have' ? t('ادخل')
    : mode === 'new' ? (codeSent ? t('تأكيد واعمل الحساب') : reverse ? t('كمّل وأكّد رقمك بواتساب') : otp ? t('ابعتلي كود على الرقم') : t('اعمل الحساب'))
    : reverse ? (check ? t('غيّر كلمة السر وادخل') : t('أكّد رقمك بواتساب'))
    : (codeSent ? t('غيّر كلمة السر وادخل') : t('ابعتلي كود على الرقم'));

  return (
    <div className="onb auth">
      <div className="onb-in">
        <div className="auth-top"><HomeLogo size={38} /></div>

        {!role ? (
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
            <Link href="/admin/login" className="admin-entry"><Icon name="shield" size={16} />{t('دخول فريق الإدارة')}</Link>
          </>
        ) : (
          <>
            <button className="back" onClick={() => { if (codeStep) { setCodeSent(null); setCode(''); setInfo(null); } else { setRole(null); } setErr(null); }}>
              <Icon name="arrowBack" size={20} />{t('رجوع')}</button>
            <section className="auth-card grid gap-4">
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
                {mode === 'have' && !linkAfter && SOCIAL.some((p) => social?.[p.key]) && (
                  <>
                    <div className="grid gap-2">
                      {SOCIAL.filter((p) => social?.[p.key]).map((p) => (
                        <button type="button" key={p.key} className={`btn ghost social ${p.key}`} onClick={() => viaSocial(p.key)}>
                          {p.key === 'google' ? <GoogleMark /> : p.key === 'facebook' ? <FacebookMark /> : <span className="social-mark" aria-hidden="true">{p.label[0]}</span>}
                          Continue with {p.label}
                        </button>
                      ))}
                    </div>
                    <div className="or-line"><span>{t('أو برقم الموبايل')}</span></div>
                  </>
                )}
                {linkAfter && mode === 'have' && (
                  <p className="note"><Icon name="shield" size={18} /><span>{t('ادخل برقم موبايلك وكلمة السر، وبعدها نربط')}{' '}{linkAfter === 'facebook' ? 'Facebook' : 'Google'}{' '}{t('بنفس حسابك.')}</span></p>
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
                  <p className="note ok"><Icon name="phone" size={18} /><span>{info}{' '}{t('الرقم:')}{' '}<b dir="ltr">{codeSent}</b></span></p>
                  <div className="field"><label htmlFor="lg-code">{t('الكود')}</label>
                    <input id="lg-code" className="input big num code-input" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                      value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="••••••" autoFocus /></div>
                  {mode === 'forgot' && (
                    <div className="field"><label htmlFor="lg-new">{t('كلمة السر الجديدة')}</label>
                      <PasswordInput id="lg-new" value={password} onChange={setPassword} show={show} onToggle={() => setShow((x) => !x)} autoComplete="new-password" /></div>
                  )}
                  <button type="button" className="btn sm ghost" disabled={wait > 0 || busy}
                    onClick={async () => { setErr(null); setCodeSent(null); try { await askCode(mode === 'forgot' ? 'reset' : 'signup'); } catch (e) { setErr((e as Error).message); } }}>
                    {wait > 0 ? t('ابعت الكود تاني بعد {n} ثانية', { n: wait }) : t('ابعت الكود تاني')}</button>
                </>
              ) : (
                <>
                  {mode === 'new' && (
                    <div className="field"><label htmlFor="lg-name">{t('الاسم بالكامل')}</label>
                      <input id="lg-name" className="input big" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div>
                  )}
                  <PhoneField id="lg-phone" country={country} setCountry={setCountry} phone={phone} setPhone={setPhone} />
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
                  {mode === 'forgot' && (otp || reverse) && (
                    <p className="muted small">{reverse ? t('هتبعتلنا رسالة على واتساب من الرقم ده نتأكد بيها، وبعدها تختار كلمة سر جديدة.') : t('هنبعتلك كود على الرقم ده، وبعدها تختار كلمة سر جديدة.')}</p>
                  )}
                  {mode === 'forgot' && mailOn && role && <EmailReset getPhone={e164} onDone={() => void enter(role)} />}
                  {mode === 'forgot' && (
                    <div className="note"><Icon name="chat" size={18} /><span>{t('مفيش إيميل موثّق مربوط بحسابك؟ كلّمنا على واتساب من نفس الرقم وهنساعدك.')}{' '}
                      {SUPPORT.whatsapp && <a className="underline" href={`https://wa.me/${SUPPORT.whatsapp}?text=${encodeURIComponent(t('نسيت كلمة السر بتاعة حسابي على احلقلي'))}`} target="_blank" rel="noreferrer">{t('كلّم الدعم')}</a>}</span></div>
                  )}
                </>
              )}
              {err && <p className="err-box" role="alert"><Icon name="alert" size={18} /><span>{err}</span></p>}
              {!(mode === 'forgot' && otp === false && !reverse) && !(check && (mode === 'new' || !checked)) && <button className="btn xl" disabled={busy || (codeStep && code.length !== 6)}>{label}</button>}
            </form>

            {mode === 'have' && <button type="button" className="link-btn" onClick={() => switchMode('forgot')}>{t('نسيت كلمة السر؟')}</button>}
            {mode === 'forgot' && <button type="button" className="link-btn" onClick={() => switchMode('have')}>{t('افتكرتها، رجوع للدخول')}</button>}
            </section>
            {role === 'customer' && mode !== 'forgot' && <Link href={next ?? '/explore'} className="muted small underline text-center">{t('كمّل كضيف دلوقتي (الحجز محتاج حساب)')}</Link>}
          </>
        )}
      </div>
    </div>
  );
}
