'use client';
import { FavButton } from '@/components/Favorites';
import Link from 'next/link';
import type { MouseEvent, ReactNode } from 'react';
import Icon from '@/components/Icon';
import { fmtCode, uiLocale } from '@/lib/i18n';
import { directionsUrl } from '@/lib/maps';
import { usePrefs } from '@/lib/prefs-context';
import { opensLabel } from '@/lib/shop-filters';

export type GoogleInfo = {
  address: string | null; rating: number | null; ratingCount: number; mapsUrl: string | null; openNow: boolean | null;
  photoName: string | null; photoAuthor: { name: string; uri: string | null } | null;
};
export type NearbyShop = {
  id: string; slug: string; code?: number | null; name: string; area: string; lat: number; lng: number; distanceKm: number | null; everywhere?: boolean; badge?: boolean;
  govName?: string | null; cityName?: string | null;
  placeId?: string | null; isOpen: boolean; queueLen: number; freeChairs: number; chairs: number; offer: string | null; hours: string;
  minPrice: number | null; photo: string | null; rating: number | null; ratingCount: number; google: GoogleInfo | null;
  services?: string[]; serviceNames?: string[]; featured?: boolean; featuredOrder?: number | null; opensAt?: string | null;
};

/** One shop on the customer home list. `preview`: the admin preview opens its own demo screens, nothing navigates. */
export default function ShopCard({ sh, distance, place, preview, spotlight = false }: {
  spotlight?: boolean;
  sh: NearbyShop; distance: string | null; place: string; preview?: { open: () => void; book: () => void };
}) {
  const { prefs, t } = usePrefs();
  const g = sh.google;
  const photo = g?.photoName ? `/api/places/photo?name=${encodeURIComponent(g.photoName)}` : sh.photo;
  const open = sh.isOpen;
  const opens = !open ? opensLabel(sh.opensAt, new Date(), prefs.lang === 'en' ? 'en' : 'ar') : null;
  const way = preview ? null : directionsUrl(sh.lat, sh.lng);
  const go = (href: string, run: (() => void) | undefined, className: string, label: string | undefined, children: ReactNode) => run
    ? <a href={href} className={className} aria-label={label} onClick={(e: MouseEvent) => { e.preventDefault(); run(); }}>{children}</a>
    : <Link href={href} className={className} aria-label={label}>{children}</Link>;
  const credit = g && (
    <small className="muted google-credit">
      <span className="google-mark" aria-hidden="true">G</span> {t('العنوان')}{g.photoName ? t(' والصورة') : ''} {t('من Google Maps')}
      {g.photoAuthor?.name && <> {t('· الصورة:')} {g.photoAuthor.uri ? <a href={g.photoAuthor.uri} target="_blank" rel="noreferrer">{t(g.photoAuthor.name)}</a> : g.photoAuthor.name}</>}
    </small>
  );
  if (prefs.style === 'glass') {
    const area = g?.address || sh.area || place || t('العنوان على الخريطة');
    const availability = !open ? [t('مقفول دلوقتي'), opens].filter(Boolean).join(' · ')
      : sh.freeChairs > 0 ? t('{freeChairs} كرسي فاضي', { freeChairs: sh.freeChairs })
      : sh.queueLen > 0 ? t('{queueLen} في الدور', { queueLen: sh.queueLen }) : t('مفتوح دلوقتي');
    const address = <><Icon name="pin" size={15} /><span>{area}{spotlight && distance ? ' · ' + distance : ''}</span></>;
    return (
      <article className={`shop-card lg-shop${spotlight ? ' hero-card near' : ''}${sh.featured ? ' featured' : ''}`}>
        <div className="lg-photo" aria-hidden="true">
          {/* branded stand-in, covered by the photo when there is one (or shown again if it fails to load) */}
          <span className="lg-ph"><Icon name="store" size={spotlight ? 40 : 30} /><b>{Array.from(sh.name.trim())[0] ?? ''}</b></span>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {photo && <img src={photo} alt="" loading={spotlight ? 'eager' : 'lazy'} onError={e => { e.currentTarget.hidden = true; }} />}
        </div>
        <div className="lg-tools">
          {spotlight ? <span className="lg-tag">{open ? t('أقرب حلاق مفتوح') : t('أقرب حلاق ليك')}</span>
            : sh.rating != null ? <span className="lg-tag"><Icon name="star" size={17} />{sh.rating.toFixed(1)}
              <span className="sr-only"> ({sh.ratingCount.toLocaleString(uiLocale())} {t('تقييم')})</span></span>
            : <span className="lg-tag">{t('لسه مفيش تقييمات')}</span>}
          {!preview && <FavButton shopId={sh.id} label={false} />}
        </div>
        <div className="lg-info">
          <div className="lg-title">
            {go(`/s/${sh.slug}`, preview?.open, 'lg-details', t('تفاصيل {name}', { name: sh.name }), <b>{t(sh.name)}</b>)}
            {!spotlight && distance && <span className="lg-distance">{distance}</span>}
          </div>
          <div className="lg-location">
            {way ? <a href={way} target="_blank" rel="noreferrer" title={t('الاتجاهات')}>{address}<span className="sr-only">{t('الاتجاهات')}</span></a> : <span>{address}</span>}
            <span className={open ? 'lg-open' : ''}><Icon name="clock" size={15} />{availability}</span>
          </div>
          {(sh.badge || sh.featured || sh.code != null || sh.offer) && <div className="lg-extra">
            {sh.badge && <span className="badge-ok" title={t('فريق احلقلي اتأكد من المحل')}><Icon name="shield" size={14} />{t('موثّق')}</span>}
            {sh.featured && <span className="featured-mark"><Icon name="star" size={13} />{t('مميّز من احلقلي')}</span>}
            {sh.code != null && <span>{t('كود المحل {code}', { code: fmtCode(sh.code) })}</span>}
            {sh.offer && <span className="offer"><Icon name="gift" size={15} />{sh.offer}</span>}
          </div>}
        </div>
        <div className="lg-book">
          <b>{sh.minPrice != null ? <>{t('من')} {sh.minPrice.toLocaleString(uiLocale())} {t('جنيه')}</> : t('السعر حسب الخدمة')}</b>
          {go(`/s/${sh.slug}#book`, preview?.book, 'btn lg-cta', undefined, <><Icon name="ticket" size={20} />{open ? t('احجز دورك') : t('احجز ميعاد')}</>)}
        </div>
        {credit}
      </article>
    );
  }
  return (
    <article className={`shop-card${sh.featured ? ' featured' : ''}`}>
      {go(`/s/${sh.slug}`, preview?.open, 'shop-card-link', t('تفاصيل {name}', { name: sh.name }), <>
      <div className="shop-card-top">
        <span className={`shop-thumb${photo ? '' : ' empty'}`} aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {photo ? <img src={photo} alt="" loading="lazy" /> : <Icon name="store" size={24} />}
        </span>
        <span className="shop-card-main">
          <b className="shop-card-name">{t(sh.name)}{sh.badge && <span className="badge-ok" title={t('فريق احلقلي اتأكد من المحل')}><Icon name="shield" size={14} />{t('موثّق')}</span>}</b>
          {sh.featured && <span className="featured-mark"><Icon name="star" size={13} />{t('مميّز من احلقلي')}</span>}
          <span className="market-meta">
            {sh.rating != null
              ? <><b><Icon name="star" size={14} className="star" />{sh.rating.toFixed(1)}</b><span>({sh.ratingCount.toLocaleString(uiLocale())} {t('تقييم')})</span></>
              : <span>{t('لسه مفيش تقييمات')}</span>}
          </span>
          <span className={`status ${open ? 'ok' : 'off'}`}><i aria-hidden="true" />{open ? t('مفتوح دلوقتي') : t('مقفول دلوقتي')}{opens ? ` · ${opens}` : ''}</span>
        </span>
      </div>
      <div className="shop-card-facts">
        <span><Icon name="pin" size={16} />{[g?.address || sh.area || place || t('العنوان على الخريطة'), distance].filter(Boolean).join(' · ')}</span>
        {sh.isOpen && <span><Icon name="chair" size={16} />{sh.freeChairs ? t('{freeChairs} كرسي فاضي', { freeChairs: sh.freeChairs }) : t('{queueLen} في الدور', { queueLen: sh.queueLen })}</span>}
        {sh.minPrice != null && <span><Icon name="cash" size={16} />{t('من')} {sh.minPrice.toLocaleString(uiLocale())} {t('جنيه')}</span>}
        {sh.code != null && <span className="muted">{t('كود المحل {code}', { code: fmtCode(sh.code) })}</span>}
      </div>
      {sh.offer && <span className="offer"><Icon name="gift" size={15} />{sh.offer}</span>}
      </>)}
      <div className="shop-card-actions book-row">
        {go(`/s/${sh.slug}#book`, preview?.book, 'btn', undefined, <><Icon name="ticket" size={18} />{sh.isOpen ? t('احجز دورك') : t('احجز ميعاد')}</>)}
        {way && <a href={way} target="_blank" rel="noreferrer" className="btn ghost icon-only" aria-label={t('الاتجاهات')}><Icon name="pin" size={18} /></a>}
      </div>
      {credit}
    </article>
  );
}
