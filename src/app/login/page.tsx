'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/lib/store';
import { demoAdminLogin, login } from '@/lib/actions';
import { PHONE_RE } from '@/lib/format';
import Icon from '@/components/Icon';
import { myProfile, sbAvailable, signInPhone, signInSocial, signUpPhone, socialProviders, whoami, type Role, type Social } from '@/lib/sb';

const SOCIAL: { key: Social; label: string }[] = [
  { key: 'google', label: 'Google' },
  { key: 'apple', label: 'Apple' },
  { key: 'facebook', label: 'Facebook' },
];

/**
 * The one sign-in screen: «إنت مين؟» customer or barber (two big icons), the admin as a small link.
 * Then a new account (name + phone + password) or sign in, or Google / Apple / Facebook.
 * Customers may also go in as a guest to look around; booking asks for an account.
 */
export default function LoginPage() {
  const router = useRouter();
  const { dispatch } = useApp();
  const [role, setRole] = useState<Role | null>(null);
  const [mode, setMode] = useState<'new' | 'have'>('new');
  const [next, setNext] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [social, setSocial] = useState<Record<Social, boolean> | null>(null);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const n = p.get('next');
    if (n && n.startsWith('/') && !n.startsWith('//')) setNext(n);
    const as = p.get('as');
    if (as === 'barber' || as === 'customer') setRole(as);
    if (p.get('mode') === 'signin') setMode('have');
    void socialProviders().then(setSocial);
  }, []);

  /** After any sign-in: each role goes to its own system. */
  const enter = async (chosen: Role) => {
    const me = await whoami();
    if (me?.is_admin) { dispatch((st) => demoAdminLogin(st)); router.replace('/admin'); return; }
    const prof = await myProfile();
    if (chosen === 'barber' || prof?.role === 'barber') { router.replace('/barber'); return; }
    dispatch((st) => login(st, { name: prof?.full_name ?? name, phone: prof?.phone ?? phone }));
    router.replace(next ?? '/explore');
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (!role) return;
    if (mode === 'new' && name.trim().length < 2) return setErr('اكتب اسمك.');
    if (!PHONE_RE.test(phone)) return setErr('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.');
    if (password.length < 6) return setErr('كلمة السر 6 حروف أو أرقام على الأقل.');
    setBusy(true);
    try {
      if (mode === 'new') {
        try { await signUpPhone({ name: name.trim(), phone, password, role }); }
        catch (e2) {
          if ((e2 as { exists?: boolean }).exists) { setMode('have'); throw e2; }
          throw e2;
        }
      } else {
        await signInPhone(phone, password);
      }
      await enter(role);
    } catch (e2) { setErr((e2 as Error).message); }
    finally { setBusy(false); }
  };

  const viaSocial = async (p: Social) => {
    setErr(null);
    try { await signInSocial(p, role ?? 'customer', next ?? (role === 'barber' ? '/barber' : '/explore')); }
    catch (e) { setErr((e as Error).message); }
  };

  if (!sbAvailable) {
    return <div className="onb"><div className="onb-in"><p className="note warn"><span>تسجيل الدخول مش متاح دلوقتي.</span></p></div></div>;
  }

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
            <button className="back" onClick={() => { setRole(null); setErr(null); }}><Icon name="arrowBack" size={20} />رجوع</button>
            <div className="who-head">
              <span className="who-ico sm"><Icon name={role === 'barber' ? 'scissors' : 'user'} size={28} /></span>
              <h1 className="onb-title">{role === 'barber' ? 'حساب الحلاق' : 'حساب الزبون'}</h1>
            </div>
            <nav className="tabs" role="tablist">
              <button role="tab" aria-selected={mode === 'new'} className={`tab${mode === 'new' ? ' on' : ''}`} onClick={() => { setMode('new'); setErr(null); }}>حساب جديد</button>
              <button role="tab" aria-selected={mode === 'have'} className={`tab${mode === 'have' ? ' on' : ''}`} onClick={() => { setMode('have'); setErr(null); }}>عندي حساب</button>
            </nav>

            <div className="grid gap-2">
              {SOCIAL.map((p) => {
                const on = social?.[p.key] ?? false;
                return (
                  <button key={p.key} className={`btn ghost social ${p.key}`} disabled={!on} onClick={() => viaSocial(p.key)}>
                    <span className="social-mark" aria-hidden="true">{p.label[0]}</span>
                    {mode === 'new' ? 'سجّل' : 'ادخل'} بـ {p.label}{!on && social ? ' · قريبًا' : ''}
                  </button>
                );
              })}
            </div>
            <div className="or-line"><span>أو برقم الموبايل</span></div>

            <form className="grid gap-2.5" onSubmit={submit} noValidate>
              {mode === 'new' && (
                <div className="field"><label htmlFor="lg-name">الاسم</label>
                  <input id="lg-name" className="input big" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div>
              )}
              <div className="field"><label htmlFor="lg-phone">رقم الموبايل</label>
                <input id="lg-phone" className="input big num" dir="ltr" inputMode="numeric" placeholder="01xxxxxxxxx" value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 11))} autoComplete="tel" /></div>
              <div className="field"><label htmlFor="lg-pass">كلمة السر</label>
                <div className="pass-row">
                  <input id="lg-pass" className="input big" dir="ltr" type={show ? 'text' : 'password'} value={password}
                    onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'new' ? 'new-password' : 'current-password'} />
                  <button type="button" className="btn sm ghost" onClick={() => setShow((x) => !x)}>{show ? 'خبّي' : 'اظهر'}</button>
                </div>
              </div>
              {err && <p className="err" role="alert">{err}</p>}
              <button className="btn xl" disabled={busy}>{busy ? 'لحظة...' : mode === 'new' ? 'اعمل الحساب' : 'ادخل'}</button>
            </form>
            {role === 'customer' && <Link href={next ?? '/explore'} className="muted small underline text-center">كمّل كضيف دلوقتي (الحجز محتاج حساب)</Link>}
          </>
        )}
      </div>
    </div>
  );
}
