'use client';
import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import HomeLogo from '@/components/HomeLogo';
import Icon from '@/components/Icon';
import LinkWays from '@/components/LinkWays';
import { GoogleMark, FacebookMark } from '@/components/SocialMarks';
import { call, linkSocial, linkedSocial, socialProviders, type SignInWays } from '@/lib/sb';

const safe = (n: string | null) => (n && n.startsWith('/') && !n.startsWith('//') ? n : null);

/**
 * The step right after a new account (and after signing in to link a provider): add the other way in.
 *  - A phone account: link Google (or Facebook). Its e-mail then gets «نسيت كلمة السر» codes too.
 *  - A Google / Facebook account: link a phone number, confirmed by a WhatsApp code.
 * Customers can skip («تخطي الآن»). A barber needs both, so the barber screen asks again until both
 * are there (see GmailGate / the phone gate on /barber); here the barber just sees «كمّل».
 */
export default function ConnectPage() {
  const router = useRouter();
  const [next, setNext] = useState('/explore');
  const [barber, setBarber] = useState(false);
  const [want, setWant] = useState<string | null>(null);
  const [on, setOn] = useState<{ google: boolean; facebook: boolean } | null>(null);
  const [linked, setLinked] = useState<string[]>([]);
  const [ways, setWays] = useState<SignInWays | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    void linkedSocial().then((l) => setLinked(l.map((x) => x.provider))).catch(() => null);
    setWays(await call<SignInWays>('my_sign_in_ways').catch(() => null));
  }, []);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    setBarber(p.get('as') === 'barber');
    setNext(safe(p.get('next')) ?? (p.get('as') === 'barber' ? '/barber' : '/explore'));
    setWant(p.get('link'));
    void socialProviders().then((s) => setOn({ google: s.google, facebook: s.facebook }));
    void load();
  }, [load]);

  const connect = async (p: 'google' | 'facebook') => {
    setErr(null); setBusy(p);
    try { await linkSocial(p, `${location.pathname}${location.search}`); } catch (e) { setErr((e as Error).message); setBusy(null); }
  };

  const options = (['google', 'facebook'] as const).filter((p) => on?.[p] && !linked.includes(p) && (!barber || p === 'google'));
  const phoneAccount = ways?.login === 'phone';
  const hasPhone = phoneAccount || !!ways?.phone;
  const hasGmail = linked.includes('google') || ways?.login === 'email' || !!ways?.email;
  const done = hasPhone && hasGmail;

  return (
    <main className="onb auth">
      <section className="onb-in grid gap-3">
        <div className="auth-top"><HomeLogo size={38} /></div>
        <div className="auth-card grid gap-3">
          <div className="text-center grid gap-1">
            <span className="who-ico sm" style={{ margin: '0 auto' }}><Icon name="shield" size={28} /></span>
            <h1 className="onb-title">{barber ? 'كمّل حساب الحلاق' : 'اربط حسابك (اختياري)'}</h1>
            <p className="muted small">
              {barber ? 'حساب الحلاق لازم يبقى مربوط برقم الموبايل والجيميل الاتنين.'
                : want ? `اربط ${want === 'facebook' ? 'Facebook' : 'Google'} بحسابك عشان تدخل بيه المرة الجاية.`
                : phoneAccount ? 'اربط Google عشان تدخل أسرع، ويوصلك كود على إيميله لو نسيت كلمة السر.'
                : 'اربط رقم موبايلك عشان تدخل بيه، ويوصلك كود على واتساب لو نسيت كلمة السر.'}
            </p>
          </div>
          {(on === null || ways === null) && <p className="muted small text-center">لحظة...</p>}

          {/* a phone account adds Google */}
          {ways && phoneAccount && !hasGmail && options.map((p) => (
            <button key={p} type="button" className={`btn ghost social ${p}`} disabled={busy !== null} onClick={() => void connect(p)}>
              {p === 'google' ? <GoogleMark /> : <FacebookMark />}
              {busy === p ? 'لحظة...' : `اربط ${p === 'google' ? 'Google' : 'Facebook'}`}
            </button>
          ))}
          {/* a Google / e-mail account adds the phone (WhatsApp code) */}
          {ways && !phoneAccount && <LinkWays onChange={() => void load()} />}

          {ways && done && <p className="note ok"><Icon name="check" size={18} /><span>حسابك مربوط برقم الموبايل والجيميل.</span></p>}
          {err && <p className="err-box" role="alert"><Icon name="alert" size={18} /><span>{err}</span></p>}
          <button type="button" className={done ? 'btn xl' : 'btn ghost'} disabled={busy !== null} onClick={() => router.replace(next)}>
            {done ? 'كمّل' : barber ? 'بعدين (لازم قبل ما تفتح المحل)' : 'تخطي الآن'}</button>
        </div>
      </section>
    </main>
  );
}
