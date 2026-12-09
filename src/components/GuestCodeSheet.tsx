'use client';
import { useEffect, useRef, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import { linkPhoneFinish, linkPhoneStart } from '@/lib/sb';
import { DEFAULT_COUNTRY, toE164 } from '@/lib/phone';
import { onlyDigits } from '@/lib/format';

/**
 * Booking without an account (owner's decision 2026-12-09): the first booking on this device needs a 6-digit
 * WhatsApp code to the number. It opens over the shop page, sends the code at once, and on the right code the
 * booking goes on (onDone). A number that already has an account → onHasAccount (the sign-in sheet).
 */
export default function GuestCodeSheet({ phone, onDone, onHasAccount, onClose }: {
  phone: string; onDone: () => void; onHasAccount: (message: string) => void; onClose: () => void;
}) {
  const t = useT();
  const e164 = phone.startsWith('+') ? phone : toE164(DEFAULT_COUNTRY, phone);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const started = useRef(false);

  const send = async () => {
    if (!e164) return;
    setErr(null); setBusy(true);
    try { const r = await linkPhoneStart(e164); setSent(true); if (r.devCode) setCode(r.devCode); }
    catch (e) { setErr((e as Error).message); }
    setBusy(false);
  };
  useEffect(() => { if (!started.current) { started.current = true; void send(); } });   // once, on open

  const confirm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!e164 || code.length !== 6) return;
    setErr(null); setBusy(true);
    try { await linkPhoneFinish(e164, code); onDone(); }
    catch (x) {
      if ((x as { exists?: boolean }).exists) return onHasAccount((x as Error).message);
      setErr((x as Error).message); setBusy(false);
    }
  };

  return (
    <div className="sheet-back" onClick={() => !busy && onClose()}>
      <form className="sheet" role="dialog" aria-modal="true" aria-labelledby="gcs-title" onClick={(e) => e.stopPropagation()} onSubmit={confirm} noValidate>
        <div className="between">
          <b id="gcs-title" className="row"><Icon name="phone" size={20} />{t('أكّد رقمك')}</b>
          <button type="button" className="icon-btn" aria-label={t('اقفل')} onClick={onClose}><Icon name="x" size={18} /></button>
        </div>
        <span className="small muted">{t('أول حجز من الموبايل ده: هنبعتلك كود من 6 أرقام على واتساب على')} <b dir="ltr">{e164}</b></span>
        <input className="input big num code-input" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••"
          value={code} onChange={(e) => setCode(onlyDigits(e.target.value, 6))} autoFocus aria-label={t('الكود')} />
        {err && <p className="err" role="alert">{t(err)}</p>}
        <button type="submit" className="btn lg" disabled={busy || code.length !== 6}>{busy ? t('لحظة...') : t('أكّد واحجز')}</button>
        {sent && <button type="button" className="btn ghost" disabled={busy} onClick={() => void send()}>{t('ابعت الكود تاني')}</button>}
      </form>
    </div>
  );
}
