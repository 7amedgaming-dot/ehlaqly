'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useSession } from '@/lib/session';
import Icon from '@/components/Icon';
import { SiteFooter } from '@/components/DocPage';
import InstallApp from '@/components/InstallApp';
import HomeLogo from '@/components/HomeLogo';
import LogoMark from '@/components/Logo';
import { liveAreaPages, type LiveArea } from '@/lib/area-pages';
import { call } from '@/lib/sb';

import { useIosApp, useNative } from '@/lib/useNative';
import { useT } from '@/components/PrefsProvider';

/** Only things the app really does today. */
const SERVICES = [
  { i: 'ticket', t: 'دورك دلوقتي', d: 'خد رقم دورك من مكانك.' },
  { i: 'calendar', t: 'ميعاد بالساعة', d: 'اختار اليوم والنص ساعة اللي تناسبك.' },
  { i: 'users', t: 'حجز لأكتر من فرد', d: 'لحد 5 أفراد، كل واحد بدوره.' },
];
const STEPS = [
  { i: 'pin', t: 'شوف مين فاضي', d: 'الكراسي الفاضية والانتظار في كل محل جنبك.' },
  { i: 'scissors', t: 'اختار واحجز', d: 'الخدمة والسعر قدامك قبل ما تحجز.' },
  { i: 'walk', t: 'انزل في معادك', d: 'هنقولك امتى تتحرك، تقعد على الكرسي على طول.' },
];
const FEATURES = [
  { i: 'cash', t: 'السعر قدامك', d: 'كل خدمة بسعرها.' },
  { i: 'star', t: 'تقييمات حقيقية', d: 'من زباين حلقوا فعلًا.' },
  { i: 'bell', t: 'إشعارات', d: 'تأكيد الحجز وتذكير الدور.' },
  { i: 'wallet', t: 'ادفع للحلاق', d: 'كاش أو فودافون كاش أو إنستاباي.' },
  { i: 'gift', t: 'بطاقة ولاء', d: '٩ زيارات والعاشرة ببلاش' },
  { i: 'shield', t: 'بياناتك محمية', d: 'رقمك للمحل اللي حجزت فيه بس.' },
];
const FOR_BARBERS = ['دور منظم وزبون بييجي في معاده.', 'فواتير وتقرير المحل ونسبة كل صنايعي.', 'بوستر QR على الباب والزباين تحجز منه.'];
const FAQ = [
  { q: 'الحجز بفلوس؟', a: 'لا، الحجز ببلاش دايمًا. بتدفع للحلاق بعد ما تخلص.' },
  { q: 'التسجيل محتاج إيه؟', a: 'اسمك ورقم موبايلك وكلمة سر، أو حساب Google.' },
  { q: 'لو اتأخرت؟', a: 'بتاخد مهلة لما دورك ييجي، وتقدر تأخّر نفسك دور من الأبليكيشن.' },
  // no price written here: prices live only in the database and show on «للحلاقين» (/barbers)
  { q: 'أنا حلاق، بكام الاشتراك؟', a: 'اشتراك شهري على حسب نوع محلك، وأول شهر تجربة ببلاش. الأسعار بالجنيه في صفحة «للحلاقين». السنة بتمن 10 شهور بس.' },
];

/**
 * PLACEHOLDER (see AGENTS.md «Placeholders»): «حمّل التطبيق» in the header shows, but does nothing
 * until this is true. Then it opens the Android download page (/app, which serves /ehlaqly.apk).
 * Switch it on only when the team says the app is ready, at the end of the current changes.
 */
export const APP_DOWNLOAD_READY = false;
const APP_DOWNLOAD_HREF = '/app';

/** Fades sections in as they scroll into view (only when JS runs and motion is allowed). */
function useReveal() {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const root = ref.current;
    if (!root || !('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches || document.documentElement.dataset.motion === 'reduce') return;
    setOn(true);
    const io = new IntersectionObserver((list) => list.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
    root.querySelectorAll('.rv').forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  return { ref, cls: on ? ' lp-anim' : '' };
}

export default function Landing() {
  const ios = useIosApp();
  const inApp = useNative();
  const t = useT();
  const { setLocation } = useSession();
  const locationAsked = useRef(false);
  const { ref, cls } = useReveal();
  // area links only where احلقلي has live shops (owner, 2026-12-09)
  const [areaLinks, setAreaLinks] = useState<ReturnType<typeof liveAreaPages>>([]);
  useEffect(() => { void call<LiveArea[]>('areas_live').then((l) => setAreaLinks(liveAreaPages(l))).catch(() => {}); }, []);

  useEffect(() => {
    if (locationAsked.current || !('geolocation' in navigator)) return;
    locationAsked.current = true;
    navigator.geolocation.getCurrentPosition(
      (p) => { setLocation(p.coords.latitude, p.coords.longitude); },
      () => { /* the guest can still browse; the nearby page offers another location button */ },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 },
    );
  }, [setLocation]);

  return (
    <div className={`lp lp2${cls}`} ref={ref}>
      <header className="lp-top">
        <div className="lp-wrap lp-top-in">
          <HomeLogo size={36} />
          <nav className="lp-nav" aria-label={t('القائمة')}>
            <a href="#services" className="lp-link">{t('الخدمات')}</a>
            <a href="#how" className="lp-link">{t('إزاي؟')}</a>
            <Link href="/barbers" className="lp-link">{t('للحلاقين')}</Link>
            {/* not inside the Android or iPhone app: they already are the app */}
            {!inApp && ios === false && (APP_DOWNLOAD_READY
              ? <Link href={APP_DOWNLOAD_HREF} className="lp-link lp-get-app" aria-label={t('حمّل التطبيق')} title={t('حمّل التطبيق')}>
                  <Icon name="download" size={20} /><span className="lp-get-app-label">{t('حمّل التطبيق')}</span></Link>
              : <span className="lp-link lp-get-app off" role="link" aria-disabled="true" aria-label={t('حمّل التطبيق (قريب)')} title={t('قريب')}>
                  <Icon name="download" size={20} /><span className="lp-get-app-label">{t('حمّل التطبيق')}</span></span>)}
            <Link href="/login" className="btn sm lp-login">{t('دخول')}</Link>
          </nav>
        </div>
      </header>

      <section className="lp-hero">
        <div className="lp-wrap lp-hero-in">
          <div className="lp-hero-text">
            <span className="lp-kicker"><Icon name="clock" size={16} />{t('من غير قعدة انتظار')}</span>
            <h1>{t('احجز دورك عند الحلاق،')}{' '}<em>{t('وانزل على معادك.')}</em></h1>
            <p>{t('شوف مين فاضي جنبك، واحجز من موبايلك. ببلاش.')}</p>
            <div className="lp-cta">
              <Link href="/explore" className="btn lg">{t('احجز دورك')}</Link>
              <Link href="/login?as=barber" className="btn lg ghost">{t('سجّل محلك')}</Link>
            </div>
            <InstallApp />
          </div>
          <div className="lp-phone" aria-hidden="true">
            <div className="lp-phone-brand"><LogoMark size={40} /><b>{t('احلقلي')}</b></div>
            <div className="lp-ticket">
              <span className="eyebrow">{t('دورك في صالون الأسطى')}</span>
              <span className="tk-num num">#67</span>
              <div className="tk-grid"><div><span>{t('قدامك')}</span><b>1</b></div><div><span>{t('فاضل')}</span><b>{t('12 د')}</b></div><div><span>{t('الكرسي')}</span><b>9:40</b></div></div>
              <div className="note busy"><Icon name="bell" size={18} /><span><b>{t('اتحرك دلوقتي.')}</b>{' '}{t('المشوار 8 دقايق.')}</span></div>
            </div>
          </div>
        </div>
      </section>

      <section className="lp-sec" id="services">
        <div className="lp-wrap">
          <h2 className="lp-h2 rv">{t('احجز بالطريقة اللي تريحك')}</h2>
          <div className="lp-cards">
            {SERVICES.map((x) => (
              <div key={x.t} className="lp-card rv"><span className="lp-ico"><Icon name={x.i} size={26} /></span><b>{t(x.t)}</b><p>{t(x.d)}</p></div>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-sec alt" id="how">
        <div className="lp-wrap">
          <h2 className="lp-h2 rv">{t('بيشتغل إزاي؟')}</h2>
          <ol className="lp-steps2">
            {STEPS.map((x, i) => (
              <li key={x.t} className="rv"><span className="lp-step-no num">{i + 1}</span><span className="lp-ico"><Icon name={x.i} size={24} /></span><b>{t(x.t)}</b><p>{t(x.d)}</p></li>
            ))}
          </ol>
        </div>
      </section>

      <section className="lp-sec">
        <div className="lp-wrap">
          <h2 className="lp-h2 rv">{t('ليه احلقلي؟')}</h2>
          <div className="lp-feats">
            {FEATURES.map((x) => (
              <div key={x.t} className="lp-feat rv"><span className="lp-ico sm"><Icon name={x.i} size={20} /></span><span><b>{t(x.t)}</b><p>{t(x.d)}</p></span></div>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-barber">
        <div className="lp-wrap lp-barber-in rv">
          <div className="grid gap-3">
            <h2 className="lp-h2" style={{ color: 'inherit', margin: 0 }}>{t('عندك محل حلاقة؟')}</h2>
            <ul>{FOR_BARBERS.map((b) => <li key={b}><Icon name="check" size={20} />{t(b)}</li>)}</ul>
          </div>
          <div className="grid gap-2">
            <Link href="/login?as=barber" className="btn lg light">{t('سجّل محلك')}</Link>
            <Link href="/barbers" className="lp-more">{t(ios === false ? 'اعرف أكتر والأسعار' : 'للحلاقين')}</Link>
          </div>
        </div>
      </section>

      <section className="lp-sec">
        <div className="lp-wrap lp-faq rv">
          <h2 className="lp-h2">{t('أسئلة سريعة')}</h2>
          {FAQ.filter((x) => ios === false || x.q !== 'أنا حلاق، بكام الاشتراك؟').map((x) => (
            <details key={x.q}>
              <summary>{t(x.q)}</summary>
              <p>{typeof x.a === 'string' ? t(x.a) : x.a}</p>
            </details>
          ))}
        </div>
      </section>

      {areaLinks.length > 0 && <section className="lp-sec slim">
        <div className="lp-wrap grid gap-3">
          <h2 className="lp-h3">{t('حلاقين حسب المنطقة')}</h2>
          <div className="area-links">{areaLinks.map((a) => <Link key={a.slug} href={`/area/${a.slug}`} className="chip">{t('حلاق في {area}', { area: t(a.name) })}</Link>)}</div>
        </div>
      </section>}

      <SiteFooter />
    </div>
  );
}
