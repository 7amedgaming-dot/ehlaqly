'use client';
import { useIosApp } from '@/lib/useNative';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import RecoveryEmail from '@/components/RecoveryEmail';
import { call, hasSession, isAnonymous, linkPhoneFinish, linkPhoneStart, linkSocial, type SignInWays } from '@/lib/sb';
import { GoogleMark } from '@/components/SocialMarks';
import { COUNTRIES, DEFAULT_COUNTRY, toE164, type Country } from '@/lib/phone';
import { useT } from '@/components/PrefsProvider';
import { onlyDigits, onlyPhone } from '@/lib/format';

/**
 * «طرق الدخول» in «حسابي» (customer), «ملفي» (barber) and the admin's settings: link the way in the
 * account doesn't have yet.
 *  - Signed in with a phone → «اربط إيميل» (confirmed by an e-mail code): then the e-mail signs in with
 *    the same password and gets «نسيت كلمة السر» codes.
 *  - Signed in with Google / Facebook / e-mail → «اربط رقم موبايل» (confirmed by a WhatsApp code when
 *    codes are on, else saved as not confirmed): a confirmed phone signs in with phone + password.
 * One e-mail and one phone per account; one that belongs to another account is refused, never merged.
 * The way the account signs in itself can't be removed.
 */
export default function LinkWays({ onChange }: { onChange?: () => void } = {}) {
  const t = useT();
  const ios = useIosApp();
  const [ways, setWays] = useState<SignInWays | null>(null);
  const [country, setCountry] = useState<Country>(DEFAULT_COUNTRY);
  const [typed, setTyped] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);

  const [anon, setAnon] = useState(false);
  const load = async () => {
    if (!(await hasSession().catch(() => false))) return;
    setAnon(await isAnonymous().catch(() => false));
    setWays(await call<SignInWays>('my_sign_in_ways').catch(() => null));
    onChange?.();
  };
  useEffect(() => { void load(); }, []);
  if (!ways) return null;

  // a customer with no account (this device only): Google keeps the bookings on every device
  if (anon) {
    if (ios !== false) return null;
    return (
      <section className="card grid gap-2" aria-label={t('طرق الدخول')}>
        <b className="row"><Icon name="key" size={20} />{t('احفظ حجوزاتك')}</b>
        <span className="muted small">{t('إنت داخل من الموبايل ده بس. اربط Gmail وحجوزاتك هتظهرلك على أي موبايل.')}</span>
        <button type="button" className="btn ghost social google" onClick={() => void linkSocial('google', location.pathname).catch((e) => setMsg({ ok: false, t: (e as Error).message }))}>
          <GoogleMark />{t('اربط Gmail')}</button>
        {msg && <p className="err" role="status"><span>{t(msg.t)}</span></p>}
      </section>
    );
  }

  // a phone account: its number is the sign-in; the e-mail is what it can add
  if (ways.login === 'phone') {
    return (
      <section className="card grid gap-2" aria-label={t('طرق الدخول')}>
        <b className="row"><Icon name="key" size={20} />{t('طرق الدخول')}</b>
        <div className="between">
          <span className="row"><Icon name="phone" size={18} />{t('رقم الموبايل')}</span>
          <span><b dir="ltr">{ways.phone}</b> <span className="pill">{t('بتدخل بيه')}</span></span>
        </div>
        <span className="muted small">{t('اربط إيميل: تدخل بيه بنفس كلمة السر، ويوصلك عليه كود لو نسيتها.')}</span>
        <RecoveryEmail bare onChange={() => void load()} />
      </section>
    );
  }

  const start = async (raw = typed, c = country) => {
    setMsg(null);
    const p = raw.startsWith('+') ? (/^\+[1-9]\d{7,14}$/.test(raw) ? raw : null) : toE164(c, raw);
    if (!p) return setMsg({ ok: false, t: t('رقم الموبايل مش مظبوط.') });
    setBusy(true);
    try {
      const r = await linkPhoneStart(p);
      if (r.linked) {   // codes are off: saved, not confirmed
        setTyped(''); await load();
        setMsg({ ok: true, t: t('اتحفظ الرقم، بس لسه متأكدش. هتقدر تدخل بيه لما تأكده بكود على واتساب.') });
      } else { setSentTo(p); if (r.devCode) setCode(r.devCode); setMsg({ ok: true, t: t('بعتنالك كود على واتساب على الرقم ده.') }); }
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    setBusy(false);
  };
  const finish = async () => {
    setMsg(null); setBusy(true);
    try {
      await linkPhoneFinish(sentTo!, code);
      setSentTo(null); setCode(''); setTyped(''); await load();
      setMsg({ ok: true, t: t('اتربط الرقم. تقدر تدخل بيه بكلمة السر بتاعة حسابك.') });
    } catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    setBusy(false);
  };
  const unlink = async () => {
    setMsg(null); setBusy(true);
    try { await call('phone_unlink'); await load(); setMsg({ ok: true, t: t('اتشال الرقم.') }); }
    catch (e) { setMsg({ ok: false, t: (e as Error).message }); }
    setBusy(false);
  };

  return (
    <section className="card grid gap-2" aria-label={t('طرق الدخول')}>
      <b className="row"><Icon name="key" size={20} />{t('طرق الدخول')}</b>
      {ways.login === 'email' && <span className="muted small">{t('حسابك داخل بالإيميل.')}</span>}
      {ways.phone && !sentTo ? (
        <div className="between">
          <span className="row"><Icon name="phone" size={18} /><b dir="ltr">{ways.phone}</b>
            <span className={ways.phone_verified ? 'pill ok' : 'pill'}>{ways.phone_verified ? t('متأكد') : t('لسه متأكدش')}</span></span>
          <span className="row">
            {!ways.phone_verified && <button type="button" className="link-btn small" disabled={busy}
              onClick={() => void start(ways.phone!, DEFAULT_COUNTRY)}>{t('أكّده')}</button>}
            <button type="button" className="link-btn small" disabled={busy} onClick={() => void unlink()}>{t('شيله')}</button>
          </span>
        </div>
      ) : !sentTo ? (
        <>
          <span className="muted small">{t('اربط رقم موبايل: تدخل بيه بكلمة السر، ويوصلك عليه كود على واتساب لو نسيتها.')}</span>
          <div className="row" dir="ltr">
            <select className="input country" style={{ width: 'auto' }} value={country.code} aria-label={t('الدولة')}
              onChange={(e) => setCountry(COUNTRIES.find((c) => c.code === e.target.value) ?? DEFAULT_COUNTRY)}>
              {COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.flag} +{c.dial}</option>)}
            </select>
            <input className="input num" inputMode="numeric" autoComplete="tel-national" placeholder={country.code === 'EG' ? '01xxxxxxxxx' : t('رقمك')} aria-label={country.code === 'EG' ? '01xxxxxxxxx' : t('رقمك')}
              value={typed} onChange={(e) => setTyped(onlyPhone(e.target.value, 16))} />
            <button type="button" className="btn sm" style={{ width: 'auto' }} disabled={busy || typed.length < 7} onClick={() => void start()}>{busy ? '...' : t('اربط')}</button>
          </div>
        </>
      ) : (
        <>
          <span className="muted small">{t('اكتب الكود اللي وصلك على واتساب على')} <b dir="ltr">{sentTo}</b></span>
          <div className="row">
            <input className="input num code-input" dir="ltr" inputMode="numeric" autoComplete="one-time-code" maxLength={6} placeholder="••••••" aria-label="••••••"
              value={code} onChange={(e) => setCode(onlyDigits(e.target.value, 6))} />
            <button type="button" className="btn sm" style={{ width: 'auto' }} disabled={busy || code.length !== 6} onClick={() => void finish()}>{busy ? '...' : t('تأكيد')}</button>
          </div>
          <button type="button" className="link-btn small" onClick={() => { setSentTo(null); setCode(''); }}>{t('غيّر الرقم أو ابعت تاني')}</button>
        </>
      )}
      {ways.login === 'social' && ways.phone_verified && (
        <span className="muted small">{t('حسابك من Google أو Facebook ومالوش كلمة سر. عشان تدخل بالرقم، اعمل كلمة سر من «نسيت كلمة السر» بكود على الرقم.')}</span>
      )}
      {msg && <p className={msg.ok ? 'note ok' : 'err'} role="status"><span>{t(msg.t)}</span></p>}
    </section>
  );
}
