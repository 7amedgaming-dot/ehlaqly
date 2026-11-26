'use client';
import { onlyDigits } from '@/lib/format';
import { useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import { linkPhoneFinish, linkPhoneStart } from '@/lib/sb';
import { DEFAULT_COUNTRY, toE164 } from '@/lib/phone';

/**
 * «الرقم مش متأكد» in «حسابي»: tap it → a 6-digit code on WhatsApp to the account's number → type it
 * → «الرقم متأكد». Works for a phone account (its own number) and for a number linked to a Google account.
 */
export default function VerifyPhone({ phone, verified, onDone }: { phone: string | null; verified: boolean; onDone: () => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const e164 = phone ? (phone.startsWith('+') ? phone : toE164(DEFAULT_COUNTRY, phone)) : null;

  if (verified) return <span className="pill ok">{t('الرقم متأكد')}</span>;
  if (!e164) return null;

  const send = async () => {
    setMsg(null); setBusy(true);
    try {
      const r = await linkPhoneStart(e164);
      setSent(true); if (r.devCode) setCode(r.devCode);
      setMsg({ ok: true, t: t('بعتنالك كود على واتساب على الرقم ده.') });
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    setBusy(false);
  };
  const confirm = async () => {
    setMsg(null); setBusy(true);
    try { await linkPhoneFinish(e164, code); setOpen(false); onDone(); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    setBusy(false);
  };

  return (
    <>
      <button type="button" className="pill off" style={{ border: 0, cursor: 'pointer', font: 'inherit' }} onClick={() => setOpen(true)}>
        {t('الرقم مش متأكد')} · {t('أكّده')}</button>
      {open && (
        <div className="sheet-back" onClick={() => !busy && setOpen(false)}>
          <section className="sheet" role="dialog" aria-modal="true" aria-label={t('أكّد رقمك')} onClick={(e) => e.stopPropagation()}>
            <b className="h3 row"><Icon name="phone" size={22} />{t('أكّد رقمك')}</b>
            <span className="muted">{t('هنبعتلك كود من 6 أرقام على واتساب على')} <b dir="ltr">{e164}</b></span>
            {sent && (
              <input className="input big num code-input" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••"
                value={code} onChange={(e) => setCode(onlyDigits(e.target.value).slice(0, 6))} autoFocus aria-label={t('الكود')} />
            )}
            {msg && <p className={msg.ok ? 'note ok' : 'err-box'} role="status"><span>{msg.t}</span></p>}
            {sent
              ? <button className="btn lg" disabled={busy || code.length !== 6} onClick={() => void confirm()}>{busy ? t('لحظة...') : t('تأكيد')}</button>
              : <button className="btn lg" disabled={busy} onClick={() => void send()}>{busy ? t('لحظة...') : t('ابعتلي الكود')}</button>}
            {sent && <button className="btn ghost" disabled={busy} onClick={() => void send()}>{t('ابعت الكود تاني')}</button>}
            <button className="btn ghost" disabled={busy} onClick={() => setOpen(false)}>{t('بعدين')}</button>
          </section>
        </div>
      )}
    </>
  );
}
