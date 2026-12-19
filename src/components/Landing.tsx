'use client';
import Link from 'next/link';
import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import Icon from '@/components/Icon';
import InstallApp from '@/components/InstallApp';
import HomeLogo from '@/components/HomeLogo';
import HeroBookingAnimation from '@/components/HeroBookingAnimation';
import { SupportFooterLinks } from '@/components/SupportLinks';
import { liveAreaPages, type LiveArea } from '@/lib/area-pages';
import { call } from '@/lib/sb';
import { useIosApp, useNative } from '@/lib/useNative';
import { usePrefs } from '@/lib/prefs-context';
import SignaturePlans from './landing/SignaturePlans';
import RealShops from './landing/RealShops';
import DownloadQr from './landing/DownloadQr';
import { SOCIAL, SUPPORT } from '@/lib/support';
import Image from 'next/image';
import { useReportWebVitals } from 'next/web-vitals';
import { lpClick, lpSaveSource, lpVital } from '@/lib/lp';
import './landing/signature.css';

// Native release gate: retain the existing owner-approved placeholder until distribution is verified.
const SignatureDemo = dynamic(() => import('./landing/SignatureDemo'), { ssr: false });
const APP_DOWNLOAD_READY = false;
const APP_DOWNLOAD_HREF = '/app';
type Copy = readonly [string, string];
const benefits = [
  ['clock', 'حجز سريع وسهل', 'Easy booking'],
  ['monitor', 'إدارة متكاملة للمحل', 'All-in-one shop management'],
  ['heart', 'تجربة أفضل للزبائن', 'A better customer experience'],
  ['store', 'حلول لأنواع المحلات المختلفة', 'Built for different shops'],
] as const;
const features = [
  ['calendar','إدارة الحجوزات','Booking management','تابع الطلبات والمواعيد من مكان واحد.','Manage requests and appointments in one place.'],
  ['chair','الدور والكراسي','Queue & chairs','شوف حالة كل كرسي ونظّم الدور.','See chair availability and manage the queue.'],
  ['pin','المحلات القريبة','Nearby shops','اكتشف المحلات المتاحة في منطقتك.','Discover available shops in your area.'],
  ['receipt','المبيعات والكاشير','Point of sale','سجّل المبيعات وشارك الفواتير.','Record sales and share receipts.'],
  ['wallet','الحسابات والمصروفات','Accounting & expenses','تابع الإيرادات والمصروفات.','Track income and expenses.'],
  ['store','المنتجات والمخزون','Products & inventory','راجع المنتجات والكميات المتاحة.','Keep track of products and stock.'],
  ['users','العمال والمرتبات','Team & payroll','نظّم فريقك وحساباته.','Manage your team and payroll.'],
  ['building','إدارة الفروع','Multi-branch management','تابع فروعك حسب الباقة المتاحة.','Manage locations with eligible plans.'],
  ['bell','الإشعارات والشات','Notifications & chat','تابع تحديثات الحجز والتواصل.','Keep up with booking updates and messages.'],
  ['chart','التقارير والإحصائيات','Reports & insights','راجع أرقام شغلك من التقارير المتاحة.','Review your business with available reports.'],
  ['shield','صلاحيات العاملين','Staff permissions','كل عامل يشوف الأقسام المسموح بيها.','Give staff access to permitted sections.'],
  ['clock','العمل بدون إنترنت','Offline support','العمليات المدعومة تتزامن عند رجوع الاتصال.','Supported operations sync when you reconnect.'],
] as const;
const audiences = [
  { id:'barbers', icon:'monitor', title:['للحلاقين','For barbers'], desc:['كل تفاصيل محلك في مكان واحد.','Everything your shop needs, in one place.'], items:[['نظّم الحجوزات والدور','Organize bookings and queues'],['إدارة المبيعات والحسابات','Manage sales and accounts'],['إدارة العمال والمرتبات','Manage staff and payroll'],['المنتجات والمخزون','Products and inventory']], href:'/login?as=barber', action:['سجل محلك الآن','Register your shop'] },
  { id:'customers', icon:'phone', title:['للزبائن','For customers'], desc:['احجز من مكانك وتابع حالة حجزك.','Book from anywhere and track your appointment.'], items:[['اكتشف أقرب حلاق','Discover nearby barbers'],['احجز موعدك بسهولة','Book an appointment'],['تابع دورك وإشعاراتك','Track your turn and notifications'],['قيّم تجربتك بعد الزيارة','Review your visit']], href:'/explore', action:['احجز الآن','Book now'] },
] as const;
const journeys = {
  customer: [['فتح التطبيق','Open the app'],['اختيار الحلاق','Choose a barber'],['إرسال طلب الحجز','Send a booking request'],['تأكيد الموعد','Confirm the appointment']],
  barber: [['تسجيل المحل','Register your shop'],['اختيار الباقة','Choose a plan'],['إعداد المحل والسيستم','Set up your shop'],['بدء إدارة المحل','Start managing your shop']],
} as const;
const faq = [
  [['الحجز بفلوس؟','Does booking cost money?'],['الحجز مجاني للزبائن. بتدفع للحلاق مقابل الخدمة.','Booking is free for customers. You pay the barber for the service.']],
  [['إزاي أسجل؟','How do I register?'],['ابدأ من تسجيل الدخول واختار نوع حسابك.','Start at sign in and choose your account type.']],
  [['إزاي أحجز؟','How do I book?'],['اختار المحل والوقت المتاح وابعث طلب الحجز وتابع التأكيد.','Choose a shop and available time, then send your request and track confirmation.']],
  [['إيه الباقة المناسبة؟','Which plan suits my shop?'],['راجع الباقات الفعالة وحدودها قبل الاشتراك.','Review the active plans and their limits before subscribing.']],
  [['إزاي أدفع الاشتراك؟','How do I pay for a subscription?'],['طرق الدفع المتاحة وتعليمات التحويل بتظهر في شاشة الاشتراك.','Available payment methods and transfer instructions appear in the subscription screen.']],
  [['هل السيستم بيشتغل بدون إنترنت؟','Does it work offline?'],['الوظائف المدعومة فقط بتشتغل بدون اتصال، وتتزامن لما النت يرجع.','Only supported operations work offline and sync after reconnecting.']],
  [['إزاي أتواصل مع الدعم؟','How do I contact support?'],['استخدم وسائل التواصل الرسمية الموجودة أسفل الصفحة أو المساعدة داخل حسابك.','Use the official contacts below or the help section in your account.']],
] as const;
// LP3-03: what a shop gets, each with a real demo screen (no personal data), and the real start steps
const shopWins = [
  { img: '/images/hero/barber-queue.webp', h: 421, title: ['الدور منظّم','An organized queue'], desc: ['كل زبون عارف دوره، ومفيش زحمة على الباب.','Every customer knows their turn; no crowd at the door.'] },
  { img: '/images/hero/barber-bookings.webp', h: 484, title: ['حجوزات من الأونلاين','Online bookings'], desc: ['الزباين يلاقوك ويحجزوا، وإنت توافق من الموبايل.','Customers find you and book; you accept from your phone.'] },
  { img: '/images/hero/barber-dashboard.webp', h: 463, title: ['حسابات المحل','Shop accounts'], desc: ['المبيعات والمصاريف والعمال في مكان واحد.','Sales, expenses and staff in one place.'] },
] as const;
const startSteps = [
  ['اعمل حسابك برقم موبايلك، وهيوصلك كود على واتساب.','Create your account with your mobile number; a code arrives on WhatsApp.'],
  ['اربط إيميلك (Gmail) بالحساب.','Link your email (Gmail) to the account.'],
  ['اكتب بيانات المحل وحدد مكانه على الخريطة، واختار باقتك.','Enter your shop details, pin it on the map and choose a plan.'],
] as const;
const nav = [
  ['#top','الرئيسية','Home'],['#barbers','للحلاقين','Barbers'],['#customers','للزبائن','Customers'],
  ['#services','المميزات','Features'],['#prices','الباقات والأسعار','Plans'],['#marketing','خدمات التسويق','Marketing'],['#help','الدعم والمساعدة','Help'],
] as const;

export default function Landing() {
  const { prefs, setPrefs, t } = usePrefs();
  const en = prefs.lang === 'en';
  const tr = (x: Copy) => x[en ? 1 : 0];
  const ios = useIosApp();
  const inApp = useNative();
  const web = ios === false && !inApp;
  const [menu, setMenu] = useState(false);
  const [demoOpen, setDemoOpen] = useState(false);
  const [journey, setJourney] = useState<'customer'|'barber'>('customer');
  const [areaLinks, setAreaLinks] = useState<ReturnType<typeof liveAreaPages>>([]);
  const menuRef = useRef<HTMLButtonElement>(null);
  useReportWebVitals(lpVital);
  useEffect(() => { lpSaveSource(window.location.search); }, []);
  useEffect(() => { let live = true; void call<LiveArea[]>('areas_live').then(l => { if (live) setAreaLinks(liveAreaPages(l)); }).catch(() => {}); return () => { live = false; }; }, []);
  useEffect(() => {
    if (!menu) return;
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') { setMenu(false); menuRef.current?.focus(); } };
    document.addEventListener('keydown', close);
    return () => document.removeEventListener('keydown', close);
  }, [menu]);
  const title = tr(['حلاقتك أسهل.. وشغلك أذكى.','Easier haircuts. Smarter business.']);
  const register = tr(['سجل محلك الآن','Register your shop']);
  const book = tr(['احجز حلاقتك الآن','Book your haircut']);
  return (
    <div className="lp lp2 signature" id="top" onClick={lpClick}>
      <header className="signature-header">
        <div className="signature-nav-shell">
          <HomeLogo size={34} />
          <nav id="signature-nav" aria-label={tr(['القائمة الرئيسية','Main navigation'])} className={menu ? 'signature-nav open' : 'signature-nav'}>
            {nav.filter(([href]) => web || href !== '#prices').map(([href, ar, english]) => <a key={href} href={href} onClick={() => setMenu(false)}>{en ? english : ar}</a>)}
            <Link href="/login" onClick={() => setMenu(false)}>{t('دخول')}</Link>
          </nav>
          <div className="signature-nav-actions">
            <button type="button" className="signature-control" aria-label={tr(['تغيير اللغة إلى الإنجليزية','Switch to Arabic'])} onClick={() => setPrefs({ lang: en ? 'ar' : 'en' })}>{en ? 'ع' : 'EN'}</button>
            <button type="button" className="signature-control" aria-label={tr(['تبديل الوضع الليلي والفاتح','Toggle dark and light mode'])} onClick={() => setPrefs({ theme: document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark' })}><span aria-hidden="true">{prefs.theme === 'dark' ? '☀' : '◐'}</span></button>
            <Link href="/login?as=barber" className="btn sm signature-nav-cta" data-lp="register:nav">{register}</Link>
            <button ref={menuRef} type="button" className="signature-control signature-menu" aria-label={tr(['القائمة','Menu'])} aria-controls="signature-nav" aria-expanded={menu} onClick={() => setMenu(v => !v)}><Icon name={menu ? 'x' : 'more'} size={22}/></button>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <section className="signature-hero">
          <div className="signature-wrap signature-hero-grid">
            <div className="signature-hero-copy">
              <span className="signature-eyebrow"><span className="signature-dot"/>{tr(['منصة واحدة. تجربتين.','One platform. Two experiences.'])}</span>
              <h1>{title}</h1>
              <p>{tr(['منصة واحدة بتربط الزبائن بالحلاقين، وبتسهّل الحجز وإدارة المحلات والمبيعات والحسابات.','One platform connecting customers and barbers, making booking, shop operations, sales and accounting easier.'])}</p>
              <div className="signature-actions">
                <Link href="/login?as=barber" className="btn lg" data-lp="register:hero">{register}</Link>
                <Link href="/explore" className="btn lg ghost" data-lp="book:hero">{book}</Link>
              </div>
              {/* LP3-06: customer quick search; a plain GET form, works before the page script loads */}
              <form action="/explore" method="get" role="search" className="signature-hero-search" data-lp="book:hero">
                <label htmlFor="hero-q" className="sr-only">{tr(['دوّر على حلاق','Find a barber'])}</label>
                <input id="hero-q" name="q" type="search" required maxLength={60} enterKeyHint="search" placeholder={tr(['منطقة، اسم محل، أو كود المحل','Area, shop name or shop code'])} />
                <button type="submit" className="btn"><Icon name="search" size={18}/>{tr(['دوّر','Search'])}</button>
              </form>
              {web && <details className="signature-install-more"><summary className="btn ghost"><Icon name="phone" size={18}/>{tr(['ثبّت التطبيق','Install the app'])}</summary><div className="signature-download-mini" data-lp="install:hero">
                <InstallApp hero />
                <Link href={APP_DOWNLOAD_HREF} className="btn sm" data-testid="hero-download-page"><Icon name="download" size={18}/>{tr(['خطوات التنزيل لكل جهاز','Download steps for every device'])}</Link>
                {APP_DOWNLOAD_READY ? <Link href={APP_DOWNLOAD_HREF}>{t('حمّل التطبيق')}</Link> : <span className="signature-status">{tr(['Google Play · قريبًا','Google Play · coming soon'])}</span>}
              </div></details>}
            </div>
            <div className="signature-hero-product"><HeroBookingAnimation /></div>
          </div>
        </section>
        <div className="signature-wrap signature-benefits">
          {benefits.map(([i, ar, english]) => <div key={i}><Icon name={i} size={24}/><b>{en ? english : ar}</b></div>)}
        </div>
        <section className="signature-section signature-wrap" aria-labelledby="signature-experience">
          <div className="signature-heading"><span className="signature-eyebrow">01 / EXPERIENCE</span><h2 id="signature-experience">{tr(['اختار تجربتك مع احلقلي','Choose your Ehlaqly experience'])}</h2></div>
          <div className="signature-audiences">
            {audiences.map(a => <article id={a.id} className={'signature-audience '+a.id} key={a.id}>
              <div className="signature-audience-top"><span className="signature-icon"><Icon name={a.icon} size={32}/></span><span className="signature-index">{a.id === 'barbers' ? '01' : '02'}</span></div>
              <h3>{tr(a.title)}</h3><p>{tr(a.desc)}</p>
              <ul>{a.items.map(item => <li key={item[0]}><Icon name="check" size={18}/>{tr(item)}</li>)}</ul>
              <Link href={a.href} className="btn ghost" data-lp={(a.id === 'barbers' ? 'register' : 'book') + ':audience'}>{tr(a.action)}</Link>
            </article>)}
          </div>
        </section>
        <section id="for-shops" className="signature-section signature-wrap" aria-labelledby="signature-shops">
          <div className="signature-heading"><span className="signature-eyebrow">FOR SHOPS</span><h2 id="signature-shops">{tr(['ليه احلقلي لمحلك','Why Ehlaqly for your shop'])}</h2></div>
          <div className="signature-shop-wins">
            {shopWins.map(w => <figure key={w.img}><Image src={w.img} alt="" width={640} height={w.h} sizes="(max-width: 680px) 90vw, 360px" /><figcaption><b>{tr(w.title)}</b><span>{tr(w.desc)}</span></figcaption></figure>)}
          </div>
          <div className="signature-start">
            <h3>{tr(['ابدأ في 3 دقايق','Start in 3 minutes'])}</h3>
            <ol>{startSteps.map(s => <li key={s[0]}>{tr(s)}</li>)}</ol>
            <p className="signature-small">{tr(['هتحتاج: رقم موبايل مصري عليه واتساب، وإيميل لصاحب المحل.','You need: an Egyptian mobile number with WhatsApp, and an email for the shop owner.'])}</p>
            <div className="signature-actions">
              <Link href="/login?as=barber" className="btn lg" data-lp="register:shops">{register}</Link>
              {SUPPORT.whatsapp && <a className="btn lg ghost" href={`https://wa.me/${SUPPORT.whatsapp}?text=${encodeURIComponent(tr(['أهلاً، عندي محل حلاقة وعايز أعرف أكتر عن احلقلي. (ref=landing)','Hi, I have a barber shop and want to know more about Ehlaqly. (ref=landing)']))}`} target="_blank" rel="noopener noreferrer" data-lp="support_whatsapp:shops"><Icon name="whatsapp" size={20}/>{tr(['كلّمنا على واتساب','Chat on WhatsApp'])}</a>}
            </div>
          </div>
        </section>
        <RealShops />
        <section id="services" className="signature-section signature-band">
          <div className="signature-wrap"><div className="signature-heading"><span className="signature-eyebrow">02 / FEATURES</span><h2>{tr(['كل أدوات شغلك في مكان واحد','Everything you need, in one place'])}</h2><p>{tr(['المميزات حسب الباقة والصلاحيات المتاحة لكل محل.','Features depend on the shop’s active plan and permissions.'])}</p></div>
            <div className="signature-bento">{features.map(([icon, ar, english, d, de],i) => <article key={ar} className={'signature-feature'+(i === 0 || i === 3 || i === 9 ? ' wide' : '')}><span className="signature-icon"><Icon name={icon} size={30}/></span><span className="signature-index">{String(i+1).padStart(2,'0')}</span><h3>{en ? english : ar}</h3><p>{en ? de : d}</p></article>)}</div>
          </div>
        </section>
        <section id="demo" className="signature-section signature-wrap">
          <div className="signature-heading"><span className="signature-eyebrow">PRODUCT / DEMO</span><h2>{tr(['اكتشف احلقلي من الداخل','Explore Ehlaqly from within'])}</h2><p>{tr(['شوف مكونات التطبيق الحقيقية ببيانات تجريبية معزولة. المعاينة للعرض فقط، ومفيش حجز أو بيع فعلي.','See real product components with isolated sample data. Read-only preview, no real bookings or sales.'])}</p></div>
          {demoOpen ? <SignatureDemo/> : <button type="button" className="btn lg signature-demo-launch" data-lp="demo_open:demo" onClick={()=>setDemoOpen(true)}>{tr(['ابدأ معاينة المنتج','Open product demo'])}</button>}
        </section>
        <section id="how" className="signature-section signature-wrap">
          <div className="signature-heading"><span className="signature-eyebrow">03 / HOW IT WORKS</span><h2>{tr(['خطوات بسيطة، بداية أسهل','Simple steps to get started'])}</h2></div>
          <div className="signature-switch" aria-label={tr(['اختيار الرحلة','Choose journey'])}>
            {(['customer','barber'] as const).map(k => <button key={k} type="button" aria-pressed={journey===k} onClick={() => setJourney(k)}>{k==='customer'?tr(['رحلة الزبون','Customer journey']):tr(['رحلة الحلاق','Barber journey'])}</button>)}
          </div>
          <ol className="signature-timeline">{journeys[journey].map((step,i) => <li key={step[0]}><span className="signature-step">{i+1}</span><b>{tr(step)}</b></li>)}</ol>
          <Link className="signature-text-link" href={journey==='customer'?'/explore':'/login?as=barber'} data-lp={(journey==='customer'?'book':'register')+':journey'}>{journey==='customer'?book:register}<Icon name="chevron" size={18}/></Link>
        </section>
        {web && <SignaturePlans />}
        <section id="marketing" className="signature-section signature-wrap">
          <div className="signature-marketing"><div><span className="signature-eyebrow">04 / GROWTH · MEDIA ZONE</span><h2>{tr(['كبّر شغلك مع احلقلي','Grow with Ehlaqly'])}</h2><p>{tr(['استفسر عن خدمات إدارة السوشيال ميديا والتصميم والمحتوى والمونتاج والإعلانات الممولة بالتعاون مع MEDIA ZONE.','Enquire about social media management, design, content, editing and advertising with MEDIA ZONE.'])}</p><p className="signature-small">{tr(['الخدمات عبر الاستفسار؛ التفعيل والشراء المباشر حسب الإتاحة.','Enquiries only; activation and direct purchases are subject to availability.'])}</p></div><Link href="/login?as=barber" className="btn ghost" data-lp="register:marketing">{tr(['ادخل لحساب الحلاق','Open barber account'])}</Link></div>
        </section>
        <section id="download" className="signature-section signature-wrap">
          <div className="signature-download"><div><span className="signature-eyebrow">05 / ACCESS</span><h2>{tr(['احلقلي معاك في أي مكان','Ehlaqly, wherever you are'])}</h2><p>{tr(['استخدم نسخة الويب أو ثبّت التطبيق بالطريقة المناسبة لجهازك.','Use the web app or install it using the options supported by your device.'])}</p><div className="signature-actions"><Link href="/explore" className="btn light" data-lp="book:download">{tr(['افتح تطبيق الويب','Open web app'])}</Link>{web && <Link href={APP_DOWNLOAD_HREF} className="btn light" data-lp="install:download" data-testid="landing-download-page"><Icon name="download" size={18}/>{tr(['نزّل التطبيق','Download the app'])}</Link>}</div>{web && !APP_DOWNLOAD_READY && <p className="signature-small">{tr(['نسخة Google Play: لم يتم تفعيل رابط التحميل العام بعد.','Google Play: public download link not enabled yet.'])}</p>}</div>
            <div className="signature-install" data-lp="install:download"><Icon name="monitor" size={48}/><InstallApp />{web && <DownloadQr />}</div>
          </div>
        </section>
        <section id="help" className="signature-section signature-wrap">
          <div className="signature-heading"><span className="signature-eyebrow">06 / FAQ</span><h2>{tr(['أسئلة شائعة','Frequently asked questions'])}</h2></div>
          <div className="signature-faq">{faq.filter((_,i)=>web||i!==3&&i!==4).map(([q,a])=><details key={q[0]}><summary>{tr(q)}<Icon name="plus" size={20}/></summary><p>{tr(a)}</p></details>)}</div>
        </section>
        {areaLinks.length>0 && <section className="signature-wrap signature-section"><h2 className="lp-h3">{t('حلاقين حسب المنطقة')}</h2><div className="area-links">{areaLinks.map(a=><Link key={a.slug} href={'/area/'+a.slug} className="chip">{t('حلاق في {area}',{area:t(a.name)})}</Link>)}</div></section>}
      </main>
      <footer className="signature-footer">
        <div className="signature-wrap signature-footer-grid">
          <div><HomeLogo size={32}/><p>{tr(['حجز أسهل للزبون، وإدارة أذكى للحلاق.','Easier booking for customers, smarter management for barbers.'])}</p></div>
          <div><h3>{tr(['المنتج','Product'])}</h3><Link href="/explore">{tr(['للزبائن','Customers'])}</Link><Link href="/barbers">{tr(['للحلاقين','Barbers'])}</Link><a href="#services">{tr(['المميزات','Features'])}</a>{web&&<a href="#prices">{tr(['الباقات','Plans'])}</a>}<a href="#marketing">{tr(['خدمات التسويق','Marketing'])}</a></div>
          <div><h3>{tr(['المساعدة','Help'])}</h3><a href="#help">{tr(['الأسئلة الشائعة','FAQ'])}</a><Link href="/about">{t('عن احلقلي')}</Link><Link href="/account">{tr(['أدلة الاستخدام داخل حسابي','Guides in My account'])}</Link><SupportFooterLinks/>{SOCIAL.facebook && <a href={SOCIAL.facebook} target="_blank" rel="noopener noreferrer">{tr(['فيسبوك','Facebook'])}</a>}{SOCIAL.instagram && <a href={SOCIAL.instagram} target="_blank" rel="noopener noreferrer">{tr(['إنستجرام','Instagram'])}</a>}</div>
          <div><h3>{tr(['الخصوصية والوصول','Privacy & access'])}</h3><Link href="/terms">{t('الشروط')}</Link><Link href="/privacy">{t('سياسة الخصوصية')}</Link><Link href="/delete-account">{t('مسح الحساب')}</Link><a href="#download">{tr(['خيارات التثبيت','Install options'])}</a></div>
        </div>
        <div className="signature-wrap signature-copyright">© Ehlaqly · {tr(['جميع الحقوق محفوظة','All rights reserved'])}</div>
      </footer>
    </div>
  );
}
