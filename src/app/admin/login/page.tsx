'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/lib/store';
import { demoAdminLogin } from '@/lib/actions';
import { HOME_OF } from '@/lib/auth';
import { sb, sbAvailable, whoami } from '@/lib/sb';
import HomeLogo from '@/components/HomeLogo';
import Icon from '@/components/Icon';
import PasswordInput from '@/components/PasswordInput';

/**
 * Admin sign-in, separate from customers and barbers. There is no sign-up: admin accounts are
 * created by the platform owner, and the admin role is read from the database after sign-in.
 * «نسيت كلمة المرور؟» e-mails a one-time reset link (only to admin addresses; same answer for any address).
 */
export default function AdminLogin() {
  const { s, dispatch } = useApp();
  const router = useRouter();
  const [mode, setMode] = useState<'in' | 'forgot'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [devLink, setDevLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (s.me.loggedIn && s.me.role) router.replace(HOME_OF[s.me.role]);
  }, [s.me.loggedIn, s.me.role, router]);
  useEffect(() => { if (new URLSearchParams(location.search).get('forgot') === '1') setMode('forgot'); }, []);

  const go = (m: 'in' | 'forgot') => { setMode(m); setErr(null); setSent(null); setDevLink(null); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email.trim())) return setErr('اكتب إيميل صحيح.');
    if (password.length < 6) return setErr('اكتب كلمة السر.');
    setBusy(true);
    try {
      const { error } = await sb().auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw new Error(error.status === 400 ? 'الإيميل أو كلمة السر مش مظبوطين.' : 'مقدرناش ندخلك دلوقتي. جرّب تاني.');
      const me = await whoami();
      if (!me?.is_admin) {
        await sb().auth.signOut();
        throw new Error('الحساب ده مش حساب إدارة.');
      }
      dispatch((st) => demoAdminLogin(st));
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const askLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null); setSent(null);
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email.trim())) return setErr('اكتب إيميل صحيح.');
    setBusy(true);
    try {
      const r = await fetch('/api/password/admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim() }) });
      const j = (await r.json().catch(() => ({}))) as { message?: string; error?: string; devLink?: string };
      if (!r.ok || j.error) throw new Error(j.error || 'مقدرناش نكمل دلوقتي. جرّب تاني.');
      setSent(j.message ?? 'لو الإيميل ده تبع حساب إدارة، هيوصلك عليه لينك.');
      setDevLink(j.devLink ?? null);
    } catch (e2) { setErr((e2 as Error).message); }
    setBusy(false);
  };

  return (
    <div className="onb auth admin-auth">
      <div className="onb-in">
        <div className="auth-top"><HomeLogo size={38} /><span className="admin-badge"><Icon name="shield" size={16} />لوحة الإدارة</span></div>
        <section className="auth-card grid gap-4">
          <div className="grid gap-1">
            <h1 className="onb-title">{mode === 'in' ? 'دخول الإدارة' : 'نسيت كلمة المرور؟'}</h1>
            <p className="muted small" style={{ margin: 0 }}>
              {mode === 'in' ? 'لفريق احلقلي بس. حسابات الإدارة بتتعمل من قاعدة البيانات، ومفيش تسجيل جديد من هنا.'
                : 'اكتب إيميل حساب الإدارة، وهنبعتلك لينك تختار بيه كلمة سر جديدة.'}</p>
          </div>
          {!sbAvailable ? (
            <>
              <p className="note warn"><span><b>وضع تجريبي:</b> قاعدة البيانات مش متوصلة هنا.</span></p>
              <button className="btn lg" onClick={() => dispatch((st) => demoAdminLogin(st))}>ادخل كإدارة (تجريبي)</button>
            </>
          ) : mode === 'in' ? (
            <form className="grid gap-3" onSubmit={submit} noValidate>
              <div className="field"><label htmlFor="em">الإيميل</label><input id="em" className="input big" dir="ltr" type="email" inputMode="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
              <div className="field"><label htmlFor="pw">كلمة السر</label>
                <PasswordInput id="pw" value={password} onChange={setPassword} show={show} onToggle={() => setShow((x) => !x)} autoComplete="current-password" /></div>
              {err && <p className="err" role="alert">{err}</p>}
              <button className="btn lg" type="submit" disabled={busy}>{busy ? <><span className="spin" aria-hidden="true" />بندخل...</> : 'دخول'}</button>
              <button type="button" className="link-btn" onClick={() => go('forgot')}>نسيت كلمة المرور؟</button>
            </form>
          ) : (
            <form className="grid gap-3" onSubmit={askLink} noValidate>
              <div className="field"><label htmlFor="em2">إيميل الإدارة</label><input id="em2" className="input big" dir="ltr" type="email" inputMode="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
              {sent && <p className="note ok" role="status"><Icon name="mail" size={18} /><span>{sent} لو مش لاقيه، بص في الـ Spam.</span></p>}
              {devLink && <a className="link-btn small" href={devLink}>(تجربة محلية) افتح لينك التغيير</a>}
              {err && <p className="err" role="alert">{err}</p>}
              <button className="btn lg" type="submit" disabled={busy}>{busy ? <><span className="spin" aria-hidden="true" />بنبعت...</> : sent ? 'ابعت تاني' : 'ابعتلي اللينك'}</button>
              <button type="button" className="link-btn" onClick={() => go('in')}>رجوع للدخول</button>
            </form>
          )}
        </section>
        <Link href="/login" className="admin-link">مش من الإدارة؟ دخول الزباين والحلاقين</Link>
      </div>
    </div>
  );
}
