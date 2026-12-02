'use client';

import { useEffect, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import ShopLocation, { type ShopPoint } from './ShopLocation';
import type { ApprovalIssue } from './shop-approval';
import { onlyPhone } from '@/lib/format';
import { call } from '@/lib/sb';

export type ShopIdentity = {
  issue: ApprovalIssue | null; lat: number | null; lng: number | null; phone: string | null;
  // the team's review (R9.12): held / refused with a reason, or sent back by the owner
  status?: 'held' | 'refused' | 'resubmitted' | null; reason?: string | null; note?: string | null;
};

export default function ShopContact({ shop, identity, onSaved }: { shop: string; identity: ShopIdentity; onSaved: () => void }) {
  const t = useT();
  const [showMap, setShowMap] = useState(false);
  const [phone, setPhone] = useState(identity.phone ?? '');
  const [point, setPoint] = useState<ShopPoint | null>(identity.lat === null || identity.lng === null ? null : { lat: identity.lat, lng: identity.lng });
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
  const changed = phone !== (identity.phone ?? '') || !!point && (point.lat !== identity.lat || point.lng !== identity.lng);

  const here = () => {
    const failed = () => setErr(t('مقدرناش نحدد مكانك. اختاره على الخريطة.'));
    if (!navigator.geolocation) return failed();
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setErr(null);
      setPoint({ lat: coords.latitude, lng: coords.longitude });
      setShowMap(true);
    }, failed, { timeout: 10000, enableHighAccuracy: true });
  };

  const save = async () => {
    setBusy(true); setErr(null); setSaved(false);
    try {
      await call('shop_set_contact_location', { p_shop: shop, p_phone: phone, p_lat: point?.lat ?? null, p_lng: point?.lng ?? null });
      setSaved(true);
      onSaved();
    } catch (e) { setErr((e as Error).message); }
    finally { setBusy(false); }
  };

  return (
    <section id="shop-contact" className="card grid gap-2">
      <h2 className="desk-h"><Icon name="pin" size={20} />{t('التواصل ومكان المحل')}</h2>
      <label className="field">{t('رقم التواصل')}<input className="input num" type="tel" dir="ltr" value={phone} onChange={(e) => setPhone(onlyPhone(e.target.value))} /></label>
      {visible !== null && <label className="opt-row"><input type="checkbox" checked={visible} disabled={sharingBusy} onChange={(e) => void share(e.target.checked)} />
        <span>{t('اظهر رقمي للزباين بعد الحجز')}</span></label>}
      <div className="actions two">
        <button type="button" className="btn sm ghost" aria-expanded={showMap} onClick={() => setShowMap(!showMap)}>{t('حدد المكان على الخريطة')}</button>
        <button type="button" className="btn sm ghost" onClick={here}>{t('استخدم مكاني')}</button>
      </div>
      {showMap && <ShopLocation point={point} onPick={setPoint} />}
      <button type="button" className="btn sm" disabled={!changed || busy} onClick={() => void save()}>{t('احفظ التواصل والمكان')}</button>
      {err && <p className="err" role="alert">{t(err)}</p>}
      {saved && !changed && <p className="small" role="status">{t('اتحفظ ✓')}</p>}
    </section>
  );
}
