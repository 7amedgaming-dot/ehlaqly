'use client';
import { useEffect, useState } from 'react';
import { usePrefs } from './PrefsProvider';
import { matchesSearch } from '@/lib/search-text';
import type { externalPlaces } from '@/lib/external-places';

type Result = { state: string; places: ReturnType<typeof externalPlaces> };

export default function GoogleNearby({ lat, lng, radius, linked, query, fallback }: {
  lat: number; lng: number; radius: number; linked: string[]; query: string; fallback: React.ReactNode;
}) {
  const { t, prefs } = usePrefs();
  const [result, setResult] = useState<Result | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    setResult(null);
    const params = new URLSearchParams({ lat: String(lat), lng: String(lng), radius: String(radius), lang: prefs.lang });
    fetch('/api/places/nearby?' + params, { signal: controller.signal })
      .then(async (res) => {
        if (!res.ok) throw new Error('Nearby search unavailable');
        setResult(await res.json());
      }).catch(() => { if (!controller.signal.aborted) setResult({ state: 'unavailable', places: [] }); });
    return () => controller.abort();
  }, [lat, lng, radius, prefs.lang]);
  if (!result) return null;
  if (result.state !== 'ok' || !result.places.length) return fallback;
  const places = result.places.filter((place) => !linked.includes(place.id) && matchesSearch(place.name + ' ' + (place.address ?? ''), query));
  if (!places.length) return query.trim() ? null : fallback;
  return <section className="grid gap-2" aria-labelledby="google-nearby">
    <div className="between"><h2 className="h3" id="google-nearby">{t('محلات خارج احلقلي')}</h2><span className="google-attribution" translate="no">Google Maps</span></div>
    <div className="shop-cards nearby-cards">
      {places.map((p) => {
        const maps = 'https://www.google.com/maps/search/?' + new URLSearchParams({ api: '1', query: p.name, query_place_id: p.id });
        return <article className="shop-card listing-card" key={p.id}>
          <b>{p.name}</b>
          {p.address && <span className="small muted">{p.address}</span>}
          {p.rating !== null && <span className="small">★ {p.rating.toFixed(1)}{p.ratingCount && ` (${p.ratingCount})`}</span>}
          <span className="small muted">{t('الحجز عبر احلقلي غير متاح')}</span>
          <div className="listing-actions">
            <a className="btn ghost" href={maps} target="_blank" rel="noreferrer">{t('افتح الخريطة')}</a>
            {p.phone && <a className="btn ghost" href={`tel:${p.phone}`}>{t('اتصل بالمحل')}</a>}
          </div>
          {p.attributions.map((credit, index) => <span className="small muted" key={index}>{credit.url ?
            <a href={credit.url} target="_blank" rel="noreferrer">{credit.name}</a> : credit.name}</span>)}
        </article>;
      })}
    </div>
  </section>;
}
