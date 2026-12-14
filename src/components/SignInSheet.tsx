'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { GoogleMark } from '@/components/SocialMarks';
import UnifiedPhoneEntry from '@/components/UnifiedPhoneEntry';
import { useT } from '@/lib/prefs-context';
import { DEFAULT_COUNTRY, toE164 } from '@/lib/phone';
import { onlyDigits } from '@/lib/format';
import { signInPhone, signInSocial, socialProviders } from '@/lib/sb';

/**
 * Ehlaqly 2.0 decision 79: a customer with an account signs in from a bottom sheet over the shop page while
 * booking; the booking on the page (kept in sessionStorage too) stays as it was. Google leaves and comes back here.
 */
export default function SignInSheet({ onIn, onClose }: { onIn: () => void; onClose: () => void }) {
  const t = useT();
  const [unified, setUnified] = useState(false);
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [google, setGoogle] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { void socialProviders().then((p) => setGoogle(p.google)).catch(() => {}); }, []);
  useEffect(() => { void fetch('/api/auth/unified-phone', { cache: 'no-store' }).then(r => r.json()).then((j: { enabled?: boolean }) => setUnified(j.enabled === true)).catch(() => {}); }, []);
  const here = typeof location === 'undefined' ? '/' : location.pathname + location.search;
  const go = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    const p = toE164(DEFAULT_COUNTRY, phone);
    if (!p) return setErr(t('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.'));
    if (password.length < 6) return setErr(t('اكتب كلمة السر.'));
    setBusy(true);
    try { await signInPhone(p, password); onIn(); }
    catch (e2) { setErr((e2 as Error).message); setBusy(false); }
  };
  if (unified) return <div className="sheet-back"><section className="sheet" role="dialog" aria-modal="true" aria-labelledby="sis-title">
    <div className="between"><b id="sis-title">{t('ادخل بحسابك')}</b><button type="button" className="icon-btn" aria-label={t('اقفل')} onClick={onClose}><Icon name="x" size={18} /></button></div>
    <span className="small muted">{t('حجزك هيفضل زي ما هو.')}</span>
    <UnifiedPhoneEntry initialRole="customer" onIn={role => { if (role === 'barber') window.location.assign('/barber'); else onIn(); }} onLegacy={() => setUnified(false)} google={google} onGoogle={() => signInSocial('google', 'customer', here)} />
  </section></div>;
  return (
    <div className="sheet-back" onClick={() => !busy && onClose()}>
      <form className="sheet" role="dialog" aria-modal="true" aria-labelledby="sis-title" onClick={(e) => e.stopPropagation()} onSubmit={go} noValidate>
        <div className="between">
          <b id="sis-title">{t('ادخل بحسابك')}</b>
          <button type="button" className="icon-btn" aria-label={t('اقفل')} onClick={onClose}><Icon name="x" size={18} /></button>
        </div>
        <span className="small muted">{t('حجزك هيفضل زي ما هو.')}</span>
        <div className="field"><label htmlFor="sis-phone">{t('رقم موبايلك')}</label>
          <input id="sis-phone" className="input big num" dir="ltr" inputMode="numeric" placeholder="01xxxxxxxxx" autoComplete="tel"
            value={phone} onChange={(e) => setPhone(onlyDigits(e.target.value, 11))} /></div>
        <div className="field"><label htmlFor="sis-pass">{t('كلمة السر')}</label>
          <input id="sis-pass" className="input big" type="password" dir="ltr" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></div>
        {err && <p className="err" role="alert">{t(err)}</p>}
        <button type="submit" className="btn lg" disabled={busy}>{busy ? t('لحظة...') : t('ادخل')}</button>
        {google && <button type="button" className="btn ghost" disabled={busy} onClick={() => void signInSocial('google', 'customer', here).catch((x) => setErr((x as Error).message))}>
          <GoogleMark />{t('كمّل بحساب Google')}</button>}
        <Link href={`/login?as=customer&mode=signin&next=${encodeURIComponent(here)}`} className="link-btn small" style={{ justifySelf: 'center' }}>{t('نسيت كلمة السر؟')}</Link>
      </form>
    </div>
  );
}
