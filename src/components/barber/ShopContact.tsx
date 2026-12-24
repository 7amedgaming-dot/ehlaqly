'use client';

import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/lib/prefs-context';
import ShopPlace, { EMPTY_PLACE, placeReady, type Place } from './ShopPlace';
import type { ApprovalIssue } from './shop-approval';
import { onlyPhone } from '@/lib/format';
import { errorCode } from '@/lib/errors';
import { call, sb } from '@/lib/sb';
import { scrollMotion } from '@/lib/prefs';

export type ShopIdentity = {
  issue: ApprovalIssue | null; lat: number | null; lng: number | null; phone: string | null;
  // the team's review (R9.12): held / refused with a reason, or sent back by the owner
  status?: 'held' | 'refused' | 'resubmitted' | null; reason?: string | null; note?: string | null;
};

export default function ShopContact({ shop, identity, publicListing, onSaved }: {
  shop: string;
  identity: ShopIdentity;
  publicListing: boolean;
  onSaved: () => void;
}) {
  const t = useT();
  const [showMap, setShowMap] = useState(false);
  const [legacy, setLegacy] = useState(false);   // #310: saved before the city list; the owner is asked to update
  const [phone, setPhone] = useState(identity.phone ?? '');
  // #304: the place (governorate, city, address, pin) is saved on its own, with the pin checked
  const [place, setPlace] = useState<Place>(EMPTY_PLACE);
  const [placeChanged, setPlaceChanged] = useState(false);
  const [far, setFar] = useState<string | null>(null);
  useEffect(() => {
    void sb().from('shops').select('governorate, city_id, area, lat, lng, location_status').eq('id', shop).maybeSingle().then(({ data }) => {
      if (!data) return;
      const d = data as { governorate: string | null; city_id: number | null; area: string | null; lat: number | null; lng: number | null; location_status: string };
      setLegacy(['legacy', 'invalid', 'mismatch', 'missing'].includes(d.location_status ?? ''));   // Location 2.0: also a place found wrong
      if (location.hash === '#shop-place') { history.replaceState(null, '', location.pathname + location.search); setShowMap(true); setTimeout(() => document.getElementById('shop-place')?.scrollIntoView({ behavior: scrollMotion() }), 100); }
      setPlace({ governorate: d.governorate, city: d.city_id, address: d.area ?? '',
        point: d.lat === null || d.lng === null ? null : { lat: d.lat, lng: d.lng }, source: null, accuracy: null });
    });
  }, [shop]);
  const [err, setErr] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [visible, setVisible] = useState<boolean | null>(null);
  const [sharingBusy, setSharingBusy] = useState(false);
  useEffect(() => { void call<boolean>('shop_booking_contact_visible', { p_shop: shop }).then(setVisible).catch(() => {}); }, [shop]);
  const share = async (value: boolean) => {
    setErr(null); setSharingBusy(true);
    try { setVisible(await call<boolean>('shop_booking_contact_visible', { p_shop: shop, p_visible: value })); }
    catch (e) { setErr((e as Error).message); }
    finally { setSharingBusy(false); }
  };
  const changed = phone !== (identity.phone ?? '');

  const save = async () => {
    setBusy(true); setErr(null); setSaved(false);
    try {
      await call('shop_set_contact_location', { p_shop: shop, p_phone: phone, p_lat: identity.lat, p_lng: identity.lng });
      setSaved(true);
      onSaved();
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  const savePlace = async () => {
    if (!placeReady(place) || !place.point) return setErr(t('اختار المدينة واكتب العنوان وحط الـ pin على محلك.'));
    setBusy(true); setErr(null); setSaved(false);
    try {
      await call('shop_set_place', { p_shop: shop, p_city: place.city, p_address: place.address.trim(), p_lat: place.point.lat, p_lng: place.point.lng,
        p_source: place.source, p_accuracy: place.accuracy, p_confirm_far: far !== null });
      setFar(null); setPlaceChanged(false); setSaved(true); setShowMap(false); setLegacy(false);
      onSaved();
    } catch (e) {
      if (errorCode(e) === 'location_far' && far === null) setFar((e as Error).message);
      else setErr((e as Error).message);
    }
    finally { setBusy(false); }
  };

  return (
    <section id="shop-contact" className="card grid gap-2">
      <h2 className="desk-h"><Icon name="pin" size={20} />{t('التواصل ومكان المحل')}</h2>
      <label className="field">{t('رقم التواصل')}<input className="input num" type="tel" dir="ltr" value={phone} onChange={(e) => setPhone(onlyPhone(e.target.value))} /></label>
      {visible !== null && <label className="opt-row"><input type="checkbox" checked={visible} disabled={sharingBusy} onChange={(e) => void share(e.target.checked)} />
        <span>{t('اظهر رقمي للزباين بعد الحجز')}</span></label>}
      <button type="button" className="btn sm" disabled={!changed || busy} onClick={() => void save()}>{t('احفظ رقم التواصل')}</button>
      {legacy && <p className="note warn" role="note"><Icon name="pin" size={18} /><span>{t(publicListing
        ? 'عشان الزباين اللي جنبك يلاقوك صح، حدّث عنوان محلك وحط الـ pin على باب المحل.'
        : 'حدّث عنوان محلك وحط الـ pin على باب المحل.')}</span></p>}
      <button id="shop-place" type="button" className={`btn sm${legacy ? '' : ' ghost'}`} aria-expanded={showMap} onClick={() => setShowMap(!showMap)}><Icon name="pin" size={16} />{t('تحديث عنوان وموقع المحل')}</button>
      {showMap && <>
        <ShopPlace value={place} permission={publicListing ? 'public' : 'shop'} onChange={(p) => {
          // a pin that came from the database is kept; a new one comes with its source
          setPlace(p); setPlaceChanged(true); setFar(null);
        }} />
        {far && <p className="note warn" role="alert"><Icon name="alert" size={18} /><span>{t(far)} {t('لو متأكد دوس «احفظ موقع المحل» تاني.')}</span></p>}
        <button type="button" className="btn sm" disabled={busy || !placeChanged || !placeReady(place)} onClick={() => void savePlace()}>{t('احفظ موقع المحل')}</button>
      </>}
      {err && <p className="err" role="alert">{t(err)}</p>}
      {saved && !changed && <p className="small" role="status">{t('اتحفظ ✓')}</p>}
    </section>
  );
}
