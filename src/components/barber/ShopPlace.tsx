'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import { sb } from '@/lib/sb';
import { locate } from '@/lib/location';
import ShopLocation, { type ShopPoint } from './ShopLocation';

export type Governorate = { code: string; name: string; name_en: string; lat: number; lng: number };
export type City = { id: number; governorate: string; name: string; lat: number; lng: number };
/** The shop's place as the barber fills it (#304). */
export type Place = {
  governorate: string | null; city: number | null; address: string;
  point: ShopPoint | null; source: 'gps' | 'map' | null; accuracy: number | null;
};
export const EMPTY_PLACE: Place = { governorate: null, city: null, address: '', point: null, source: null, accuracy: null };
/** Ready to save: a city, an address and a pin the barber put. */
export const placeReady = (p: Place) => !!p.city && p.address.trim().length >= 3 && !!p.point && !!p.source;
const SHOP_LOCATION_PROMPT = 'ehlaqly:shop-location-prompt-seen';

/**
 * #304 (owner's decision 2026-12-09): governorate and city from a list, the detailed address as text,
 * and the pin on the shop's door, by GPS «أنا في المحل دلوقتي» or by hand, with a clear warning first.
 */
export default function ShopPlace({ value, onChange, permission }: {
  value: Place;
  onChange: (p: Place) => void;
  permission?: 'shop' | 'public';
}) {
  const t = useT();
  const [govs, setGovs] = useState<Governorate[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [gpsMsg, setGpsMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [locating, setLocating] = useState(false);
  const permissionDialog = useRef<HTMLDialogElement>(null);
  const locationExplained = useRef(false);
  const governorateField = useRef<HTMLSelectElement>(null);
  const mapField = useRef<HTMLDivElement>(null);
  const place = useRef(value);
  place.current = value;
  const active = useRef(false);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);

  useEffect(() => {
    void sb().from('eg_governorates').select('code, name, name_en, lat, lng').order('sort')
      .then(({ data }) => setGovs((data ?? []) as Governorate[]));
  }, []);
  useEffect(() => {
    if (!value.governorate) { setCities([]); return; }
    void sb().from('eg_cities').select('id, governorate, name, lat, lng').eq('governorate', value.governorate).order('sort')
      .then(({ data }) => setCities((data ?? []) as City[]));
  }, [value.governorate]);

  const city = cities.find((c) => c.id === value.city) ?? null;
  const gov = govs.find((g) => g.code === value.governorate) ?? null;
  const center = useMemo<ShopPoint | null>(() => (city ? { lat: city.lat, lng: city.lng } : gov ? { lat: gov.lat, lng: gov.lng } : null),
    [city, gov]);

  const atShop = async () => {
    const start = place.current;
    setGpsMsg(null);
    setLocating(true);
    const fix = await locate(navigator.geolocation, 15_000, { accuracyLimit: 50, maximumAge: 0 });
    if (!active.current) return;
    setLocating(false);
    const current = place.current;
    if (current.point !== start.point || current.city !== start.city || current.governorate !== start.governorate) return;
    if (!fix.ok) {
      const text = fix.reason === 'low_accuracy'
        ? t('دقة الموقع مش كفاية لتثبيت المحل. جرّب تاني أو حدّد باب المحل على الخريطة.')
        : t('مقدرناش نحدد مكانك. افتح الـ location أو حط الـ pin بإيدك على محلك.');
      setGpsMsg({ ok: false, text });
      return;
    }
    onChange({ ...current, point: { lat: fix.lat, lng: fix.lng }, source: 'gps', accuracy: fix.accuracy });
    setGpsMsg({ ok: true, text: t('اتحدد مكانك (± {n} متر). اتأكد إن الـ pin على باب المحل.', { n: fix.accuracy }) });
  };

  const requestShopLocation = () => {
    try { locationExplained.current ||= localStorage.getItem(SHOP_LOCATION_PROMPT) === '1'; } catch { /* storage unavailable */ }
    const dialog = permissionDialog.current;
    if (permission && !locationExplained.current && typeof dialog?.showModal === 'function') {
      dialog.showModal();
      return;
    }
    void atShop();
  };
  const dismissPermission = () => {
    locationExplained.current = true;
    try { localStorage.setItem(SHOP_LOCATION_PROMPT, '1'); } catch { /* storage unavailable */ }
    permissionDialog.current?.close();
  };
  const chooseManual = () => {
    dismissPermission();
    const field = value.governorate ? mapField.current : governorateField.current;
    field?.focus();
  };

  return (
    <div className="grid gap-2.5">
      <div className="actions two">
        <label className="field">{t('المحافظة')}
          <select ref={governorateField} className="input" value={value.governorate ?? ''} onChange={(e) => onChange({ ...value, governorate: e.target.value || null, city: null })}>
            <option value="">{t('اختار المحافظة')}</option>
            {govs.map((g) => <option key={g.code} value={g.code}>{g.name}</option>)}
          </select></label>
        <label className="field">{t('المدينة')}
          <select className="input" value={value.city ?? ''} disabled={!value.governorate}
            onChange={(e) => onChange({ ...value, city: e.target.value ? Number(e.target.value) : null })}>
            <option value="">{t('اختار المدينة')}</option>
            {cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
      </div>
      <label className="field">{t('العنوان بالتفصيل')}
        <input className="input" autoComplete="street-address" maxLength={200} placeholder={t('مثال: شارع الجيش، جنب صيدلية الشفاء')}
          value={value.address} onChange={(e) => onChange({ ...value, address: e.target.value })} /></label>

      <p className="note warn" role="note"><Icon name="pin" size={18} /><span>
        <b>{t('حط الـ pin على باب المحل بالظبط.')}</b> {permission === 'public' && t('ده اللي الزباين اللي جنبك بيلاقوك بيه، ولو غلط مش هيظهرلهم.')}
        {' '}{t('لو إنت في المحل دلوقتي دوس «أنا في المحل دلوقتي». لو مش في المحل، اسحب الـ pin بإيدك على محلك بالظبط، أو كمّل لما تروح المحل.')}
      </span></p>

      <button type="button" className="btn ghost" disabled={locating} onClick={requestShopLocation}>
        <Icon name="pin" size={18} />{locating ? t('لحظة...') : t('أنا في المحل دلوقتي')}</button>
      {permission && <dialog ref={permissionDialog} className="sheet grid gap-2.5 loc-permission"
        aria-label={t(permission === 'public' ? 'خلي زباينك يلاقوا محلك بسهولة 📍' : 'حدّد مكان المحل 📍')}
        onCancel={(event) => { event.preventDefault(); dismissPermission(); }}>
        <Icon name="pin" size={30} />
        <h2 className="h3">{t(permission === 'public' ? 'خلي زباينك يلاقوا محلك بسهولة 📍' : 'حدّد مكان المحل 📍')}</h2>
        <p className="muted">{t(permission === 'public'
          ? 'فعّل اللوكيشن عشان تقدر تحدد مكان محلك بدقة، وتساعد الزباين القريبين منك يوصلولك ويحجزوا عندك بسهولة.'
          : 'استخدم موقع جهازك وإنت عند باب المحل عشان تحدد مكانه بدقة، أو اختاره بإيدك على الخريطة.')}</p>
        <button type="button" className="btn lg" onClick={() => { dismissPermission(); void atShop(); }}>{t('تحديد موقع المحل')}</button>
        <button type="button" className="btn ghost" onClick={chooseManual}>{t('تحديد الموقع يدويًا')}</button>
        <button type="button" className="btn ghost" onClick={dismissPermission}>{t('مش دلوقتي')}</button>
      </dialog>}
      {gpsMsg && <p className={gpsMsg.ok ? 'small' : 'err'} role="status">{gpsMsg.text}</p>}
      {value.governorate
        ? <div ref={mapField} tabIndex={-1}><ShopLocation point={value.point} center={center} onPick={(point) => { setGpsMsg(null); onChange({ ...value, point, source: 'map', accuracy: null }); }} /></div>
        : <p className="small muted">{t('اختار المحافظة والمدينة الأول، والخريطة هتفتح عليها.')}</p>}
      {value.point && !value.source
        ? <p className="small muted" role="status">{t('ده المكان المحفوظ دلوقتي. أكّده: اسحب الـ pin على باب المحل أو دوس «أنا في المحل دلوقتي».')}</p>
        : value.point
        ? <p className="small" role="status">✓ {t('الـ pin اتحط. تقدر تسحبه لو محتاج تظبطه.')}</p>
        : value.governorate && <p className="small muted">{t('دوس على الخريطة مكان محلك، أو اسحب الـ pin.')}</p>}
    </div>
  );
}
