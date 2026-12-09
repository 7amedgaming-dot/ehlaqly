'use client';

import { useEffect, useMemo, useState } from 'react';
import Icon from '@/components/Icon';
import { useT } from '@/components/PrefsProvider';
import { sb } from '@/lib/sb';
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

/**
 * #304 (owner's decision 2026-12-09): governorate and city from a list, the detailed address as text,
 * and the pin on the shop's door, by GPS «أنا في المحل دلوقتي» or by hand, with a clear warning first.
 */
export default function ShopPlace({ value, onChange }: { value: Place; onChange: (p: Place) => void }) {
  const t = useT();
  const [govs, setGovs] = useState<Governorate[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [gpsMsg, setGpsMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [locating, setLocating] = useState(false);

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

  const atShop = () => {
    setGpsMsg(null);
    if (!navigator.geolocation) return setGpsMsg({ ok: false, text: t('الموبايل مش بيدّي المكان. حط الـ pin بإيدك على محلك.') });
    setLocating(true);
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setLocating(false);
      const accuracy = Math.round(coords.accuracy);
      onChange({ ...value, point: { lat: coords.latitude, lng: coords.longitude }, source: 'gps', accuracy });
      setGpsMsg(accuracy <= 50
        ? { ok: true, text: t('اتحدد مكانك (± {n} متر). اتأكد إن الـ pin على باب المحل.', { n: accuracy }) }
        : { ok: false, text: t('الدقة ضعيفة (± {n} متر). اسحب الـ pin على باب المحل بالظبط.', { n: accuracy }) });
    }, () => {
      setLocating(false);
      setGpsMsg({ ok: false, text: t('مقدرناش نحدد مكانك. افتح الـ location أو حط الـ pin بإيدك على محلك.') });
    }, { timeout: 15000, enableHighAccuracy: true, maximumAge: 0 });
  };

  return (
    <div className="grid gap-2.5">
      <div className="actions two">
        <label className="field">{t('المحافظة')}
          <select className="input" value={value.governorate ?? ''} onChange={(e) => onChange({ ...value, governorate: e.target.value || null, city: null })}>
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
        <b>{t('حط الـ pin على باب المحل بالظبط.')}</b> {t('ده اللي الزباين اللي جنبك بيلاقوك بيه، ولو غلط مش هيظهرلهم.')}
        {' '}{t('لو إنت في المحل دلوقتي دوس «أنا في المحل دلوقتي». لو مش في المحل، اسحب الـ pin بإيدك على محلك بالظبط، أو كمّل لما تروح المحل.')}
      </span></p>

      <button type="button" className="btn ghost" disabled={locating} onClick={atShop}>
        <Icon name="pin" size={18} />{locating ? t('لحظة...') : t('أنا في المحل دلوقتي')}</button>
      {gpsMsg && <p className={gpsMsg.ok ? 'small' : 'err'} role="status">{gpsMsg.text}</p>}
      {value.governorate
        ? <ShopLocation point={value.point} center={center} onPick={(point) => { setGpsMsg(null); onChange({ ...value, point, source: 'map', accuracy: null }); }} />
        : <p className="small muted">{t('اختار المحافظة والمدينة الأول، والخريطة هتفتح عليها.')}</p>}
      {value.point && !value.source
        ? <p className="small muted" role="status">{t('ده المكان المحفوظ دلوقتي. أكّده: اسحب الـ pin على باب المحل أو دوس «أنا في المحل دلوقتي».')}</p>
        : value.point
        ? <p className="small" role="status">✓ {t('الـ pin اتحط. تقدر تسحبه لو محتاج تظبطه.')}</p>
        : value.governorate && <p className="small muted">{t('دوس على الخريطة مكان محلك، أو اسحب الـ pin.')}</p>}
    </div>
  );
}
