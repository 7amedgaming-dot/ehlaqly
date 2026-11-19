'use client';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '@/lib/store';
import { setMyLocation } from '@/lib/actions';
import { shopStatus } from '@/lib/format';
import Icon from '@/components/Icon';
import { SiteFooter } from '@/components/DocPage';
import InstallApp from '@/components/InstallApp';
import HomeLogo from '@/components/HomeLogo';
import LogoMark from '@/components/Logo';
import { AREA_PAGES } from '@/lib/area-pages';

/** Only things the app really does today. */
const SERVICES = [
  { i: 'ticket', t: 'دورك دلوقتي', d: 'خد رقم دورك من مكانك.' },
  { i: 'calendar', t: 'ميعاد بالساعة', d: 'اختار اليوم والنص ساعة اللي تناسبك.' },
  { i: 'home', t: 'حلاق للبيت', d: 'الحلاقين يبعتولك أسعار وإنت تختار.' },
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
  { i: 'gift', t: 'بطاقة ولاء', d: 'في المحلات اللي مشغّلاها: العاشرة ببلاش.' },
  { i: 'shield', t: 'بياناتك محمية', d: 'عنوانك ورقمك للحلاق اللي تختاره بس.' },
];
const FOR_BARBERS = ['دور منظم وزبون بييجي في معاده.', 'فواتير وتقرير المحل ونسبة كل صنايعي.', 'بوستر QR على الباب وشاشة للدور.'];
const FAQ = [
  { q: 'الحجز بفلوس؟', a: 'لا، الحجز ببلاش دايمًا. بتدفع للحلاق بعد ما تخلص.' },
  { q: 'التسجيل محتاج إيه؟', a: 'اسمك ورقم موبايلك وكلمة سر، أو حساب Google.' },
  { q: 'لو اتأخرت؟', a: 'بتاخد مهلة لما دورك ييجي، وتقدر تأخّر نفسك دور من الأبليكيشن.' },
  { q: 'أنا حلاق، بكام الاشتراك؟', a: 'من ٥٠٠ جنيه في الشهر، وأول شهر تجربة ببلاش. السنة بتمن 10 شهور بس.' },
];

/** Fades sections in as they scroll into view (only when JS runs and motion is allowed). */
function useReveal() {
  const ref = useRef<HTMLDivElement>(null);
  const [on, setOn] = useState(false);
  useEffect(() => {
    const root = ref.current;
    if (!root || !('IntersectionObserver' in window) || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    setOn(true);
    const io = new IntersectionObserver((list) => list.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } }), { rootMargin: '0px 0px -8% 0px' });
    root.querySelectorAll('.rv').forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  return { ref, cls: on ? ' lp-anim' : '' };
}

export default function Landing() {
  const { s, now, dispatch } = useApp();
  const locationAsked = useRef(false);
  const { ref, cls } = useReveal();
  const live = s.shops.filter((x) => x.verified).map((x) => shopStatus(s, x, now));
  const freeChairs = live.reduce((a, x) => a + (x.cls === 'off' ? 0 : x.free), 0);

  useEffect(() => {
    if (locationAsked.current || !('geolocation' in navigator)) return;
    locationAsked.current = true;
    navigator.geolocation.getCurrentPosition(
      (p) => dispatch((st) => setMyLocation(st, p.coords.latitude, p.coords.longitude)),
      () => { /* the guest can still browse; the nearby page offers another location button */ },
      { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 },
    );
  }, [dispatch, s.me.location.label]);

  return (
    <div className={`lp lp2${cls}`} ref={ref}>
      <header className="lp-top">
        <div className="lp-wrap lp-top-in">
          <HomeLogo size={36} />
          <nav className="lp-nav" aria-label="القائمة">
            <a href="#services" className="lp-link hide-sm">الخدمات</a>
            <a href="#how" className="lp-link hide-sm">إزاي؟</a>
            <Link href="/barbers" className="lp-link">للحلاقين</Link>
            <Link href="/login" className="btn sm lp-login">دخول</Link>
          </nav>
        </div>
      </header>

      <section className="lp-hero">
        <div className="lp-wrap lp-hero-in">
          <div className="lp-hero-text">
            <span className="lp-kicker"><Icon name="clock" size={16} />من غير قعدة انتظار</span>
            <h1>احجز دورك عند الحلاق، <em>وانزل على معادك.</em></h1>
            <p>شوف مين فاضي جنبك، واحجز من موبايلك. ببلاش.</p>
            <div className="lp-cta">
              <Link href="/login?as=customer" className="btn lg">احجز دورك<Icon name="chevron" size={20} /></Link>
              <Link href="/explore" className="btn lg ghost">اتفرج على الحلاقين</Link>
            </div>
            <InstallApp />
            {live.length > 0 && <ul className="lp-live" aria-label="دلوقتي حواليك">
              <li><b className="num">{live.length}</b><span>محل حواليك</span></li>
              <li><b className="num">{freeChairs}</b><span>كرسي فاضي دلوقتي</span></li>
            </ul>}
          </div>
          <div className="lp-phone" aria-hidden="true">
            <div className="lp-phone-brand"><LogoMark size={40} /><b>احلقلي</b></div>
            <div className="lp-ticket">
              <span className="eyebrow">دورك في صالون الأسطى</span>
              <span className="tk-num num">#67</span>
              <div className="tk-grid"><div><span>قدامك</span><b>1</b></div><div><span>فاضل</span><b>12 د</b></div><div><span>الكرسي</span><b>9:40</b></div></div>
              <div className="note busy"><Icon name="bell" size={18} /><span><b>اتحرك دلوقتي.</b> المشوار 8 دقايق.</span></div>
            </div>
          </div>
        </div>
      </section>

      <section className="lp-sec" id="services">
        <div className="lp-wrap">
          <h2 className="lp-h2 rv">احجز بالطريقة اللي تريحك</h2>
          <div className="lp-cards">
            {SERVICES.map((x) => (
              <div key={x.t} className="lp-card rv"><span className="lp-ico"><Icon name={x.i} size={26} /></span><b>{x.t}</b><p>{x.d}</p></div>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-sec alt" id="how">
        <div className="lp-wrap">
          <h2 className="lp-h2 rv">بيشتغل إزاي؟</h2>
          <ol className="lp-steps2">
            {STEPS.map((x, i) => (
              <li key={x.t} className="rv"><span className="lp-step-no num">{i + 1}</span><span className="lp-ico"><Icon name={x.i} size={24} /></span><b>{x.t}</b><p>{x.d}</p></li>
            ))}
          </ol>
        </div>
      </section>

      <section className="lp-sec">
        <div className="lp-wrap">
          <h2 className="lp-h2 rv">ليه احلقلي؟</h2>
          <div className="lp-feats">
            {FEATURES.map((x) => (
              <div key={x.t} className="lp-feat rv"><span className="lp-ico sm"><Icon name={x.i} size={20} /></span><span><b>{x.t}</b><p>{x.d}</p></span></div>
            ))}
          </div>
        </div>
      </section>

      <section className="lp-barber">
        <div className="lp-wrap lp-barber-in rv">
          <div className="grid gap-3">
            <h2 className="lp-h2" style={{ color: 'inherit', margin: 0 }}>عندك محل حلاقة؟</h2>
            <ul>{FOR_BARBERS.map((t) => <li key={t}><Icon name="check" size={20} />{t}</li>)}</ul>
          </div>
          <div className="grid gap-2">
            <Link href="/login?as=barber" className="btn lg light">سجّل محلك</Link>
            <Link href="/barbers" className="lp-more">اعرف أكتر والأسعار</Link>
          </div>
        </div>
      </section>

      <section className="lp-sec">
        <div className="lp-wrap lp-faq rv">
          <h2 className="lp-h2">أسئلة سريعة</h2>
          {FAQ.map((x) => (
            <details key={x.q}>
              <summary>{x.q}</summary>
              <p>{x.a}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="lp-sec slim">
        <div className="lp-wrap grid gap-3">
          <h2 className="lp-h3">حلاقين حسب المنطقة</h2>
          <div className="area-links">{AREA_PAGES.map((a) => <Link key={a.slug} href={`/area/${a.slug}`} className="chip">حلاق في {a.name}</Link>)}</div>
        </div>
      </section>

      <SiteFooter />
    </div>
  );
}
