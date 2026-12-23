'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { useSession } from '@/lib/session';
import { usePrefs } from '@/lib/prefs-context';
import CustomerShell from '@/components/CustomerShell';
import HomeLogo from '@/components/HomeLogo';
import Icon from '@/components/Icon';
import NotifyPrompt from '@/components/NotifyPrompt';
import { DEFAULT_PREFS, PHONE_FRAME, RADII, inPhoneFrame, notifyOn, readView, writeView, type Prefs, type Topic, type View } from '@/lib/prefs';
import { call, isAnonymous } from '@/lib/sb';
import { askConfirm } from '@/components/Dialogs';
import { HOME_OF } from '@/lib/auth';
import LinkWays from '@/components/LinkWays';
import FollowUs from '@/components/FollowUs';
import { playTone } from '@/lib/sound';

const THEMES = [
  { v: 'light', label: 'فاتح', icon: 'sun' },
  { v: 'dark', label: 'غامق', icon: 'moon' },
  { v: 'system', label: 'زي الموبايل', icon: 'phone' },
] as const;
const STYLES = [
  { v: 'current', label: 'الحالي', sw: ['#F5F1EA', '#FFFFFF', '#0B5BD3'] },
  { v: 'classic', label: 'تقليدي', sw: ['#F5F1EA', '#FFFFFF', '#0B2A5B'] },
  { v: 'simple', label: 'بسيط', sw: ['#F5F1EA', '#F5F1EA', '#0B5BD3'] },
  { v: 'pro', label: 'احترافي', sw: ['#F4F5F7', '#FFFFFF', '#1D4ED8'] },
  { v: 'glass', label: 'زجاجي', sw: ['#0B2A5B', '#0B5BD3', '#F0F5FD'] },
] as const;
const TEXTS = [
  { v: 'sm', label: 'صغير' }, { v: 'md', label: 'عادي' }, { v: 'lg', label: 'كبير' }, { v: 'xl', label: 'كبير جدًا' },
] as const;
const TONE_OPTS = [
  { v: 'bell', label: 'جرس' }, { v: 'chime', label: 'نغمة' }, { v: 'beep', label: 'تنبيه قصير' },
] as const;
const STARTS = [
  { v: 'home', label: 'الرئيسية' }, { v: 'explore', label: 'اكتشف' }, { v: 'bookings', label: 'حجوزاتي' },
] as const;
const TOPICS: { k: Topic; label: string; hint: string; who: ('customer' | 'barber' | 'admin')[] }[] = [
  { k: 'booking', label: 'تأكيد الحجز', hint: 'لما المحل يقبل حجزك أو ميعادك', who: ['customer'] },
  { k: 'move', label: 'اتحرك دلوقتي', hint: 'لما يبقى وقت تنزل من البيت', who: ['customer'] },
  { k: 'turn', label: 'دورك جه', hint: 'لما دورك ييجي ولما الحلاقة تبدأ', who: ['customer'] },
  { k: 'changes', label: 'تغييرات الحجز', hint: 'ميعاد تاني مقترح، زبون هيتأخر، أو المحل وقّف الطلبات', who: ['customer', 'barber'] },
  { k: 'reminder', label: 'تذكير الحلاقة', hint: 'لما ييجي وقت الحلاقة اللي اخترته', who: ['customer'] },
  { k: 'offers', label: 'العروض', hint: 'عروض المحلات اللي حلقت فيها', who: ['customer'] },
  { k: 'announcements', label: 'أخبار احلقلي', hint: 'الإشعارات العامة من احلقلي', who: ['customer', 'barber'] },
  { k: 'chat', label: 'الرسايل', hint: 'رسايل الشات بين الزبون والحلاق', who: ['customer', 'barber'] },
  { k: 'chat_preview', label: 'نص الرسالة في الإشعار', hint: 'لو قفلته، الإشعار يقول «رسالة جديدة» من غير ما يبين الكلام', who: ['customer', 'barber'] },
  { k: 'request', label: 'طلب حجز جديد', hint: 'كل طلب أو ميعاد جديد للمحل', who: ['barber'] },
  { k: 'payment', label: 'الدفع', hint: 'لما زبون يقول إنه دفع، والاشتراك', who: ['barber'] },
  { k: 'admin_shop', label: 'محل جديد', hint: 'محل سجّل ومستني التفعيل', who: ['admin'] },
  { k: 'admin_payment', label: 'دفعات الاشتراك', hint: 'دفعة محتاجة تأكيد', who: ['admin'] },
];

const VIEWS = [
  { v: 'desktop', label: 'كمبيوتر', icon: 'monitor' },
  { v: 'mobile', label: 'موبايل', icon: 'phone' },
] as const;

/** «طريقة العرض»: on a computer only (a wide screen, or already inside the /phone frame). */
function ViewPick() {
  const { t } = usePrefs();
  const [view, setView] = useState<View | null>(null);
  useEffect(() => { if (inPhoneFrame() || window.innerWidth >= 768) setView(inPhoneFrame() ? 'mobile' : readView()); }, []);
  if (!view) return null;
  const pick = (v: View) => {
    if (v === view) return;
    writeView(v);
    const here = window.location.pathname + window.location.search;
    if (v === 'mobile') window.location.assign(`${PHONE_FRAME}?u=${encodeURIComponent(here)}`);
    else window.top!.location.assign(here);   // out of the frame, same page
  };
  return <div className="set-row col"><b>{t('طريقة العرض')}</b>
    <div className="set-opts" role="group" aria-label={t('طريقة العرض')}>{VIEWS.map((x) => (
      <button key={x.v} type="button" className="set-opt" aria-pressed={view === x.v} onClick={() => pick(x.v)}><Icon name={x.icon} size={20} />{t(x.label)}</button>
    ))}</div>
    <span className="muted small">{t('على الكمبيوتر: شوف التطبيق بشكل الموبايل أو بالشاشة كلها.')}</span></div>;
}

/** «نوع الحساب»: a customer becomes a barber and back (set_my_account_type; a shop owner or worker stays a barber). */
function AccountType({ role }: { role: 'customer' | 'barber' }) {
  const { t } = usePrefs();
  const [anon, setAnon] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { void isAnonymous().then(setAnon).catch(() => setAnon(false)); }, []);
  if (anon !== false) return null;   // «دخول سريع» has no account to change
  const to = role === 'customer' ? 'barber' : 'customer';
  const change = async () => {
    const ok = await askConfirm(t(to === 'barber' ? 'تحوّل حسابك لحساب حلاق؟ هتقدر تسجّل محلك وتدير شغلك.' : 'تحوّل حسابك لحساب زبون؟ هتحجز عند الحلاقين بدل ما تدير محل.'),
      { title: t('غيّر نوع الحساب'), ok: t('غيّر'), cancel: t('إلغاء') });
    if (!ok) return;
    setBusy(true); setErr('');
    try { await call('set_my_account_type', { p_role: to }); window.location.assign(HOME_OF[to]); }
    catch (e) { setErr((e as Error).message); setBusy(false); }
  };
  return (
    <section id="s-account" className="grid gap-2" aria-labelledby="s-kind">
      <h2 id="s-kind" className="set-h">{t('نوع الحساب')}</h2>
      <div className="set-group">
        <div className="set-row"><div><b>{t(role === 'customer' ? 'حساب عادي (زبون)' : 'حساب حلاق')}</b>
          <span className="muted">{t(to === 'barber' ? 'عندك محل؟ حوّل حسابك لحساب حلاق.' : 'مش بتدير محل؟ حوّل حسابك لحساب زبون.')}</span></div>
          <button type="button" className="btn sm ghost" style={{ width: 'auto' }} disabled={busy} onClick={() => void change()}>
            <Icon name={to === 'barber' ? 'scissors' : 'user'} size={18} />{t(to === 'barber' ? 'خليه حساب حلاق' : 'خليه حساب زبون')}</button></div>
        {err && <p className="err-box" role="alert">{t(err)}</p>}
      </div>
    </section>
  );
}

function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className="toggle" onClick={() => onChange(!on)} />;
}

/** «الإعدادات» for everyone: look, language, notifications, map and start screen. Saved on the device and the account. */
function Settings() {
  const { me } = useSession();
  const { prefs, setPrefs, synced, t, appearanceLocked } = usePrefs();
  const role = me.loggedIn ? me.role : null;
  const topics = TOPICS.filter((x) => role === 'admin' || (role && x.who.includes(role)) || (!role && x.who.includes('customer')));
  const set = (patch: Partial<Prefs>) => setPrefs(patch);

  return (
    <div className="set-wrap">
      {me.loggedIn && (role === 'customer' || role === 'barber') && <AccountType role={role} />}

      <div className="between">
        <h1 className="title">{t('الإعدادات')}</h1>
        {synced === true && <span className="set-saved"><Icon name="check" size={16} />{t('محفوظة على حسابك')}</span>}
        {synced === null && <span className="set-saved">{t('محفوظة على الجهاز ده')}</span>}
        {synced === false && <span className="set-saved">{t('محفوظة على الجهاز بس دلوقتي')}</span>}
      </div>

      <section className="grid gap-2" aria-labelledby="s-look">
        <h2 id="s-look" className="set-h">{t('الشكل')}</h2>
        {appearanceLocked && <p className="small muted" role="status">{t('المظهر محدد من الإدارة')}</p>}
        <div className="set-group">
          <div className="set-row col"><b>{t('الوضع')}</b>
            <div className="set-opts">{THEMES.map((x) => (
              <button key={x.v} type="button" className="set-opt" disabled={appearanceLocked} aria-pressed={prefs.theme === x.v} title={appearanceLocked ? t('المظهر محدد من الإدارة') : undefined} onClick={() => set({ theme: x.v })}><Icon name={x.icon} size={20} />{t(x.label)}</button>
            ))}</div></div>
          <div className="set-row col"><b>{t('شكل الواجهة')}</b>
            <div className="set-opts look-picker" role="group" aria-label={t('شكل الواجهة')}>{STYLES.map((x) => (
              <button key={x.v} type="button" className={x.v === 'glass' ? 'set-opt glass-choice' : 'set-opt'} disabled={appearanceLocked} aria-label={x.v === 'glass' ? `${t(x.label)} Liquid Glass` : undefined} aria-pressed={prefs.style === x.v} title={appearanceLocked ? t('المظهر محدد من الإدارة') : undefined} onClick={() => set({ style: x.v })}>
                <span className="set-swatch" aria-hidden="true">{x.sw.map((c, i) => <i key={i} style={{ background: c }} />)}</span>{t(x.label)}</button>
            ))}</div></div>
          <div className="set-row col"><b>{t('حجم الخط')}</b>
            <div className="set-opts">{TEXTS.map((x) => (
              <button key={x.v} type="button" className="set-opt" aria-pressed={prefs.text === x.v} onClick={() => set({ text: x.v })}>{t(x.label)}</button>
            ))}</div></div>
          <div className="set-row"><div><b>{t('قلّل الحركة')}</b><span className="muted">{t('من غير أنيميشن ولا تأثيرات')}</span></div>
            <Toggle label={t('قلّل الحركة')} on={prefs.motion === 'reduce'} onChange={(v) => set({ motion: v ? 'reduce' : 'auto' })} /></div>
          <ViewPick />
        </div>
      </section>

      <section className="grid gap-2" aria-labelledby="s-lang">
        <h2 id="s-lang" className="set-h">{t('اللغة')}</h2>
        <div className="set-group"><div className="set-row col">
          <div className="set-opts">
            <button type="button" className="set-opt" aria-pressed={prefs.lang === 'ar'} onClick={() => set({ lang: 'ar' })} lang="ar">{t('العربية')}</button>
            <button type="button" className="set-opt" aria-pressed={prefs.lang === 'en'} onClick={() => set({ lang: 'en' })} lang="en">English</button>
          </div>
          <span className="muted small">{t('شوية صفحات لسه بالعربي بس، وبنكمّل ترجمتها.')}</span>
        </div></div>
      </section>

      <section className="grid gap-2" aria-labelledby="s-notify">
        <h2 id="s-notify" className="set-h">{t('الإشعارات')}</h2>
        {me.loggedIn && <NotifyPrompt />}
        <div className="set-group">
          {topics.map((x) => (
            <div key={x.k} className="set-row"><div><b>{t(x.label)}</b><span className="muted">{t(x.hint)}</span></div>
              <Toggle label={t(x.label)} on={notifyOn(prefs, x.k)} onChange={(v) => set({ notify: { [x.k]: v } })} /></div>
          ))}
          <div className="set-row"><div><b>{t('صوت')}</b><span className="muted">{t('صوت مع الإشعار وطلبات المحل')}</span></div>
            <Toggle label={t('صوت')} on={prefs.sound} onChange={(v) => set({ sound: v })} /></div>
          {prefs.sound && (
            <div className="set-row col"><b>{t('نوع الصوت')}</b>
              <div className="set-opts">{TONE_OPTS.map((x) => (
                <button key={x.v} type="button" className="set-opt" aria-pressed={prefs.tone === x.v} onClick={() => { set({ tone: x.v }); playTone(x.v); }}><Icon name="bell" size={18} />{t(x.label)}</button>
              ))}</div>
              <span className="muted small">{t('دوس على أي صوت تسمعه. ده صوت الطلبات والصفحة مفتوحة؛ إشعارات الموبايل بتاخد صوت الموبايل.')}</span></div>
          )}
          <div className="set-row"><div><b>{t('اهتزاز')}</b><span className="muted">{t('الموبايل يهتز مع الإشعار')}</span></div>
            <Toggle label={t('اهتزاز')} on={prefs.vibrate} onChange={(v) => set({ vibrate: v })} /></div>
        </div>
        <span className="muted small">{t('إلغاء الحجز والغياب ومشاكل الدفع بيوصلوك دايمًا، حتى لو قفلت الباقي.')}</span>
      </section>

      {role !== 'barber' && (
        <section className="grid gap-2" aria-labelledby="s-map">
          <h2 id="s-map" className="set-h">{t('الحلاقين والبداية')}</h2>
          <div className="set-group">
            <div className="set-row"><div><b>{t('مسافة البحث')}</b><span className="muted">{t('أول ما تفتح الحلاقين القريبين')}</span></div>
              <select className="input set-select" value={prefs.radius} onChange={(e) => set({ radius: Number(e.target.value) })} aria-label={t('مسافة البحث')}>
                {RADII.map((r) => <option key={r} value={r}>{t('{n} كيلو', { n: r })}</option>)}
              </select></div>
            <div className="set-row col"><b>{t('أول صفحة لما تفتح')}</b>
              <div className="set-opts">{STARTS.map((x) => (
                <button key={x.v} type="button" className="set-opt" aria-pressed={prefs.start === x.v} onClick={() => set({ start: x.v })}>{t(x.label)}</button>
              ))}</div></div>
          </div>
        </section>
      )}


      <section className="set-group">
        {me.loggedIn && role !== 'admin' && <Link href="/delete-account" className="set-row"><span className="row"><Icon name="trash" size={20} />{t('مسح الحساب')}</span><Icon name="chevron" size={18} /></Link>}
        {me.loggedIn && role === 'customer' && <Link href="/account" className="set-row"><span className="row"><Icon name="key" size={20} />{t('كلمة السر والإيميل والحسابات المربوطة')}</span><Icon name="chevron" size={18} /></Link>}
        <button type="button" className="set-row" style={{ border: 0, background: 'none', color: 'inherit', width: '100%', font: 'inherit', textAlign: 'start' }}
          onClick={() => setPrefs({ ...DEFAULT_PREFS, notify: Object.fromEntries(Object.keys(prefs.notify).map((k) => [k, true])) })}>
          <span className="row"><Icon name="edit" size={20} />{t('رجّع كل الإعدادات زي الأول')}</span></button>
      </section>
    </div>
  );
}

export default function SettingsPage() {
  const { me } = useSession();
  const router = useRouter();
  const { t } = usePrefs();
  if (!me.loggedIn || me.role === 'customer') return <CustomerShell><div className="c-pad"><Settings /></div></CustomerShell>;
  return (
    <div className="dash">
      <header className="dash-top"><div className="dash-inner dash-head">
        <HomeLogo sub={me.role === 'admin' ? t('لوحة الإدارة') : t('حساب المحل')} />
        <button className="btn sm ghost" style={{ width: 'auto' }} onClick={() => router.push(me.role ? HOME_OF[me.role] : '/')}><Icon name="arrowBack" size={18} />{t('رجوع')}</button>
      </div></header>
      <main id="main" tabIndex={-1} className="dash-inner dash-body grid gap-3" style={{ maxWidth: 640 }}>{me.role === 'admin' && <LinkWays />}<Settings />{me.role === 'admin' && <FollowUs />}</main>
    </div>
  );
}
