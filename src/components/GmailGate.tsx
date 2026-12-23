'use client';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import RecoveryEmail from '@/components/RecoveryEmail';
import LinkWays from '@/components/LinkWays';
import { GoogleMark } from '@/components/SocialMarks';
import { useT } from '@/lib/prefs-context';
import { useIosApp } from '@/lib/useNative';
import { callOr, linkSocial } from '@/lib/sb';

/**
 * Before a barber opens or joins a shop: link a Gmail (required). Their confirmation codes go there.
 * Google in one tap, or (phone accounts) an e-mail confirmed with a code. The database refuses a
 * shop without it too (has_gmail).
 */
export default function GmailGate({ onDone }: { onDone: () => void }) {
  const t = useT();
  const ios = useIosApp();
  const [err, setErr] = useState<string | null>(null);
  // the e-mail the Ehlaqly team wrote with this barber's shop; he still confirms it with a code
  const [suggest, setSuggest] = useState('');
  useEffect(() => {
    let live = true;
    void callOr<{ email?: string | null }[]>('my_shop_drafts', {}, async () => []).then((x) => { if (live) setSuggest(x?.[0]?.email ?? ''); }).catch(() => {});
    return () => { live = false; };
  }, []);
  return (
    <div className="card grid gap-3" style={{ maxWidth: 520, margin: '0 auto' }}>
      <b className="row"><Icon name="shield" size={22} />{t(ios ? 'أكّد إيميلك الأول' : 'اربط Gmail الأول')}</b>
      <span className="muted">{t(ios ? 'أكّد إيميلك بكود عشان تفتح محلك أو تنضم لمحل.' : 'لازم حساب الحلاق يبقى مربوط بـ Gmail. عليه بيوصلك كود التأكيد ولو نسيت كلمة السر.')}</span>
      {ios === false && <>
      <button type="button" className="btn lg ghost social google"
        onClick={() => void linkSocial('google', '/barber').catch((e) => setErr((e as Error).message))}>
        <GoogleMark />{t('اربط حساب Google')}</button>
      <div className="or-line"><span>{t('أو بكود على الإيميل')}</span></div>
      </>}
      <RecoveryEmail bare suggest={suggest} onChange={onDone} />
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  );
}

/**
 * Before a barber opens or joins a shop: link a phone number too (required). A Google account adds it
 * here, confirmed by a WhatsApp code when codes are on. Customers reach the shop on this number.
 */
export function PhoneGate({ onDone }: { onDone: () => void }) {
  const t = useT();
  return (
    <div className="grid gap-3" style={{ maxWidth: 520, margin: '0 auto' }}>
      <div className="card grid gap-2">
        <b className="row"><Icon name="phone" size={22} />{t('اربط رقم موبايلك')}</b>
        <span className="muted">{t('لازم حساب الحلاق يبقى مربوط برقم موبايل كمان. هيوصلك عليه كود على واتساب.')}</span>
      </div>
      <LinkWays onChange={onDone} />
    </div>
  );
}
