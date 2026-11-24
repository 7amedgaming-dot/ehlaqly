'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { GoogleMark } from '@/components/SocialMarks';
import { useT } from '@/components/PrefsProvider';
import { PHONE_RE } from '@/lib/format';
import { guestSignIn, myProfile, signInSocial, socialProviders } from '@/lib/sb';

/**
 * The customer's way in: name + phone, no password. This device gets its own session (bookings
 * stay here); «كمّل بحساب Google» keeps them on every device. A typed number never opens someone
 * else's account.
 */
export default function CustomerEntry({ next, onIn, onBack }: { next: string; onIn: (name: string, phone: string) => void; onBack: () => void }) {
  const t = useT();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [google, setGoogle] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    void socialProviders().then((p) => setGoogle(p.google));
    void myProfile().then((p) => { if (p) { setName(p.full_name ?? ''); setPhone(p.phone ?? ''); } }).catch(() => {});
  }, []);

  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (name.trim().length < 2) return setErr(t('اكتب اسمك.'));
    if (!PHONE_RE.test(phone)) return setErr(t('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.'));
    setBusy(true);
    try { await guestSignIn(name, phone); onIn(name.trim(), phone); }
    catch (e2) { setErr((e2 as Error).message); setBusy(false); }
  };

  return (
    <>
      <button className="back" onClick={onBack}><Icon name="arrowBack" size={20} />{t('رجوع')}</button>
      <section className="auth-card grid gap-4">
        <div className="who-head">
          <span className="who-ico sm"><Icon name="user" size={28} /></span>
          <h1 className="onb-title">{t('احجز دورك')}</h1>
        </div>
        <form className="grid gap-2.5" onSubmit={go} noValidate>
          <div className="field"><label htmlFor="ce-name">{t('اسمك')}</label>
            <input id="ce-name" className="input big" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div>
          <div className="field"><label htmlFor="ce-phone">{t('رقم موبايلك')}</label>
            <input id="ce-phone" className="input big num" dir="ltr" inputMode="numeric" placeholder="01xxxxxxxxx" autoComplete="tel"
              value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 11))} /></div>
          <span className="muted small">{t('من غير كلمة سر. الحلاق بيكلمك على الرقم ده.')}</span>
          {err && <p className="err-box" role="alert"><Icon name="alert" size={18} /><span>{err}</span></p>}
          <button className="btn xl" disabled={busy}>{busy ? t('لحظة...') : t('ادخل')}</button>
        </form>
        {google && (
          <>
            <div className="or-line"><span>{t('أو')}</span></div>
            <button type="button" className="btn ghost social google" onClick={() => void signInSocial('google', 'customer', next).catch((e) => setErr((e as Error).message))}>
              <GoogleMark />{t('كمّل بحساب Google')}</button>
            <span className="muted small text-center">{t('بحساب Google حجوزاتك بتظهرلك على أي موبايل.')}</span>
          </>
        )}
      </section>
      <Link href={next} className="muted small underline text-center">{t('اتفرج على الحلاقين الأول')}</Link>
    </>
  );
}
