'use client';
import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import PasswordInput from '@/components/PasswordInput';
import { newPasswordError, passwordStrength } from '@/lib/password';
import { sb } from '@/lib/sb';
import { useT } from '@/components/PrefsProvider';

type Acct = { email: string; hasPassword: boolean } | null;

/**
 * «تغيير كلمة المرور» for the signed-in person (customers and barbers).
 * The current password is checked by signing in again with the account's own sign-in e-mail,
 * then Supabase saves the new one. Nothing is stored here. Google-only accounts have no password.
 */
export default function ChangePassword() {
  const t = useT();
  const [acct, setAcct] = useState<Acct | undefined>(undefined);
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);

  useEffect(() => {
    void sb().auth.getUser().then(({ data }) => {
      const u = data.user;
      if (!u?.email) { setAcct(null); return; }
      const providers = (u.identities ?? []).map((i) => i.provider);
      // phone accounts are e-mail+password users; an account that only has Google has no password
      setAcct({ email: u.email, hasPassword: providers.length === 0 || providers.includes('email') });
    }).catch(() => setAcct(null));
  }, []);

  if (acct === undefined || acct === null) return null;

  const reset = () => { setCurrent(''); setNext(''); setAgain(''); setShow(false); };

  const save = async (e: React.FormEvent) => {
    e.preventDefault(); setMsg(null);
    if (!current) return setMsg({ ok: false, t: t('اكتب كلمة السر الحالية.') });
    const bad = newPasswordError(next, again, current);
    if (bad) return setMsg({ ok: false, t: bad });
    setBusy(true);
    try {
      const { error: wrong } = await sb().auth.signInWithPassword({ email: acct.email, password: current });
      if (wrong) throw new Error(wrong.status === 400 ? t('كلمة السر الحالية مش مظبوطة.') : t('مقدرناش نتأكد دلوقتي. جرّب تاني بعد شوية.'));
      const { error } = await sb().auth.updateUser({ password: next });
      if (error) {
        if (/same|different/i.test(error.message)) throw new Error(t('كلمة السر الجديدة لازم تكون غير الحالية.'));
        if (/weak|short/i.test(error.message)) throw new Error(t('كلمة السر ضعيفة. خليها أطول وفيها حروف وأرقام.'));
        throw new Error(t('مقدرناش نغيّر كلمة السر. جرّب تاني.'));
      }
      await sb().auth.signOut({ scope: 'others' }).catch(() => null);   // every other device has to sign in again
      reset(); setOpen(false);
      setMsg({ ok: true, t: t('اتغيرت كلمة السر، وخرجنا من حسابك على أي جهاز تاني.') });
    } catch (e2) { setMsg({ ok: false, t: (e2 as Error).message }); }
    setBusy(false);
  };

  const strength = passwordStrength(next);
  const mismatch = again.length > 0 && again !== next;

  return (
    <section className="card grid gap-3" aria-labelledby="cp-h">
      <div className="between">
        <b id="cp-h" className="row"><Icon name="lock" size={20} />{t('تغيير كلمة المرور')}</b>
        {acct.hasPassword && !open && <button type="button" className="btn sm ghost" style={{ width: 'auto' }} onClick={() => { setOpen(true); setMsg(null); }}>{t('غيّرها')}</button>}
      </div>

      {!acct.hasPassword && (
        <p className="note"><Icon name="shield" size={18} /><span>{t('إنت داخل بحساب Google، فمفيش كلمة سر هنا تتغيّر. أمان حسابك من إعدادات Google.')}</span></p>
      )}

      {acct.hasPassword && open && (
        <form className="grid gap-3" onSubmit={save} noValidate>
          <div className="field"><label htmlFor="cp-cur">{t('كلمة السر الحالية')}</label>
            <PasswordInput id="cp-cur" value={current} onChange={setCurrent} show={show} onToggle={() => setShow((x) => !x)} autoComplete="current-password" /></div>
          <div className="field"><label htmlFor="cp-new">{t('كلمة السر الجديدة')}</label>
            <PasswordInput id="cp-new" value={next} onChange={setNext} show={show} onToggle={() => setShow((x) => !x)} autoComplete="new-password" describedBy="cp-hint" />
            <span id="cp-hint" className={`pw-meter s${next ? strength : 'x'}`} aria-live="polite">
              <i /><i /><i />
              <span>{!next ? t('6 حروف أو أرقام على الأقل') : strength === 2 ? t('قوية') : strength === 1 ? t('كويسة') : t('ضعيفة، خليها أطول')}</span>
            </span></div>
          <div className="field"><label htmlFor="cp-again">{t('اكتب الجديدة تاني')}</label>
            <PasswordInput id="cp-again" value={again} onChange={setAgain} show={show} onToggle={() => setShow((x) => !x)} autoComplete="new-password" invalid={mismatch} describedBy="cp-match" />
            {again.length > 0 && <span id="cp-match" className={`small ${mismatch ? 'err' : 'ok-text'}`}>{mismatch ? t('مش زي الجديدة') : t('زي بعض')}</span>}</div>
          {msg && !msg.ok && <p className="err" role="alert">{msg.t}</p>}
          <div className="row">
            <button className="btn" disabled={busy}>{busy ? <><span className="spin" aria-hidden="true" />{t('بنغيّر...')}</> : t('احفظ كلمة السر')}</button>
            <button type="button" className="btn ghost" style={{ width: 'auto' }} disabled={busy} onClick={() => { reset(); setOpen(false); setMsg(null); }}>{t('إلغاء')}</button>
          </div>
        </form>
      )}
      {msg && (msg.ok || !open) && <p className={msg.ok ? 'note ok' : 'err'} role="status"><span>{msg.t}</span></p>}
    </section>
  );
}
