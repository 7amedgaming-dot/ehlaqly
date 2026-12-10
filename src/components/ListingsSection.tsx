'use client';
import { useT } from '@/components/PrefsProvider';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { type Listing, listingsAvailable, nearbyListings, sendListingRequest, waNumber } from '@/lib/listings';
import { PHONE_RE, fmtDist, onlyDigits } from '@/lib/format';
import Icon from '@/components/Icon';
import { directionsUrl } from '@/lib/maps';

const PAGE = 6;
const mapsUrl = (l: Listing) => directionsUrl(l.lat, l.lng) ?? '#';

/**
 * Barber shops near the customer that are not on احلقلي yet (OpenStreetMap, ODbL): real map data only, no booking
 * button, no queue or wait time (we don't know it), and «ده محلك؟ سجله على احلقلي». Same radius as the shop search.
 */
export default function ListingsSection({ lat, lng, radius = 5, approx = false, first }: { lat: number; lng: number; radius?: number; approx?: boolean; first?: boolean }) {
  const t = useT();
  const [items, setItems] = useState<Listing[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [claim, setClaim] = useState<Listing | null>(null);

  useEffect(() => {
    if (!listingsAvailable) return;
    let alive = true;
    setItems(null); setFailed(false); setShown(PAGE);
    nearbyListings(lat, lng, radius)
      .then((r) => { if (alive) setItems(r); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [lat, lng, radius]);

  if (!listingsAvailable || failed) return null;
  if (items && !items.length) {
    return first ? (
      <div className="empty">
        {t('مفيش حلاقين قريبين منك على الخريطة لسه.')}
        <Link className="btn sm" href="/barbers">{t('عندك محل؟ سجّله')}</Link>
      </div>
    ) : null;
  }

  return (
    <section className="grid gap-2.5" aria-labelledby="listings-title">
      <div>
        <h2 id="listings-title" className="h3">{first ? t('حلاقين حواليك') : t('حلاقين تانيين حواليك')}</h2>
        <span className="muted small">{t('محلات من الخريطة. التواصل متاح لو المحل ضايف رقم.')}</span>
      </div>
      {!items && <div className="empty">{t('بنجيب الحلاقين القريبين...')}</div>}
      {items && <div className="shop-cards nearby-cards">{items.slice(0, shown).map((l) => (
        <article key={l.id} id={`listing-${l.id}`} className="shop-card listing-card">
          <div className="shop-card-top">
            <span className="shop-thumb empty listing-thumb" aria-hidden="true"><Icon name="scissors" size={28} /></span>
            <span className="shop-card-main">
              <b className="shop-card-name">{t(l.name)}</b>
              <span className="pill off" style={{ justifySelf: 'start' }}>{l.phone ? t('تواصل بالتليفون') : l.whatsapp ? t('تواصل بواتساب') : t('المكان على الخريطة')}</span>
            </span>
          </div>
          <div className="shop-card-facts">
            <span><Icon name="pin" size={16} />{l.address ? `${l.address} · ` : ''}{approx ? t('حوالي') + ' ' : ''}{fmtDist(l.distance_km)}</span>
            {l.hours && <span><Icon name="clock" size={16} /><bdi dir="ltr">{l.hours}</bdi></span>}
          </div>
          <div className="listing-actions">
            {l.phone && <a href={`tel:${l.phone}`} className="btn"><Icon name="phone" size={18} />{t('اتصل بالمحل')}</a>}
            {l.whatsapp && <a href={`https://wa.me/${waNumber(l.whatsapp)}`} target="_blank" rel="noreferrer" className={`btn${l.phone ? ' ghost' : ''}`}>{t('واتساب')}</a>}
            <a href={mapsUrl(l)} target="_blank" rel="noreferrer" className={`btn${l.phone || l.whatsapp ? ' ghost' : ''}`}><Icon name="map" size={18} />{t('الاتجاهات')}</a>
          </div>
          <button className="listing-claim" onClick={() => setClaim(l)}>{t('ده محلك؟ سجله على احلقلي')}</button>
        </article>
      ))}</div>}
      {items && shown < items.length && <button className="btn ghost" onClick={() => setShown((n) => n + PAGE)}>{t('وريني حلاقين أكتر')}</button>}
      <p className="muted small text-center">{t('بيانات المحلات دي من خريطة OpenStreetMap (© OpenStreetMap contributors).')}</p>
      {claim && <ClaimDialog listing={claim} onClose={() => setClaim(null)} />}
    </section>
  );
}

function ClaimDialog({ listing, onClose }: { listing: Listing; onClose: () => void }) {
  const t = useT();
  const [kind, setKind] = useState<'claim' | 'remove'>('claim');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setErr(t('اكتب اسمك.'));
    if (!PHONE_RE.test(phone)) return setErr(t('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.'));
    setBusy(true); setErr(null);
    try { await sendListingRequest(listing.id, kind, name, phone); setSent(true); }
    catch (e2) { setErr((e2 as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <div className="sheet-back" role="dialog" aria-modal="true" aria-label={t('ده محلك؟ {name}', { name: listing.name })} onClick={onClose}>
      <form className="sheet" onClick={(e) => e.stopPropagation()} onSubmit={submit} noValidate>
        <div className="between"><h2 className="h3">{t(listing.name)}</h2><button type="button" className="btn sm ghost" onClick={onClose} aria-label={t('اقفل')}><Icon name="x" size={18} /></button></div>
        {sent ? (
          <>
            <p className="note ok"><span>{t('وصلنا طلبك. فريق احلقلي هيكلمك على')} <b dir="ltr" className="num">{phone}</b> {t('يتأكد إنك صاحب المحل.')}</span></p>
            {kind === 'claim' && <Link href="/login?as=barber&mode=signup" className="btn">{t('سجّل محلك دلوقتي')}</Link>}
            <button type="button" className="btn ghost" onClick={onClose}>{t('تمام')}</button>
          </>
        ) : (
          <>
            <div className="chips">
              <button type="button" className={`chip big${kind === 'claim' ? ' on' : ''}`} onClick={() => setKind('claim')}>{t('ده محلي، عايز أديره على احلقلي')}</button>
              <button type="button" className={`chip big${kind === 'remove' ? ' on' : ''}`} onClick={() => setKind('remove')}>{t('شيلوا محلي من القائمة')}</button>
            </div>
            <div className="field"><label htmlFor="cl-name">{t('اسمك')}</label><input id="cl-name" className="input big" value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="field"><label htmlFor="cl-phone">{t('رقم موبايلك')}</label><input id="cl-phone" className="input big num" dir="ltr" inputMode="numeric" placeholder="01xxxxxxxxx" value={phone} onChange={(e) => setPhone(onlyDigits(e.target.value, 11))} /></div>
            {err && <p className="err" role="alert">{err}</p>}
            <button className="btn lg" type="submit" disabled={busy}>{busy ? t('بنبعت...') : t('ابعت الطلب')}</button>
            <span className="muted small">{t('هنكلمك نتأكد إنك صاحب المحل قبل أي تغيير.')}</span>
          </>
        )}
      </form>
    </div>
  );
}
