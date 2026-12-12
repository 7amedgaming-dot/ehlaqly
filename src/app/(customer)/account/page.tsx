'use client';
import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/lib/session';
import Icon from '@/components/Icon';
import MyLoyalty from '@/components/LoyaltyCard';
import { MyFavorites } from '@/components/Favorites';
import LinkWays from '@/components/LinkWays';
import LinkedAccounts from '@/components/LinkedAccounts';
import NotifyPrompt from '@/components/NotifyPrompt';
import FollowUs from '@/components/FollowUs';
import { ExportMyData } from '@/components/MyDevices';
import CustomerGuide from '@/components/CustomerGuide';
import { call, hasSession, myProfile, sb, sbAvailable } from '@/lib/sb';
import VerifyPhone from '@/components/VerifyPhone';
import InstallApp from '@/components/InstallApp';
import { useT } from '@/components/PrefsProvider';

type Profile = { full_name: string; phone: string | null; role: string; phone_verified?: boolean };

/**
 * «حسابي» (Ehlaqly 2.0 decision 92): «أهلاً يا (الاسم)» with an edit icon, one menu list
 * (personal data, favourite barbers, devices, notifications, language and look, help, feedback, follow us)
 * and a red sign-out at the end.
 */
export default function AccountPage() {
  const t = useT();
  const session = useSession();
  const router = useRouter();
  const [signed, setSigned] = useState<boolean | null>(null);
  const [me, setMe] = useState<Profile | null>(null);
  const [verified, setVerified] = useState<boolean | null>(null);

  useEffect(() => {
    if (!sbAvailable) { setSigned(false); return; }
    void hasSession().then(async (yes) => {
      setSigned(yes);
      if (!yes) return;
      const p = await myProfile();
      setMe(p);
      if (p) setVerified(!!p.phone_verified);
    });
  }, []);

  const signOut = async () => {
    await sb().auth.signOut().catch(() => {});
    session.signOut();
    router.push('/');
  };

  if (signed === null) return <div className="c-pad account-page"><div className="empty" aria-busy="true">{t('بنفتح...')}</div></div>;
  if (!signed) {
    return (
      <div className="c-pad account-page">
        <h1 className="title">{t('حسابي')}</h1>
        <div className="empty-ico"><Icon name="user" size={40} /><span>{t('ادخل بحسابك عشان تحجز وتتابع حجوزاتك.')}</span>
          <Link className="btn sm" href="/login?as=customer&next=/account">{t('دخول')}</Link>
          <Link className="btn sm ghost" href="/barber">{t('حساب الحلاق')}</Link>
        </div>
        <nav className="row flex-wrap small muted" aria-label={t('روابط')}>
          <Link href="/about" className="underline">{t('عن احلقلي')}</Link><span>·</span>
          <Link href="/terms" className="underline">{t('الشروط')}</Link><span>·</span><Link href="/privacy" className="underline">{t('سياسة الخصوصية')}</Link>
        </nav>
      </div>
    );
  }

  const Row = ({ icon, label }: { icon: string; label: string }) => (
    <><span className="row"><Icon name={icon} size={20} />{label}</span><Icon name="chevron" size={18} /></>
  );

  return (
    <div className="c-pad account-page">
      <h1 className="sr-only">{t('حسابي')}</h1>
      <Hello me={me} onSaved={(name) => setMe((p) => (p ? { ...p, full_name: name } : p))} />
      {verified != null && <div className="account-verification"><VerifyPhone phone={me?.phone ?? null} verified={verified} onDone={() => setVerified(true)} /></div>}

      <section className="card account-menu" aria-label={t('حسابي')}>
        <details><summary className="account-row"><Row icon="user" label={t('بياناتي الشخصية')} /></summary>
          <div className="grid gap-2 acc-panel">
            <div className="between small"><span className="muted">{t('الاسم')}</span><b>{me?.full_name || '—'}</b></div>
            <div className="between small"><span className="muted">{t('الموبايل')}</span><b className="num" dir="ltr">{me?.phone || '—'}</b></div>
            <b className="small">{t('طرق تسجيل الدخول')}</b><LinkedAccounts /><LinkWays />
            <ExportMyData />
          </div>
        </details>
        <details><summary className="account-row"><Row icon="heart" label={t('الحلاقين المفضلين')} /></summary><MyFavorites /></details>
        <details><summary className="account-row"><Row icon="star" label={t('الولاء')} /></summary><MyLoyalty /></details>
        <Link href="/account/devices" className="account-row"><Row icon="monitor" label={t('الأجهزة المسجلة')} /></Link>
        <details><summary className="account-row"><Row icon="bell" label={t('الإشعارات')} /></summary>
          <NotifyPrompt text={t('شغّل الإشعارات عشان يوصلك تأكيد الحجز وتذكير الميعاد ودورك لما يقرّب.')} /></details>
        <Link href="/settings" className="account-row"><Row icon="gear" label={t('اللغة والمظهر')} /></Link>
        <details><summary className="account-row"><Row icon="rocket" label={t('ساعدنا نطور احلقلي')} /></summary><Feedback /></details>
      </section>

      <InstallApp compact />
      <FollowUs guide={<CustomerGuide />} />

      <button type="button" className="btn danger acc-out" onClick={signOut}><Icon name="logout" size={20} />{t('تسجيل الخروج')}</button>

      <nav className="row flex-wrap small muted" aria-label={t('روابط')}>
        <Link href="/terms" className="underline">{t('الشروط')}</Link><span>·</span>
        <Link href="/privacy" className="underline">{t('سياسة الخصوصية')}</Link><span>·</span>
        <Link href="/delete-account" className="underline">{t('مسح الحساب')}</Link>
      </nav>
    </div>
  );
}

/** «أهلاً يا (الاسم)»; the pencil edits the name in place (`ensure_profile` keeps the phone as it is). */
function Hello({ me, onSaved }: { me: Profile | null; onSaved: (name: string) => void }) {
  const t = useT();
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const first = (me?.full_name || '').trim().split(/\s+/)[0] || '';
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setErr(null);
    try { await call('ensure_profile', { p_name: name.trim(), p_phone: '' }); onSaved(name.trim()); setEdit(false); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <section className="card acc-hello">
      <span className="who-ico"><Icon name="user" size={28} /></span>
      {edit ? (
        <form className="grid gap-2 acc-name-form" onSubmit={save}>
          <label className="small muted" htmlFor="acc-name">{t('اسمك')}</label>
          <input id="acc-name" className="input" value={name} maxLength={60} autoFocus onChange={(e) => setName(e.target.value)} />
          <div className="actions two">
            <button className="btn sm" disabled={busy || name.trim().length < 2}>{t('حفظ')}</button>
            <button type="button" className="btn sm ghost" onClick={() => setEdit(false)}>{t('إلغاء')}</button>
          </div>
          {err && <p className="err small" role="alert">{err}</p>}
        </form>
      ) : (
        <>
          <div className="acc-hello-text">
            <b className="acc-hi">{first ? t('أهلاً يا {v0}', { v0: first }) : t('أهلاً بيك')}</b>
            {me?.phone && <span className="muted small num" dir="ltr">{me.phone}</span>}
          </div>
          <button type="button" className="icon-btn" aria-label={t('تعديل الاسم')} onClick={() => { setName(me?.full_name ?? ''); setEdit(true); }}>
            <Icon name="edit" size={20} /></button>
        </>
      )}
    </section>
  );
}

/** «ساعدنا نطور احلقلي»: a suggestion goes to the team as a support ticket (the same inbox as help requests). */
function Feedback() {
  const t = useT();
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null);
  const key = useRef<string | null>(null);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      key.current ??= crypto.randomUUID();
      await call('support_ticket_create', { p_key: key.current, p_subject: t('اقتراح لتطوير احلقلي'), p_body: body.trim() });
      key.current = null; setBody(''); setMsg({ ok: true, t: t('شكرًا! اقتراحك وصل للفريق.') });
    } catch (x) { setMsg({ ok: false, t: (x as Error).message }); } finally { setBusy(false); }
  };
  return (
    <form className="grid gap-2 acc-panel" onSubmit={send}>
      <label className="small muted" htmlFor="acc-idea">{t('قولنا إيه اللي يخلّي احلقلي أحسن ليك.')}</label>
      <textarea id="acc-idea" className="input" rows={3} maxLength={1000} value={body} onChange={(e) => setBody(e.target.value)} />
      <button className="btn sm" disabled={busy || body.trim().length < 3}>{t('ابعت الاقتراح')}</button>
      {msg && <p className={`small ${msg.ok ? 'muted' : 'err'}`} role="status">{msg.t}</p>}
    </form>
  );
}
