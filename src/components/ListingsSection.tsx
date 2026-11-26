'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { type Listing, listingsAvailable, nearbyListings, sendListingRequest, waNumber } from '@/lib/listings';
import { fmtDist, PHONE_RE, onlyDigits } from '@/lib/format';
import Icon from '@/components/Icon';

const PAGE = 6;
const mapsUrl = (l: Listing) => `https://www.google.com/maps/dir/?api=1&destination=${l.lat},${l.lng}`;

/**
 * Barber shops near the customer that are not on احلقلي yet: book by phone or WhatsApp.
 * No queue or wait time is shown for them, because we don't know it.
 */
export default function ListingsSection({ lat, lng, first }: { lat: number; lng: number; first?: boolean }) {
  const [items, setItems] = useState<Listing[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [claim, setClaim] = useState<Listing | null>(null);

  useEffect(() => {
    if (!listingsAvailable) return;
    let alive = true;
    setItems(null); setFailed(false); setShown(PAGE);
    nearbyListings(lat, lng, 15)
      .then((r) => { if (alive) setItems(r); })
      .catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [lat, lng]);

  if (!listingsAvailable || failed) return null;
  if (items && !items.length) {
    return first ? (
      <div className="empty">
        مفيش حلاقين قريبين منك على الخريطة لسه.
        <Link className="btn sm" href="/barbers">عندك محل؟ سجّله</Link>
      </div>
    ) : null;
  }

  return (
    <section className="grid gap-2.5" aria-labelledby="listings-title">
      <div>
        <h2 id="listings-title" className="h3">{first ? 'حلاقين حواليك' : 'حلاقين تانيين حواليك'}</h2>
        <span className="muted small">لسه مش على احلقلي. الحجز معاهم بالتليفون.</span>
      </div>
      {!items && <div className="empty">بنجيب الحلاقين القريبين...</div>}
      {items?.slice(0, shown).map((l) => (
        <article key={l.id} className="shop-card listing-card">
          <div className="shop-card-top">
            <span className="shop-thumb empty listing-thumb" aria-hidden="true"><Icon name="scissors" size={28} /></span>
            <span className="shop-card-main">
              <b className="shop-card-name">{l.name}</b>
              <span className="pill off" style={{ justifySelf: 'start' }}>الحجز بالتليفون</span>
            </span>
          </div>
          <div className="shop-card-facts">
            <span><Icon name="pin" size={16} />{l.address ? `${l.address} · ` : ''}{fmtDist(l.distance_km)}</span>
            {l.hours && <span><Icon name="clock" size={16} /><bdi dir="ltr">{l.hours}</bdi></span>}
            {!l.phone && <span className="muted"><Icon name="phone" size={16} />مفيش رقم متسجل للمحل ده</span>}
          </div>
          <div className="shop-card-actions">
            {l.phone
              ? <a href={`tel:${l.phone}`} className="btn"><Icon name="phone" size={18} />اتصل</a>
              : <a href={mapsUrl(l)} target="_blank" rel="noreferrer" className="btn"><Icon name="map" size={18} />روح على الخريطة</a>}
            {l.whatsapp
              ? <a href={`https://wa.me/${waNumber(l.whatsapp)}`} target="_blank" rel="noreferrer" className="btn ghost">واتساب</a>
              : <span />}
            <a href={mapsUrl(l)} target="_blank" rel="noreferrer" className="btn ghost icon-only" aria-label={`مكان ${l.name} على الخريطة`}><Icon name="map" size={20} /></a>
          </div>
          <button className="listing-claim" onClick={() => setClaim(l)}>ده محلك؟ سجّله على احلقلي أو اطلب نشيله</button>
        </article>
      ))}
      {items && shown < items.length && <button className="btn ghost" onClick={() => setShown((n) => n + PAGE)}>وريني حلاقين أكتر</button>}
      <p className="muted small text-center">بيانات المحلات دي من خريطة OpenStreetMap (© OpenStreetMap contributors).</p>
      {claim && <ClaimDialog listing={claim} onClose={() => setClaim(null)} />}
    </section>
  );
}

function ClaimDialog({ listing, onClose }: { listing: Listing; onClose: () => void }) {
  const [kind, setKind] = useState<'claim' | 'remove'>('claim');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (name.trim().length < 2) return setErr('اكتب اسمك.');
    if (!PHONE_RE.test(phone)) return setErr('رقم الموبايل لازم يكون 11 رقم ويبدأ بـ 010 أو 011 أو 012 أو 015.');
    setBusy(true); setErr(null);
    try { await sendListingRequest(listing.id, kind, name, phone); setSent(true); }
    catch (e2) { setErr((e2 as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <div className="sheet-back" role="dialog" aria-modal="true" aria-label={`ده محلك؟ ${listing.name}`} onClick={onClose}>
      <form className="sheet" onClick={(e) => e.stopPropagation()} onSubmit={submit} noValidate>
        <div className="between"><h2 className="h3">{listing.name}</h2><button type="button" className="btn sm ghost" onClick={onClose} aria-label="اقفل"><Icon name="x" size={18} /></button></div>
        {sent ? (
          <>
            <p className="note ok"><span>وصلنا طلبك. فريق احلقلي هيكلمك على <b dir="ltr" className="num">{phone}</b> يتأكد إنك صاحب المحل.</span></p>
            {kind === 'claim' && <Link href="/login?as=barber&mode=signup" className="btn">سجّل محلك دلوقتي</Link>}
            <button type="button" className="btn ghost" onClick={onClose}>تمام</button>
          </>
        ) : (
          <>
            <div className="chips">
              <button type="button" className={`chip big${kind === 'claim' ? ' on' : ''}`} onClick={() => setKind('claim')}>ده محلي، عايز أديره على احلقلي</button>
              <button type="button" className={`chip big${kind === 'remove' ? ' on' : ''}`} onClick={() => setKind('remove')}>شيلوا محلي من القائمة</button>
            </div>
            <div className="field"><label htmlFor="cl-name">اسمك</label><input id="cl-name" className="input big" value={name} onChange={(e) => setName(e.target.value)} /></div>
            <div className="field"><label htmlFor="cl-phone">رقم موبايلك</label><input id="cl-phone" className="input big num" dir="ltr" inputMode="numeric" placeholder="01xxxxxxxxx" value={phone} onChange={(e) => setPhone(onlyDigits(e.target.value).slice(0, 11))} /></div>
            {err && <p className="err" role="alert">{err}</p>}
            <button className="btn lg" type="submit" disabled={busy}>{busy ? 'بنبعت...' : 'ابعت الطلب'}</button>
            <span className="muted small">هنكلمك نتأكد إنك صاحب المحل قبل أي تغيير.</span>
          </>
        )}
      </form>
    </div>
  );
}
