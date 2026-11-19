'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/lib/store';
import { demoAdminLogin, login } from '@/lib/actions';
import { myProfile, sb, whoami } from '@/lib/sb';

/**
 * Back from Google / Apple / Facebook: finish the sign-in, make the profile if it's new, then go to
 * the system the person chose (barber → their shop screen; customer → where they were, e.g. booking).
 */
export default function AuthCallbackPage() {
  const router = useRouter();
  const { dispatch } = useApp();
  const [message, setMessage] = useState('بنتأكد من حسابك...');

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        // the provider said no (the person cancelled, or didn't share their e-mail with Facebook / Apple)
        const q = new URLSearchParams(window.location.search + '&' + window.location.hash.replace(/^#/, ''));
        const why = q.get('error_description') || q.get('error');
        if (why) {
          throw new Error(/email/i.test(why)
            ? 'محتاجين إيميلك عشان نعملك حساب. اسمح بالإيميل، أو ادخل برقم الموبايل.'
            : /identity.*already|already.*linked/i.test(why)
              ? 'الحساب ده متربط بحساب تاني في احلقلي. ادخل بيه.'
              : 'الدخول اتلغى. جرّب تاني أو ادخل برقم الموبايل.');
        }
        const code = q.get('code');
        if (code) {
          const { error } = await sb().auth.exchangeCodeForSession(code);
          if (error) throw error;
        }
        const { data } = await sb().auth.getUser();
        if (!data.user) throw new Error('ماقدرناش نكمل تسجيل الدخول. جرّب تاني.');
        let intent: { role?: string; next?: string; link?: boolean } = {};
        try { intent = JSON.parse(localStorage.getItem('ehlaqly:intent') || '{}'); localStorage.removeItem('ehlaqly:intent'); } catch { /* none */ }

        const safeNext = intent.next && intent.next.startsWith('/') && !intent.next.startsWith('//') ? intent.next : null;
        if (intent.link) { router.replace(safeNext ?? '/account'); return; }   // a method was added to the signed-in account
        const me = await whoami();
        if (me?.is_admin) { dispatch((st) => demoAdminLogin(st)); router.replace('/admin'); return; }
        let prof = await myProfile();
        if (!prof) {
          const meta = data.user.user_metadata ?? {};
          const name = String(meta.full_name ?? meta.name ?? '').trim();
          const { error } = await sb().rpc('ensure_profile', { p_name: name.length >= 2 ? name : 'عميل جديد', p_phone: '' });
          if (error) throw new Error('ماقدرناش نجهز حسابك. جرّب تاني.');
          prof = await myProfile();
        }
        if (intent.role === 'barber' || prof?.role === 'barber') { router.replace('/barber'); return; }
        dispatch((st) => login(st, { name: prof?.full_name ?? '', phone: prof?.phone ?? '' }));
        const next = intent.next && intent.next.startsWith('/') && !intent.next.startsWith('//') ? intent.next : '/explore';
        router.replace(next);
      } catch (error) {
        if (active) setMessage((error as Error).message || 'حصلت مشكلة. جرّب تاني.');
      }
    })();
    return () => { active = false; };
  }, [dispatch, router]);

  return (
    <main className="onb">
      <section className="onb-in grid gap-3" aria-live="polite">
        <span className="lp-logo" style={{ justifySelf: 'center' }}><span className="pole" aria-hidden="true" style={{ height: 30, width: 10 }} />احلقلي</span>
        <h1 className="onb-title">تسجيل الدخول</h1>
        <p className="muted text-center">{message}</p>
        <Link href="/login" className="btn ghost">الرجوع لصفحة الدخول</Link>
      </section>
    </main>
  );
}
