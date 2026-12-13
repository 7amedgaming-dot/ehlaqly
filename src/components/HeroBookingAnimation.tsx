'use client';

import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import LogoMark from '@/components/Logo';
import { useT } from '@/lib/prefs-context';

const PHONE_FRAMES = [
  { at: 2100, stage: 'launch' },
  { at: 4050, stage: 'home' },
  { at: 4800, stage: 'shops' },
  { at: 5400, stage: 'shop' },
  { at: 6000, stage: 'time' },
  { at: 6750, stage: 'sent' },
  { at: 11700, stage: 'confirmed' },
] as const;

type PhoneStage = 'none' | typeof PHONE_FRAMES[number]['stage'];

type ConnectionNavigator = Navigator & {
  connection?: { saveData?: boolean };
  deviceMemory?: number;
};

/**
 * A CSS-only, illustrative booking journey built from the app's existing
 * visual language. It uses the original Ehlaqly mark and does not claim to
 * show live shop or customer data.
 */
export default function HeroBookingAnimation() {
  const root = useRef<HTMLDivElement>(null);
  const [playing, setPlaying] = useState(false);
  const [staticMode, setStaticMode] = useState(false);
  const [phoneStage, setPhoneStage] = useState<PhoneStage>('none');
  const t = useT();

  useEffect(() => {
    const node = root.current;
    if (!node) return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      || document.documentElement.dataset.motion === 'reduce';
    const connection = (navigator as ConnectionNavigator).connection;
    const lowPower = connection?.saveData === true
      || ((navigator as ConnectionNavigator).deviceMemory ?? 8) <= 4
      || navigator.hardwareConcurrency <= 4;

    if (reduceMotion || lowPower || !('IntersectionObserver' in window)) {
      setStaticMode(true);
      return;
    }

    let isIntersecting = false;
    const observer = new IntersectionObserver(([entry]) => {
      isIntersecting = entry.isIntersecting;
      setPlaying(isIntersecting && document.visibilityState === 'visible');
    }, { rootMargin: '80px 0px', threshold: 0.08 });
    observer.observe(node);

    const onVisibility = () => {
      setPlaying(isIntersecting && document.visibilityState === 'visible');
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      observer.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    if (staticMode) {
      setPhoneStage('confirmed');
      return;
    }
    if (!playing) {
      setPhoneStage('none');
      return;
    }

    let timers: number[] = [];
    const startCycle = () => {
      setPhoneStage('none');
      timers = PHONE_FRAMES.map(({ at, stage }) => window.setTimeout(() => setPhoneStage(stage), at));
      timers.push(window.setTimeout(startCycle, 15_000));
    };
    startCycle();

    return () => timers.forEach(window.clearTimeout);
  }, [playing, staticMode]);

  return (
    <section
      ref={root}
      className={`eh-hero-scene${playing ? ' is-playing' : ''}${staticMode ? ' is-static' : ''}`}
      aria-label={t('رحلة حجز توضيحية بين العميل والحلاق')}
      data-testid="hero-booking-animation"
      data-motion={staticMode ? 'static' : playing ? 'playing' : 'paused'}
      data-phone-stage={phoneStage}
      dir="rtl"
    >
      <div className="eh-scene-orbit" aria-hidden="true" />
      <span className="eh-demo-label">{t('معاينة توضيحية')}</span>

      <div className="eh-devices" aria-hidden="true">
        <div className="eh-laptop" aria-label={t('واجهة توضيحية لنظام الحلاق')}>
          <div className="eh-laptop-lid">
            <div className="eh-laptop-camera" />
            <div className="eh-laptop-screen">
              <div className="eh-desk-topbar">
                <LogoMark size={20} />
                <b>{t('إحلقلي')}</b>
                <span>{t('نظام المحل')}</span>
              </div>
              <div className="eh-desk-layout">
                <aside className="eh-desk-rail" aria-hidden="true">
                  <i className="active" /><i /><i /><i />
                </aside>
                <div className="eh-desk-content">
                  <div className="eh-desk-heading">
                    <span>{t('أهلاً يا أحمد')}</span>
                    <b>{t('طلبات الحجز')}</b>
                  </div>
                  <div className="eh-desk-summary">
                    <span><small>{t('طلبات النهارده')}</small><b>08</b></span>
                    <span><small>{t('مؤكد')}</small><b>06</b></span>
                    <span><small>{t('في الانتظار')}</small><b>02</b></span>
                  </div>
                  <div className="eh-booking-card eh-booking-pending">
                    <span className="eh-card-kicker">{t('حجز جديد')} <i>{t('جديد')}</i></span>
                    <b>{t('محمد حامد')}</b>
                    <span>{t('قص شعر')} <em>·</em> {t('اليوم، ٦:٣٠ م')}</span>
                    <button type="button" tabIndex={-1} className="eh-accept">{t('قبول الحجز')}</button>
                  </div>
                  <div className="eh-booking-card eh-booking-accepted">
                    <span className="eh-card-kicker">{t('تأكيد الحجز')} <i>✓</i></span>
                    <b>{t('محمد حامد')}</b>
                    <span>{t('قص شعر')} <em>·</em> {t('اليوم، ٦:٣٠ م')}</span>
                    <span className="eh-confirmed-status">{t('تم قبول الحجز بنجاح')}</span>
                  </div>
                </div>
              </div>
              <div className="eh-new-booking-toast">
                <span className="eh-toast-mark"><LogoMark size={20} /></span>
                <span><b>{t('حجز جديد!')} 💈</b><small>{t('محمد حجز قص شعر · ٦:٣٠ م')}</small></span>
                <i />
              </div>
              <span className="eh-cursor" aria-hidden="true">↖</span>
            </div>
          </div>
          <div className="eh-laptop-base" aria-hidden="true"><i /></div>
          <div className="eh-laptop-shadow" aria-hidden="true" />
        </div>

        <div className="eh-phone-wrap" aria-label={t('واجهة توضيحية لتطبيق العميل')}>
          <div className="eh-phone-rotator">
            <div className="eh-phone-face eh-phone-back" aria-hidden="true">
              <span className="eh-camera-bump"><i /><i /><i /></span>
              <LogoMark size={32} />
              <span className="eh-phone-wordmark">{t('إحلقلي')}</span>
            </div>
            <div className="eh-phone-face eh-phone-front">
              <div className="eh-phone-screen">
                <span className="eh-phone-island" />
                <div className="eh-mobile-status"><span>9:41</span><span>●●● ▰</span></div>
                <div className="eh-mobile-head">
                  <LogoMark size={23} />
                  <b>{t('إحلقلي')}</b>
                  <span>{t('القاهرة، مصر')}</span>
                </div>
                <div className={`eh-phone-stage eh-phone-launch${phoneStage === 'launch' ? ' is-active' : ''}`}>
                  <LogoMark size={56} />
                  <b>{t('احجز حلاقتك بسهولة')}</b>
                  <small>{t('محلات قريبة منك')}</small>
                </div>
                <div className={`eh-phone-stage eh-phone-home${phoneStage === 'home' ? ' is-active' : ''}`}>
                  <small>{t('أهلاً بيك 👋')}</small>
                  <b>{t('هتحلق فين النهارده؟')}</b>
                  <span className="eh-search-pill">⌕　{t('دور على محل قريب منك')}</span>
                  <span className="eh-nearby-label">{t('قريب منك')}</span>
                  <span className="eh-shop-mini"><i>{t('ح')}</i><b>{t('صالون الأسطى')}<small>{t('★ ٤٫٨ · ١٫٢ كم')}</small></b><em>{t('متاح')}</em></span>
                </div>
                <div className={`eh-phone-stage eh-phone-shops${phoneStage === 'shops' ? ' is-active' : ''}`}>
                  <small>{t('محلات قريبة منك')}</small>
                  <b>{t('اختار المحل المناسب')}</b>
                  <span className="eh-map-mini"><i /><i /><i /><b>✂</b></span>
                  <span className="eh-shop-mini"><i>{t('ح')}</i><b>{t('صالون الأسطى')}<small>{t('★ ٤٫٨ · ١٫٢ كم')}</small></b><em>{t('مفتوح')}</em></span>
                  <span className="eh-shop-mini"><i>{t('م')}</i><b>{t('حلاقة مودرن')}<small>{t('★ ٤٫٦ · ٢ كم')}</small></b><em>{t('متاح')}</em></span>
                </div>
                <div className={`eh-phone-stage eh-phone-shop${phoneStage === 'shop' ? ' is-active' : ''}`}>
                  <span className="eh-shop-cover"><i>✂</i></span>
                  <small>{t('صالون الأسطى')}</small>
                  <b>{t('اختار الخدمة')}</b>
                  <span className="eh-service-row"><span>{t('قص شعر')}</span><b>{t('السعر ظاهر قبل الحجز')}</b></span>
                  <span className="eh-service-row"><span>{t('قص شعر ودقن')}</span><b>{t('السعر ظاهر قبل الحجز')}</b></span>
                  <span className="eh-mini-button">{t('اختار ميعاد')}</span>
                </div>
                <div className={`eh-phone-stage eh-phone-time${phoneStage === 'time' ? ' is-active' : ''}`}>
                  <small>{t('صالون الأسطى')}</small>
                  <b>{t('اختار اليوم والميعاد')}</b>
                  <span className="eh-day-row"><i>{t('السبت')}</i><i>{t('الأحد')}</i><i className="picked">{t('الإثنين')}</i></span>
                  <span className="eh-time-row"><i>{t('٥:٣٠')}</i><i className="picked">{t('٦:٣٠')}</i><i>{t('٧:٠٠')}</i></span>
                  <span className="eh-mini-button">{t('إرسال طلب الحجز')}</span>
                </div>
                <div className={`eh-phone-stage eh-phone-sent${phoneStage === 'sent' ? ' is-active' : ''}`}>
                  <span className="eh-state-icon">✓</span>
                  <b>{t('تم إرسال طلب الحجز بنجاح')}</b>
                  <small>{t('هنبعتلك تأكيد أول ما المحل يرد')}</small>
                  <span className="eh-booking-summary"><b>{t('صالون الأسطى')}</b><small>{t('الإثنين · ٦:٣٠ م')}</small></span>
                </div>
                <div className={`eh-phone-stage eh-phone-confirmed${phoneStage === 'confirmed' ? ' is-active' : ''}`}>
                  <span className="eh-state-icon">✓</span>
                  <b>{t('تم تأكيد حجزك بنجاح 💙')}</b>
                  <small>{t('ميعادك بقى مؤكد')}</small>
                  <span className="eh-booking-summary"><b>{t('صالون الأسطى')}</b><small>{t('الإثنين · ٦:٣٠ م')}</small></span>
                </div>
                <div className="eh-mobile-nav" aria-hidden="true"><i>⌂</i><i>▤</i><i>☺</i></div>
              </div>
            </div>
          </div>
          <span className="eh-phone-shadow" aria-hidden="true" />
        </div>
      </div>

      <div className="eh-transfer-line" aria-hidden="true"><i /></div>
      <div className="eh-scene-end">
        <span className="eh-end-logo"><LogoMark size={28} /></span>
        <span className="eh-end-copy"><b>{t('إحلقلي')}</b><small>{t('حجز أسهل للزبون، وإدارة أذكى للحلاق.')}</small></span>
        <Link href="/explore" className="eh-end-cta">{t('ابدأ تجربتك الآن')} <span aria-hidden="true">←</span></Link>
      </div>
      <div className="eh-loop-wash" aria-hidden="true" />
    </section>
  );
}
