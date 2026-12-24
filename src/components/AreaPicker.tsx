'use client';
import { useEffect, useState } from 'react';
import type { LiveArea } from '@/lib/area-pages';
import { useT } from '@/lib/prefs-context';
import { call } from '@/lib/sb';
import { matchesSearch } from '@/lib/search-text';

/** Only areas احلقلي has live shops in (owner, 2026-12-09); null = loading, false = failed. Loads when first needed. */
export function useLiveAreas(needed: boolean) {
  const [areas, setAreas] = useState<LiveArea[] | null | false>(null);
  useEffect(() => {
    if (!needed || areas !== null) return;
    let ok = true;
    call<LiveArea[]>('areas_live').then((l) => { if (ok) setAreas(l); }).catch(() => { if (ok) setAreas(false); });
    return () => { ok = false; };
  }, [needed, areas]);
  return areas;
}

export const governorates = (areas: LiveArea[] | null | false) => [
  ...new Map((areas || []).filter((a) => a.governorate).map((a) => [a.governorate!, a.gov_name ?? a.governorate!])).entries()];

/** Pick an area by hand: the governorate first, then its cities, with a search. */
export default function AreaPicker({ areas, gov, setGov, selected, onPick }: {
  areas: LiveArea[] | null | false;
  gov: string;
  setGov: (code: string) => void;
  selected?: string;
  onPick: (area: LiveArea) => void;
}) {
  const t = useT();
  const [query, setQuery] = useState('');
  const govs = governorates(areas);
  const shown = (areas || []).filter((a) => (!gov || a.governorate === gov) && matchesSearch(`${a.name} ${a.name_en ?? t(a.name)} ${a.gov_name ?? ''}`, query));
  return (
    <div className="grid gap-2">
      {govs.length > 1 && <label className="field">
        <span>{t('المحافظة')}</span>
        <select className="input" value={gov} onChange={(e) => setGov(e.target.value)}>
          <option value="">{t('كل المحافظات')}</option>
          {govs.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
        </select>
      </label>}
      <label className="field">
        <span>{t('ابحث عن منطقتك')}</span>
        <input className="input" type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('مثال: مدينة نصر')} />
      </label>
      <div className="area-picker area-results" role="group" aria-label={t('اختار منطقتك')}>
        {shown.map((a) => <button key={a.city ?? a.name} type="button" className={`chip big${selected === a.name ? ' on' : ''}`} onClick={() => onPick(a)}>
          {t(a.name)}{!gov && a.gov_name && a.gov_name !== a.name && <small className="muted"> · {a.gov_name}</small>}</button>)}
        {areas === null && <p className="muted" role="status">{t('بنجيب المناطق...')}</p>}
        {areas === false && <p className="muted" role="status">{t('مقدرناش نجيب المناطق. جرّب تاني بعد شوية.')}</p>}
        {areas && !areas.length && <p className="muted" role="status">{t('لسه مفيش محلات على احلقلي في أي منطقة.')}</p>}
        {areas && areas.length > 0 && !shown.length && <p className="muted" role="status">{t('مفيش منطقة بالاسم ده.')}</p>}
      </div>
    </div>
  );
}
