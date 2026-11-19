'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useApp } from '@/lib/store';
import { demoAdminLogin, login } from '@/lib/actions';
import { myProfile, sb, whoami } from '@/lib/sb';
import HomeLogo from '@/components/HomeLogo';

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
        const code = new URLSearchParams(window.location.search).get('code');
        if (code) {
          const { error } = await sb().auth.exchangeCodeForSession(code);
          if (error) throw error;
        }
        const { data } = await sb().auth.getUser();
        if (!data.user) throw new Error('ماقدرناش نكمل تسجيل الدخول. جرّب تاني.');
        let intent: { kind?: string; provider?: string; role?: string; next?: string } = {};
        try { intent = JSON.parse(localStorage.getItem('ehlaqly:intent') || '{}'); localStorage.removeItem('ehlaqly:intent'); } catch { /* none */ }

        if (intent.kind === 'link') {
          const session = (await sb().auth.getSession()).data.session;
          if (!session) throw new Error('الجلسة انتهت. ادخل تاني وحاول تربط الحساب.');
          if (intent.provider === 'google') {
            const response = await fetch('/api/email/social-link', {
              method: 'POST',
              headers: { Authorization: `Bearer ${session.access_token}` },
              cache: 'no-store',
            });
            const result = await response.json().catch(() => ({})) as { error?: string; email?: string };
            if (!response.ok || result.error) throw new Error(result.error || 'مقدرناش نثبت إيميل Google.');
            setMessage(`تم ربط Google وتأمين استرداد الحساب على ${result.email}.`);
          } else {
            setMessage('تم ربط Facebook بحسابك.');
          }
          const target = intent.next && intent.next.startsWith('/') && !intent.next.startsWith('//') ? intent.next : (intent.role === 'barber' ? '/barber' : '/explore');
          router.replace(target);
          return;
        }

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
        <div className="auth-top"><HomeLogo size={38} /></div>
        <h1 className="onb-title">تسجيل الدخول</h1>
        <p className="muted text-center">{message}</p>
        <Link href="/login" className="btn ghost">الرجوع لصفحة الدخول</Link>
      </section>
    </main>
  );
}
