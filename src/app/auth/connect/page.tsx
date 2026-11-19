'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import HomeLogo from '@/components/HomeLogo';
import Icon from '@/components/Icon';
import { linkSocial, socialProviders, type Role } from '@/lib/sb';

export default function ConnectAccountPage() {
  const router = useRouter();
  const [role, setRole] = useState<Role>('customer');
  const [next, setNext] = useState('/explore');
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const chosen: Role = params.get('role') === 'barber' ? 'barber' : 'customer';
    const rawNext = params.get('next');
    setRole(chosen);
    setNext(rawNext && rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : (chosen === 'barber' ? '/barber' : '/explore'));
  }, []);
  const [providers, setProviders] = useState<{ google: boolean; facebook: boolean } | null>(null);
  const [busy, setBusy] = useState<'google' | 'facebook' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { void socialProviders().then((p) => setProviders({ google: p.google, facebook: p.facebook })); }, []);
  const connect = async (provider: 'google' | 'facebook') => {
    setError(null); setBusy(provider);
    try { await linkSocial(provider, role, next); }
    catch (e) { setError((e as Error).message); setBusy(null); }
  };

  return (
    <main className="onb auth">
      <section className="onb-in grid gap-3">
        <div className="auth-top"><HomeLogo size={38} /></div>
        <div className="auth-card grid gap-3">
          <div className="text-center grid gap-1">
            <span className="who-ico sm" style={{ margin: '0 auto' }}><Icon name="shield" size={28} /></span>
            <h1 className="onb-title">أمّن حسابك</h1>
            <p className="muted small">اربط Google عشان نستخدم بريده الموثّق في استعادة كلمة السر، أو اربط Facebook لتسجيل دخول أسهل. تقدر تتخطى الخطوة دي.</p>
          </div>
          <button type="button" className="btn ghost social google" disabled={busy !== null || providers === null || providers.google === false} onClick={() => void connect('google')}>
            <b>G</b>{busy === 'google' ? 'جاري ربط Google...' : 'ربط حساب Google'}
          </button>
          <button type="button" className="btn ghost social facebook" disabled={busy !== null || providers === null || providers.facebook === false} onClick={() => void connect('facebook')}>
            <b>f</b>{busy === 'facebook' ? 'جاري ربط Facebook...' : 'ربط حساب Facebook'}
          </button>
          {providers && !providers.google && <p className="muted small">ربط Google غير مفعّل حاليًا في إعدادات تسجيل الدخول.</p>}
          {providers && !providers.facebook && <p className="muted small">ربط Facebook غير مفعّل حاليًا في إعدادات تسجيل الدخول.</p>}
          {error && <p className="err-box" role="alert">{error}</p>}
          <button type="button" className="btn xl" disabled={busy !== null} onClick={() => router.replace(next)}>تخطي الآن</button>
          <Link href={next} className="link-btn small">المتابعة إلى التطبيق</Link>
        </div>
      </section>
    </main>
  );
}
