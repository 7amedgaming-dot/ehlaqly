'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/lib/store';
import { demoAdminLogin, login } from '@/lib/actions';
import Icon from '@/components/Icon';
import { SUPPORT } from '@/lib/support';
import { COUNTRIES, DEFAULT_COUNTRY, toE164, type Country } from '@/lib/phone';
import {
  myProfile, resetPassword, sbAvailable, sendCode, signInPhone, signInSocial, signUpPhone, socialProviders, whoami,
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
  return (
    <div className="field"><label htmlFor={id}>رقم الموبايل (واتساب)</label>
      <div className="phone-row" dir="ltr">
        <select className="input country" value={country.code} aria-label="الدولة"
          onChange={(e) => setCountry(COUNTRIES.find((c) => c.code === e.target.value) ?? DEFAULT_COUNTRY)}>
          {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.flag} +{c.dial} {c.name}</option>)}
        </select>
        <input id={id} className="input big num" inputMode="numeric" placeholder={country.code === 'EG' ? '01xxxxxxxxx' : 'رقمك'}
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
  const router = useRouter();
  const { dispatch } = useApp();
  const [role, setRole] = useState<Role | null>(null);
  const [mode, setMode] = useState<Mode>('new');
  const [next, setNext] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [country, setCountry] = useState<Country>(DEFAULT_COUNTRY);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [code, setCode] = useState('');
  const [codeSent, setCodeSent] = useState<string | null>(null);   // the number the code went to
  const [wait, setWait] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [social, setSocial] = useState<Record<Social, boolean> | null>(null);
  const [otp, setOtp] = useState<boolean | null>(null);   // WhatsApp codes on? (off → sign up straight away)

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const n = p.get('next');
    if (n && n.startsWith('/') && !n.startsWith('//')) setNext(n);
    const as = p.get('as');
    if (as === 'barber' || as === 'customer') setRole(as);
    if (p.get('mode') === 'signin') setMode('have');
    void socialProviders().then(setSocial);
    void fetch('/api/otp/send').then((r) => r.json()).then((j: { otp?: boolean }) => setOtp(!!j.otp)).catch(() => setOtp(false));
  }, []);
  useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait((w) => w - 1), 1000); return () => clearTimeout(t); }, [wait]);

  const switchMode = (m: Mode) => { setMode(m); setErr(null); setInfo(null); setCodeSent(null); setCode(''); };

  /** After any sign-in: each role goes to its own system. */
  const enter = async (chosen: Role) => {
    const me = await whoami();
    if (me?.is_admin) { dispatch((st) => demoAdminLogin(st)); router.replace('/admin'); return; }
    const prof = await myProfile();
    if (chosen === 'barber' || prof?.role === 'barber') { router.replace('/barber'); return; }
    dispatch((st) => login(st, { name: prof?.full_name ?? name, phone: prof?.phone ?? '' }));
    router.replace(next ?? '/explore');
  };

  const e164 = () => toE164(country, phone);

  const askCode = async (purpose: 'signup' | 'reset') => {
    const p = e164();
    if (!p) { setErr(country.code === 'EG' ? 'رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.' : 'رقم الموبايل مش مظبوط.'); return null; }
    const r = await sendCode(p, purpose);
    if (r.otp) {
      setCodeSent(p); setWait(60); setCode(r.devCode ?? '');
      setInfo(purpose === 'reset' ? 'لو الرقم ده عليه حساب، هيوصلك كود على واتساب.' : 'بعتنالك كود من 6 أرقام على واتساب.');
    }
    return r;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (!role) return;
    setBusy(true);
    try {
      if (mode === 'have') {
        const p = e164();
        if (!p) throw new Error('رقم الموبايل مش مظبوط.');
        if (password.length < 6) throw new Error('اكتب كلمة السر.');
        await signInPhone(p, password);
        await enter(role);
        return;
      }
      if (mode === 'new') {
        if (name.trim().length < 2) throw new Error('اكتب اسمك.');
        if (password.length < 6) throw new Error('كلمة السر 6 حروف أو أرقام على الأقل.');
        if (!codeSent && otp === false) {   // codes are off: make the account straight away
          const p = e164();
          if (!p) throw new Error(country.code === 'EG' ? 'رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.' : 'رقم الموبايل مش مظبوط.');
          await signUpPhone({ name: name.trim(), phone: p, password, role });
          await enter(role);
          return;
        }
        if (!codeSent) {
          const r = await askCode('signup');
          if (!r) return;
          if (!r.otp) {   // WhatsApp codes not connected yet: make the account straight away
            await signUpPhone({ name: name.trim(), phone: e164()!, password, role });
            await enter(role);
          }
          return;
        }
        await signUpPhone({ name: name.trim(), phone: codeSent, password, role, code });
        await enter(role);
        return;
      }
      // forgot
      if (!codeSent) { await askCode('reset'); return; }
      if (password.length < 6) throw new Error('كلمة السر الجديدة 6 حروف أو أرقام على الأقل.');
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
    return <div className="onb"><div className="onb-in"><p className="note warn"><span>تسجيل الدخول مش متاح دلوقتي.</span></p></div></div>;
  }

  const codeStep = !!codeSent && mode !== 'have';
  const label = busy ? 'لحظة...'
    : mode === 'have' ? 'ادخل'
    : mode === 'new' ? (codeSent ? 'تأكيد واعمل الحساب' : otp ? 'ابعتلي كود على واتساب' : 'اعمل الحساب')
    : (codeSent ? 'غيّر كلمة السر وادخل' : 'ابعتلي كود على واتساب');

  return (
    <div className="onb">
      <div className="onb-in">
        <Link href="/" className="lp-logo" style={{ justifySelf: 'center' }}><span className="pole" aria-hidden="true" style={{ height: 30, width: 10 }} />احلقلي</Link>

        {!role ? (
          <>
            <h1 className="onb-title text-center">أهلًا بيك! إنت مين؟</h1>
            <div className="who-pick">
              <button className="who-card" onClick={() => setRole('customer')}>
                <span className="who-ico"><Icon name="user" size={44} /></span>
                <b>زبون</b><span className="muted small">عايز أحجز دوري</span>
              </button>
              <button className="who-card" onClick={() => setRole('barber')}>
                <span className="who-ico"><Icon name="scissors" size={44} /></span>
                <b>حلاق</b><span className="muted small">عندي محل</span>
              </button>
            </div>
            <Link href="/explore" className="btn ghost">ادخل كضيف واتفرج على الحلاقين</Link>
            <Link href="/admin/login" className="admin-link">دخول الإدارة</Link>
          </>
        ) : (
          <>
            <button className="back" onClick={() => { if (codeStep) { setCodeSent(null); setCode(''); setInfo(null); } else { setRole(null); } setErr(null); }}>
              <Icon name="arrowBack" size={20} />رجوع</button>
            <div className="who-head">
              <span className="who-ico sm"><Icon name={role === 'barber' ? 'scissors' : 'user'} size={28} /></span>
              <h1 className="onb-title">{mode === 'forgot' ? 'نسيت كلمة السر' : role === 'barber' ? 'حساب الحلاق' : 'حساب الزبون'}</h1>
            </div>

            {mode !== 'forgot' && !codeStep && (
              <>
                <nav className="tabs" role="tablist">
                  <button role="tab" aria-selected={mode === 'new'} className={`tab${mode === 'new' ? ' on' : ''}`} onClick={() => switchMode('new')}>حساب جديد</button>
                  <button role="tab" aria-selected={mode === 'have'} className={`tab${mode === 'have' ? ' on' : ''}`} onClick={() => switchMode('have')}>عندي حساب</button>
                </nav>
                {/* Only sign-in methods that are switched on in Supabase; none → the phone form alone. */}
                {SOCIAL.some((p) => social?.[p.key]) && (
                  <>
                    <div className="grid gap-2">
                      {SOCIAL.filter((p) => social?.[p.key]).map((p) => (
                        <button key={p.key} className={`btn ghost social ${p.key}`} onClick={() => viaSocial(p.key)}>
                          <span className="social-mark" aria-hidden="true">{p.label[0]}</span>
                          {mode === 'new' ? 'سجّل' : 'ادخل'} بـ {p.label}
                        </button>
                      ))}
                    </div>
                    <div className="or-line"><span>أو برقم الموبايل</span></div>
                  </>
                )}
              </>
            )}

            <form className="grid gap-2.5" onSubmit={submit} noValidate>
              {codeStep ? (
                <>
                  <p className="note ok"><Icon name="phone" size={18} /><span>{info} الرقم: <b dir="ltr">{codeSent}</b></span></p>
                  <div className="field"><label htmlFor="lg-code">الكود</label>
                    <input id="lg-code" className="input big num code-input" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                      value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="••••••" autoFocus /></div>
                  {mode === 'forgot' && (
                    <div className="field"><label htmlFor="lg-new">كلمة السر الجديدة</label>
                      <div className="pass-row">
                        <input id="lg-new" className="input big" dir="ltr" type={show ? 'text' : 'password'} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
                        <button type="button" className="btn sm ghost" onClick={() => setShow((x) => !x)}>{show ? 'خبّي' : 'اظهر'}</button>
                      </div></div>
                  )}
                  <button type="button" className="btn sm ghost" disabled={wait > 0 || busy}
                    onClick={async () => { setErr(null); setCodeSent(null); try { await askCode(mode === 'forgot' ? 'reset' : 'signup'); } catch (e) { setErr((e as Error).message); } }}>
                    {wait > 0 ? `ابعت الكود تاني بعد ${wait} ثانية` : 'ابعت الكود تاني'}</button>
                </>
              ) : (
                <>
                  {mode === 'new' && (
                    <div className="field"><label htmlFor="lg-name">الاسم</label>
                      <input id="lg-name" className="input big" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div>
                  )}
                  <PhoneField id="lg-phone" country={country} setCountry={setCountry} phone={phone} setPhone={setPhone} />
                  {mode !== 'forgot' && (
                    <div className="field"><label htmlFor="lg-pass">كلمة السر</label>
                      <div className="pass-row">
                        <input id="lg-pass" className="input big" dir="ltr" type={show ? 'text' : 'password'} value={password}
                          onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'new' ? 'new-password' : 'current-password'} />
                        <button type="button" className="btn sm ghost" onClick={() => setShow((x) => !x)}>{show ? 'خبّي' : 'اظهر'}</button>
                      </div>
                    </div>
                  )}
                  {mode === 'forgot' && (otp
                    ? <p className="muted small">هنبعتلك كود على واتساب على الرقم ده، وبعدها تختار كلمة سر جديدة.</p>
                    : <div className="note"><Icon name="chat" size={18} /><span>عشان نغيّر كلمة السر، كلّمنا على واتساب من نفس الرقم وهنساعدك.{' '}
                        {SUPPORT.whatsapp && <a className="underline" href={`https://wa.me/${SUPPORT.whatsapp}?text=${encodeURIComponent('نسيت كلمة السر بتاعة حسابي على احلقلي')}`} target="_blank" rel="noreferrer">كلّم الدعم</a>}</span></div>)}
                </>
              )}
              {err && <p className="err" role="alert">{err}</p>}
              {!(mode === 'forgot' && otp === false) && <button className="btn xl" disabled={busy || (codeStep && code.length !== 6)}>{label}</button>}
            </form>

            {mode === 'have' && <button className="link-btn" onClick={() => switchMode('forgot')}>نسيت كلمة السر؟</button>}
            {mode === 'forgot' && <button className="link-btn" onClick={() => switchMode('have')}>افتكرتها، رجوع للدخول</button>}
            {role === 'customer' && mode !== 'forgot' && <Link href={next ?? '/explore'} className="muted small underline text-center">كمّل كضيف دلوقتي (الحجز محتاج حساب)</Link>}
          </>
        )}
      </div>
    </div>
  );
}
