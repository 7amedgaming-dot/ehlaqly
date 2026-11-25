'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/lib/session';
import { HOME_OF } from '@/lib/auth';
import { sb, sbAvailable, signInSocial, whoami } from '@/lib/sb';
import { GoogleMark } from '@/components/SocialMarks';
import HomeLogo from '@/components/HomeLogo';
import Icon from '@/components/Icon';
import PasswordInput from '@/components/PasswordInput';
import { useT } from '@/components/PrefsProvider';

/**
 * Admin sign-in, separate from customers and barbers. There is no sign-up: admin accounts are
 * created by the platform owner, and the admin role is read from the database after sign-in.
 * «نسيت كلمة المرور؟» e-mails a one-time reset link (only to admin addresses; same answer for any address).
 */
export default function AdminLogin() {
  const t = useT();
  const { me: mine, signIn } = useSession();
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
    if (mine.loggedIn && mine.role) router.replace(HOME_OF[mine.role]);
  }, [mine.loggedIn, mine.role, router]);
  useEffect(() => { if (new URLSearchParams(location.search).get('forgot') === '1') setMode('forgot'); }, []);

  const go = (m: 'in' | 'forgot') => { setMode(m); setErr(null); setSent(null); setDevLink(null); };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email.trim())) return setErr(t('اكتب إيميل صحيح.'));
    if (password.length < 6) return setErr(t('اكتب كلمة السر.'));
    setBusy(true);
    try {
      const { error } = await sb().auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw new Error(error.status === 400 ? t('الإيميل أو كلمة السر مش مظبوطين.') : t('مقدرناش ندخلك دلوقتي. جرّب تاني.'));
      const me = await whoami();
      if (!me?.is_admin) {
        await sb().auth.signOut();
        throw new Error(t('الحساب ده مش حساب إدارة.'));
      }
      signIn({ role: 'admin', name: t('إدارة احلقلي'), phone: '' });
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const askLink = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null); setSent(null);
    if (!/^[^@\s]+@[^@\s]+\.[a-z]{2,}$/i.test(email.trim())) return setErr(t('اكتب إيميل صحيح.'));
    setBusy(true);
    try {
      const r = await fetch('/api/password/admin', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: email.trim() }) });
      const j = (await r.json().catch(() => ({}))) as { message?: string; error?: string; devLink?: string };
      if (!r.ok || j.error) throw new Error(j.error || t('مقدرناش نكمل دلوقتي. جرّب تاني.'));
      setSent(j.message ?? t('لو الإيميل ده تبع حساب إدارة، هيوصلك عليه لينك.'));
      setDevLink(j.devLink ?? null);
    } catch (e2) { setErr((e2 as Error).message); }
    setBusy(false);
  };

  return (
    <div className="onb auth admin-auth">
      <div className="onb-in">
        <div className="auth-top"><HomeLogo size={38} /><span className="admin-badge"><Icon name="shield" size={16} />{t('لوحة الإدارة')}</span></div>
        <section className="auth-card grid gap-4">
          <div className="grid gap-1">
            <h1 className="onb-title">{mode === 'in' ? t('دخول الإدارة') : t('نسيت كلمة المرور؟')}</h1>
            <p className="muted small" style={{ margin: 0 }}>
              {mode === 'in' ? t('لفريق احلقلي بس. حسابات الإدارة بتتعمل من قاعدة البيانات، ومفيش تسجيل جديد من هنا.')
                : t('اكتب إيميل حساب الإدارة، وهنبعتلك لينك تختار بيه كلمة سر جديدة.')}</p>
          </div>
          {!sbAvailable ? (
            <>
              <p className="note warn"><span>{t('الدخول مش متاح دلوقتي: قاعدة البيانات مش متوصلة.')}</span></p>
            </>
          ) : mode === 'in' ? (
            <form className="grid gap-3" onSubmit={submit} noValidate>
              {/* the admin account signs in with its Google account (no password of its own) */}
              <button type="button" className="btn lg ghost social google" disabled={busy}
                onClick={() => { setErr(null); void signInSocial('google', 'customer', '/admin').catch((e) => setErr((e as Error).message)); }}>
                <GoogleMark />{t('ادخل بحساب Google')}</button>
              <div className="or-line"><span>{t('أو بالإيميل وكلمة السر')}</span></div>
              <div className="field"><label htmlFor="em">{t('الإيميل')}</label><input id="em" className="input big" dir="ltr" type="email" inputMode="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
              <div className="field"><label htmlFor="pw">{t('كلمة السر')}</label>
                <PasswordInput id="pw" value={password} onChange={setPassword} show={show} onToggle={() => setShow((x) => !x)} autoComplete="current-password" /></div>
              {err && <p className="err" role="alert">{err}</p>}
              <button className="btn lg" type="submit" disabled={busy}>{busy ? <><span className="spin" aria-hidden="true" />{t('بندخل...')}</> : t('دخول')}</button>
              <button type="button" className="link-btn" onClick={() => go('forgot')}>{t('نسيت كلمة المرور؟')}</button>
            </form>
          ) : (
            <form className="grid gap-3" onSubmit={askLink} noValidate>
              <div className="field"><label htmlFor="em2">{t('إيميل الإدارة')}</label><input id="em2" className="input big" dir="ltr" type="email" inputMode="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
              {sent && <p className="note ok" role="status"><Icon name="mail" size={18} /><span>{sent}{' '}{t('لو مش لاقيه، بص في الـ Spam.')}</span></p>}
              {devLink && <a className="link-btn small" href={devLink}>{t('(تجربة محلية) افتح لينك التغيير')}</a>}
              {err && <p className="err" role="alert">{err}</p>}
              <button className="btn lg" type="submit" disabled={busy}>{busy ? <><span className="spin" aria-hidden="true" />{t('بنبعت...')}</> : sent ? t('ابعت تاني') : t('ابعتلي اللينك')}</button>
              <button type="button" className="link-btn" onClick={() => go('in')}>{t('رجوع للدخول')}</button>
            </form>
          )}
        </section>
        <Link href="/login" className="admin-link">{t('مش من الإدارة؟ دخول الزباين والحلاقين')}</Link>
      </div>
    </div>
  );
}
