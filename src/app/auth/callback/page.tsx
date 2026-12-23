'use client';
import { safeInternalPath } from '@/lib/auth';
import { oauthFailureMessage } from '@/lib/oauth-failure';
import { useT } from '@/lib/prefs-context';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/lib/session';
import { discardNewSocial, myProfile, sb, whoami } from '@/lib/sb';
import HomeLogo from '@/components/HomeLogo';
import Icon from '@/components/Icon';
import TermsCheck from '@/components/TermsCheck';
import { TERMS_VERSION } from '@/lib/terms';
import { newKey, track } from '@/lib/pixel';

type Intent = { role?: string; next?: string; link?: boolean; provider?: string };

/**
 * Back from Google / Apple / Facebook.
 *  - Linking (from the signed-in account or the step after sign-up): back where the person was.
 *  - Signing in with an account already linked: straight in, to the system the person chose.
 *  - A customer's Google / Facebook account seen for the first time: no new account (customers sign up by
 *    phone only); the empty account is removed and they are sent to sign up by phone.
 *  - A barber's Google / Facebook account seen for the first time: ask first. «I already have an احلقلي
 *    account» removes the just-made empty account and sends them to sign in with their phone, then
 *    link — so nobody ends up with two accounts. Accounts are never merged by matching e-mails.
 */
export default function AuthCallbackPage() {
  const t = useT();
  const router = useRouter();
  const { signIn } = useSession();
  const [message, setMessage] = useState('بنتأكد من حسابك...');
  const [fresh, setFresh] = useState(false);
  const [phoneOnly, setPhoneOnly] = useState(false);
  const [busy, setBusy] = useState(false);
  const [agree, setAgree] = useState(false);
  const intent = useRef<Intent>({});
  const user = useRef<{ name: string; provider: string }>({ name: '', provider: '' });

  /** fresh = the account was just made: offer to link a phone number first (a barber must). */
  const go = async (prof: { role?: string; full_name?: string; phone?: string | null } | null, fresh = false) => {
    const i = intent.current;
    const barber = i.role === 'barber' || prof?.role === 'barber';
    const target = barber ? '/barber' : safeInternalPath(i.next) ?? '/explore';
    if (!barber) signIn({ role: 'customer', name: prof?.full_name ?? '', phone: prof?.phone ?? '' });
    if (fresh && !prof?.phone) { router.replace(`/auth/connect?as=${barber ? 'barber' : 'customer'}&next=${encodeURIComponent(target)}`); return; }
    router.replace(target);
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        // the provider said no (the person cancelled, or didn't share their e-mail with Facebook / Apple)
        const q = new URLSearchParams(window.location.search + '&' + window.location.hash.replace(/^#/, ''));
        const errorCode = q.get('error_code') || q.get('error');
        const description = q.get('error_description');
        if (errorCode || description) throw new Error(oauthFailureMessage(errorCode, description));
        const code = q.get('code');
        if (code) {
          const { error } = await sb().auth.exchangeCodeForSession(code);
          if (error) throw new Error(oauthFailureMessage(error.code, error.message));
        }
        const { data, error: userError } = await sb().auth.getUser();
        // the used code or tokens leave the address bar (Back brings the old address with its tokens here again)
        history.replaceState(history.state, '', location.pathname);
        if (userError) throw new Error(oauthFailureMessage(userError.code, userError.message));
        if (!data.user) throw new Error('ماقدرناش نكمل تسجيل الدخول. جرّب تاني.');
        try { intent.current = JSON.parse(localStorage.getItem('ehlaqly:intent') || '{}'); localStorage.removeItem('ehlaqly:intent'); } catch { /* none */ }

        // Validate account lifecycle before reporting a successful link or new signup.
        const me = await whoami();
        if (!me || me.id !== data.user.id) throw new Error('ماقدرناش نكمل تسجيل الدخول. جرّب تاني.');
        if (intent.current.link) {   // a Google / Facebook account was added to the signed-in account
          const p = intent.current.provider === 'facebook' ? 'Facebook' : intent.current.provider === 'apple' ? 'Apple' : 'Google';
          setMessage(t('اتربط {p} بحسابك.', { p }));
          router.replace(safeInternalPath(intent.current.next) ?? '/account');
          return;
        }
        if (me.is_admin) { signIn({ role: 'admin', name: 'إدارة احلقلي', phone: '' }); router.replace('/admin'); return; }
        const prof = await myProfile(true);
        if (prof) { track('Login', newKey(), { role: prof.role === 'barber' ? 'barber' : 'customer', method: 'social' }); await go(prof); return; }

        // first time we see this Google / Facebook account: ask before making a new احلقلي account
        const meta = data.user.user_metadata ?? {};
        user.current = { name: String(meta.full_name ?? meta.name ?? '').trim(), provider: String(data.user.app_metadata?.provider ?? '') };
        // New customer accounts are made with the phone number only (owner's decision, master plan C-09):
        // Google still signs in an account that already exists, and can be linked from «حسابي» after
        // signing up by phone. The empty account Google just made is removed.
        if (intent.current.role !== 'barber') {
          await discardNewSocial();
          await sb().auth.signOut({ scope: 'local' }).catch(() => null);
          if (active) { setPhoneOnly(true); setMessage(''); }
          return;
        }
        if (active) { setFresh(true); setMessage(''); }
      } catch (error) {
        if (active) setMessage((error as Error).message || t('حصلت مشكلة. جرّب تاني.'));
      }
    })();
    return () => { active = false; };
  }, [signIn, router]);   // eslint-disable-line react-hooks/exhaustive-deps

  const newAccount = async () => {
    setBusy(true);
    const name = user.current.name;
    const { error } = await sb().rpc('ensure_profile', { p_name: name.length >= 2 ? name : 'عميل جديد', p_phone: '' });
    if (error) { setBusy(false); setMessage(t('ماقدرناش نجهز حسابك. جرّب تاني.')); return; }
    await sb().rpc('accept_terms', { p_version: TERMS_VERSION });   // ticked on this screen (R9.8)
    track('CompleteRegistration', newKey(), { role: 'barber', method: 'social' });
    try { await go(await myProfile(true), true); }
    catch { setBusy(false); setMessage(t('حصلت مشكلة. جرّب تاني.')); }
  };

  const haveAccount = async () => {
    setBusy(true);
    const provider = user.current.provider === 'facebook' ? 'facebook' : 'google';
    try { await discardNewSocial(); }
    catch { setBusy(false); setMessage(t('حصلت مشكلة. جرّب تاني.')); return; }
    await sb().auth.signOut({ scope: 'local' }).catch(() => null);
    const as = intent.current.role === 'barber' ? 'barber' : 'customer';
    router.replace(`/login?mode=signin&as=${as}&link=${provider}${safeInternalPath(intent.current.next) ? `&next=${encodeURIComponent(intent.current.next!)}` : ''}`);
  };

  const label = user.current.provider === 'facebook' ? 'Facebook' : 'Google';
  return (
    <main id="main" tabIndex={-1} className="onb auth">
      <section className="onb-in grid gap-3" aria-live="polite">
        <div className="auth-top"><HomeLogo size={38} /></div>
        {phoneOnly ? (
          <div className="auth-card grid gap-3">
            <div className="text-center grid gap-1">
              <span className="who-ico sm" style={{ margin: '0 auto' }}><Icon name="phone" size={28} /></span>
              <h1 className="onb-title">{t('الحساب الجديد برقم الموبايل')}</h1>
              <p className="muted small">{t('مفيش حساب في احلقلي مربوط بـ')} {label} {t('ده. اعمل حسابك برقم موبايلك، وبعدها تقدر تربط')} {label} {t('من «حسابي».')}</p>
            </div>
            <Link href={`/login?mode=signup&as=customer&link=${user.current.provider === 'facebook' ? 'facebook' : 'google'}${safeInternalPath(intent.current.next) ? `&next=${encodeURIComponent(intent.current.next!)}` : ''}`} className="btn xl">{t('اعمل حساب برقم الموبايل')}</Link>
            <Link href="/login" className="btn ghost">{t('الرجوع لصفحة الدخول')}</Link>
          </div>
        ) : fresh ? (
          <div className="auth-card grid gap-3">
            <div className="text-center grid gap-1">
              <span className="who-ico sm" style={{ margin: '0 auto' }}><Icon name="user" size={28} /></span>
              <h1 className="onb-title">{t('أول مرة تدخل بـ')} {label}</h1>
              <p className="muted small">{t('عندك حساب في احلقلي برقم موبايل؟ ادخل بيه واربط')} {label} {t('من غير ما يتعمل حساب تاني.')}</p>
            </div>
            {message && <p className="muted small" role="alert">{t(message)}</p>}
            <button type="button" className="btn xl" disabled={busy} onClick={() => void haveAccount()}>{t('عندي حساب برقم موبايل')}</button>
            <TermsCheck id="cb-terms" checked={agree} onChange={setAgree} />
            <button type="button" className="btn ghost" disabled={busy || !agree} onClick={() => void newAccount()}>{t('لأ، اعملي حساب جديد')}</button>
          </div>
        ) : (
          <>
            <h1 className="onb-title">{t('تسجيل الدخول')}</h1>
            <p className="muted text-center">{t(message)}</p>
            <Link href="/login" className="btn ghost">{t('الرجوع لصفحة الدخول')}</Link>
          </>
        )}
      </section>
    </main>
  );
}
