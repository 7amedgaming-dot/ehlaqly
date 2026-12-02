'use client';
import { useIosApp } from '@/lib/useNative';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { GoogleMark } from '@/components/SocialMarks';
import TermsCheck from '@/components/TermsCheck';
import { useT } from '@/components/PrefsProvider';
import { PHONE_RE, onlyDigits } from '@/lib/format';
import { guestSignIn, myProfile, signInSocial, socialProviders, type Role } from '@/lib/sb';

/**
 * «دخول سريع»: name + phone, no password. This device gets its own session; a typed number never
 * opens someone else's account.
 *  - customer: books right away (bookings stay on this phone)
 *  - barber: looks around (plans and options); opening a shop needs a full account with both a phone and a Gmail
 * Next to it, a full account: Google, or the phone number + a password (a WhatsApp code confirms the
 * number). Either one can link the other later; a barber needs both.
 */
export default function CustomerEntry({ role, next, onIn, onFull, onHave, onBack }: {
  role: Role; next: string; onIn: (name: string, phone: string) => void; onFull: () => void; onHave: () => void; onBack: () => void;
}) {
  const t = useT();
  const ios = useIosApp();
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [google, setGoogle] = useState(false);
  const [busy, setBusy] = useState(false);
  const [agree, setAgree] = useState(false);   // R9.8: before this device's account is made
  const [err, setErr] = useState<string | null>(null);
  const barber = role === 'barber';

  useEffect(() => {
    void socialProviders().then((p) => setGoogle(p.google));
    void myProfile().then((p) => { if (p) { setName(p.full_name ?? ''); setPhone(p.phone ?? ''); } }).catch(() => {});
  }, []);

  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (name.trim().length < 2) return setErr(t('اكتب اسمك.'));
    if (!PHONE_RE.test(phone)) return setErr(t('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.'));
    if (!agree) return setErr(t('لازم توافق على الشروط وسياسة الخصوصية الأول.'));
    setBusy(true);
    try { await guestSignIn(name, phone); onIn(name.trim(), phone); }
    catch (e2) { setErr((e2 as Error).message); setBusy(false); }
  };

  return (
    <>
      <button className="back" onClick={onBack}><Icon name="arrowBack" size={20} />{t('رجوع')}</button>
      <section className="auth-card grid gap-4">
        <div className="who-head">
          <span className="who-ico sm"><Icon name={barber ? 'scissors' : 'user'} size={28} /></span>
          <h1 className="onb-title">{t('دخول سريع')}</h1>
        </div>
        <form className="grid gap-2.5" onSubmit={go} noValidate>
          <div className="field"><label htmlFor="ce-name">{t('اسمك')}</label>
            <input id="ce-name" className="input big" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div>
          <div className="field"><label htmlFor="ce-phone">{t('رقم موبايلك')}</label>
            <input id="ce-phone" className="input big num" dir="ltr" inputMode="numeric" placeholder="01xxxxxxxxx" autoComplete="tel"
              value={phone} onChange={(e) => setPhone(onlyDigits(e.target.value, 11))} /></div>
          <span className="muted small">{barber
            ? ios ? t('افتح حساب كامل برقم موبايلك عشان تدير محلك.') : t('من غير كلمة سر. تتفرج على الباقات وكل حاجة. عشان تفتح محلك لازم حساب كامل.')
            : t('من غير كلمة سر. الحلاق بيكلمك على الرقم ده.')}</span>
          <TermsCheck id="ce-terms" checked={agree} onChange={setAgree} />
          {err && <p className="err-box" role="alert"><Icon name="alert" size={18} /><span>{err}</span></p>}
          <button className="btn xl" disabled={busy}>{busy ? t('لحظة...') : t('ادخل')}</button>
        </form>
        <div className="or-line"><span>{t('أو حساب كامل')}</span></div>
        {ios === false && google && (
          <button type="button" className="btn ghost social google" onClick={() => void signInSocial('google', role, next).catch((e) => setErr((e as Error).message))}>
            <GoogleMark />{barber ? t('كمّل بحساب Google') : t('عندك حساب بـ Google؟ ادخل بيه')}</button>
        )}
        <button type="button" className="btn ghost" onClick={onFull}><Icon name="phone" size={18} />{t('اعمل حساب برقم الموبايل')}</button>
        <span className="muted small text-center">{barber
          ? ios ? t('تقدر تدخل برقم موبايلك وكلمة السر.') : t('حساب الحلاق لازم يبقى مربوط برقم الموبايل والجيميل الاتنين.')
          : t('بالحساب الكامل حجوزاتك بتظهرلك على أي موبايل، ولو نسيت كلمة السر يوصلك كود على واتساب أو الجيميل.')}</span>
        <button type="button" className="link-btn" onClick={onHave}>{t('عندي حساب، ادخل')}</button>
      </section>
      {!barber && <Link href={next} className="muted small underline text-center">{t('اتفرج على الحلاقين الأول')}</Link>}
    </>
  );
}
