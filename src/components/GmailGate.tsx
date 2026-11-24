'use client';
import { useState } from 'react';
import Icon from '@/components/Icon';
import RecoveryEmail from '@/components/RecoveryEmail';
import { GoogleMark } from '@/components/SocialMarks';
import { useT } from '@/components/PrefsProvider';
import { linkSocial } from '@/lib/sb';

/**
 * Before a barber opens or joins a shop: link a Gmail (required). Their confirmation codes go there.
 * Google in one tap, or (phone accounts) an e-mail confirmed with a code. The database refuses a
 * shop without it too (has_gmail).
 */
export default function GmailGate({ onDone }: { onDone: () => void }) {
  const t = useT();
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="card grid gap-3" style={{ maxWidth: 520, margin: '0 auto' }}>
      <b className="row"><Icon name="shield" size={22} />{t('اربط Gmail الأول')}</b>
      <span className="muted">{t('لازم حساب الحلاق يبقى مربوط بـ Gmail. عليه بيوصلك كود التأكيد ولو نسيت كلمة السر.')}</span>
      <button type="button" className="btn lg ghost social google"
        onClick={() => void linkSocial('google', '/barber').catch((e) => setErr((e as Error).message))}>
        <GoogleMark />{t('اربط حساب Google')}</button>
      <div className="or-line"><span>{t('أو بكود على الإيميل')}</span></div>
      <RecoveryEmail bare onChange={onDone} />
      {err && <p className="err" role="alert">{err}</p>}
    </div>
  );
}
