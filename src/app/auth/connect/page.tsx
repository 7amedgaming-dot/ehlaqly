'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import HomeLogo from '@/components/HomeLogo';
import Icon from '@/components/Icon';
import { GoogleMark, FacebookMark } from '@/components/SocialMarks';
import { linkSocial, linkedSocial, socialProviders } from '@/lib/sb';

const safe = (n: string | null) => (n && n.startsWith('/') && !n.startsWith('//') ? n : null);

/**
 * Optional step right after a new phone account (and after signing in to link a provider):
 * link Google or Facebook to this same account, or «تخطي الآن». A linked Google account's e-mail
 * is then used for «نسيت كلمة السر». Nothing is required here.
 */
export default function ConnectPage() {
  const router = useRouter();
  const [next, setNext] = useState('/explore');
  const [want, setWant] = useState<string | null>(null);
  const [on, setOn] = useState<{ google: boolean; facebook: boolean } | null>(null);
  const [linked, setLinked] = useState<string[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    setNext(safe(p.get('next')) ?? (p.get('as') === 'barber' ? '/barber' : '/explore'));
    setWant(p.get('link'));
    void socialProviders().then((s) => setOn({ google: s.google, facebook: s.facebook }));
    void linkedSocial().then((l) => setLinked(l.map((x) => x.provider))).catch(() => null);
  }, []);

  const connect = async (p: 'google' | 'facebook') => {
    setErr(null); setBusy(p);
    try { await linkSocial(p, next); } catch (e) { setErr((e as Error).message); setBusy(null); }
  };

  const options = (['google', 'facebook'] as const).filter((p) => on?.[p] && !linked.includes(p));
  return (
    <main className="onb auth">
      <section className="onb-in grid gap-3">
        <div className="auth-top"><HomeLogo size={38} /></div>
        <div className="auth-card grid gap-3">
          <div className="text-center grid gap-1">
            <span className="who-ico sm" style={{ margin: '0 auto' }}><Icon name="shield" size={28} /></span>
            <h1 className="onb-title">اربط حسابك (اختياري)</h1>
            <p className="muted small">
              {want ? `اربط ${want === 'facebook' ? 'Facebook' : 'Google'} بحسابك عشان تدخل بيه المرة الجاية.`
                : 'اربط Google أو Facebook عشان تدخل أسرع. لو ربطت Google، نقدر نبعتلك كود على إيميله لو نسيت كلمة السر.'}
            </p>
          </div>
          {on === null && <p className="muted small text-center">لحظة...</p>}
          {options.map((p) => (
            <button key={p} type="button" className={`btn ghost social ${p}`} disabled={busy !== null} onClick={() => void connect(p)}>
              {p === 'google' ? <GoogleMark /> : <FacebookMark />}
              {busy === p ? 'لحظة...' : `اربط ${p === 'google' ? 'Google' : 'Facebook'}`}
            </button>
          ))}
          {on && options.length === 0 && <p className="muted small text-center">{linked.length ? 'حسابك مربوط بالفعل.' : 'الربط مش متاح دلوقتي. تقدر تربط بعدين من «حسابي».'}</p>}
          {err && <p className="err-box" role="alert"><Icon name="alert" size={18} /><span>{err}</span></p>}
          <button type="button" className="btn xl" disabled={busy !== null} onClick={() => router.replace(next)}>تخطي الآن</button>
        </div>
      </section>
    </main>
  );
}
