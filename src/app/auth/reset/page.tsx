'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/lib/store';
import { demoAdminLogin } from '@/lib/actions';
import { sb, whoami } from '@/lib/sb';

/**
 * Set (or reset) your password from a one-time link: /auth/reset?token_hash=…
 * The link signs you in once; you then choose your own password. Nobody else sees it.
 */
export default function ResetPasswordPage() {
  const router = useRouter();
  const { dispatch } = useApp();
  const [ready, setReady] = useState<boolean | null>(null);
  const [pass, setPass] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const tokenHash = new URLSearchParams(location.search).get('token_hash');
    if (!tokenHash) { setReady(false); return; }
    sb().auth.verifyOtp({ token_hash: tokenHash, type: 'recovery' }).then(({ error }) => {
      setReady(!error);
      if (!error) history.replaceState(null, '', '/auth/reset');   // the link works only once
    });
  }, []);

  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (pass.length < 6) return setErr('كلمة السر 6 حروف أو أرقام على الأقل.');
    if (pass !== again) return setErr('كلمتين السر مش زي بعض.');
    setBusy(true);
    const { error } = await sb().auth.updateUser({ password: pass });
    setBusy(false);
    if (error) return setErr('مقدرناش نحفظ كلمة السر. جرّب تاني.');
    const me = await whoami();
    if (me?.is_admin) { dispatch((st) => demoAdminLogin(st)); router.replace('/admin'); return; }
    router.replace(me?.role === 'barber' ? '/barber' : '/explore');
  };

  return (
    <main className="onb">
      <section className="onb-in grid gap-3">
        <span className="lp-logo" style={{ justifySelf: 'center' }}><span className="pole" aria-hidden="true" style={{ height: 30, width: 10 }} />احلقلي</span>
        <h1 className="onb-title">اختار كلمة السر</h1>
        {ready === null && <p className="muted">بنتأكد من اللينك...</p>}
        {ready === false && (
          <>
            <p className="note warn"><span>اللينك ده خلص أو اتستخدم قبل كده. اطلب لينك جديد.</span></p>
            <Link href="/login" className="btn ghost">صفحة الدخول</Link>
          </>
        )}
        {ready && (
          <form className="grid gap-2.5" onSubmit={save} noValidate>
            <div className="field"><label htmlFor="rp-1">كلمة السر الجديدة</label>
              <div className="pass-row">
                <input id="rp-1" className="input big" dir="ltr" type={show ? 'text' : 'password'} value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="new-password" />
                <button type="button" className="btn sm ghost" onClick={() => setShow((x) => !x)}>{show ? 'خبّي' : 'اظهر'}</button>
              </div></div>
            <div className="field"><label htmlFor="rp-2">اكتبها تاني</label>
              <input id="rp-2" className="input big" dir="ltr" type={show ? 'text' : 'password'} value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" /></div>
            {pass.length > 0 && pass.length < 10 && <p className="muted small">نصيحة: خليها 10 حروف أو أكتر وفيها حروف وأرقام، خصوصًا لحساب الإدارة.</p>}
            {err && <p className="err" role="alert">{err}</p>}
            <button className="btn xl" disabled={busy}>{busy ? 'لحظة...' : 'احفظ وادخل'}</button>
          </form>
        )}
      </section>
    </main>
  );
}
