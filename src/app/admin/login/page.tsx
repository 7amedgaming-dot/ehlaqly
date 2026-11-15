'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/lib/store';
import { demoAdminLogin } from '@/lib/actions';
import { HOME_OF } from '@/lib/auth';
import { sb, sbAvailable, whoami } from '@/lib/sb';

/**
 * Admin sign-in, separate from customers and barbers. There is no sign-up: admin accounts are
 * created by the platform owner, and the admin role is read from the database after sign-in.
 */
export default function AdminLogin() {
  const { s, dispatch } = useApp();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (s.me.loggedIn && s.me.role) router.replace(HOME_OF[s.me.role]);
  }, [s.me.loggedIn, s.me.role, router]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!email.includes('@') || password.length < 6) return setErr('اكتب الإيميل وكلمة السر.');
    setBusy(true);
    try {
      const { error } = await sb().auth.signInWithPassword({ email: email.trim(), password });
      if (error) throw new Error('الإيميل أو كلمة السر مش مظبوطين.');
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

  return (
    <div className="onb">
      <div className="onb-in">
        <span className="lp-logo" style={{ justifySelf: 'center' }}><span className="pole" aria-hidden="true" style={{ height: 30, width: 10 }} />احلقلي</span>
        <h1 className="onb-title">إدارة احلقلي</h1>
        <p className="muted">الصفحة دي لفريق احلقلي بس. حسابات الإدارة بتتعمل من قاعدة البيانات، ومفيش تسجيل جديد من هنا.</p>
        {sbAvailable ? (
          <form className="grid gap-3" onSubmit={submit} noValidate>
            <div className="field"><label htmlFor="em">الإيميل</label><input id="em" className="input big" dir="ltr" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} /></div>
            <div className="field"><label htmlFor="pw">كلمة السر</label><input id="pw" className="input big" dir="ltr" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
            {err && <p className="err" role="alert">{err}</p>}
            <button className="btn lg" type="submit" disabled={busy}>{busy ? 'بندخل...' : 'دخول'}</button>
          </form>
        ) : (
          <>
            <p className="note warn"><span><b>وضع تجريبي:</b> قاعدة البيانات مش متوصلة هنا.</span></p>
            <button className="btn lg" onClick={() => dispatch((st) => demoAdminLogin(st))}>ادخل كإدارة (تجريبي)</button>
          </>
        )}
        <Link href="/" className="btn ghost">الرئيسية</Link>
      </div>
    </div>
  );
}
