'use client';

import { useEffect, useRef, useState } from 'react';
import type { Map as MlMap, Marker } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useT } from '@/components/PrefsProvider';
import { isDarkDocument, mapStyle } from '@/lib/maps';

export type ShopPoint = { lat: number; lng: number };

/**
 * #304 + Location 2.0: the shop's pin on MapLibre + OpenFreeMap. The map opens on `center` (the chosen city); the pin
 * is put by a tap on the map or by dragging it, never taken from the map's centre, so an untouched map saves nothing.
 */
export default function ShopLocation({ point, center, onPick }: {
  point: ShopPoint | null; center: ShopPoint | null; onPick: (point: ShopPoint) => void;
}) {
  const t = useT();
  const container = useRef<HTMLDivElement>(null);
  const picker = useRef<MlMap | null>(null);
  const marker = useRef<Marker | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let disposed = false;
    void import('maplibre-gl').then((ml) => {
      if (disposed || !container.current) return;
      const start = point ?? center;
      let map: MlMap;
      try {
        map = new ml.Map({ container: container.current, style: mapStyle(isDarkDocument()), attributionControl: { compact: true },
          center: start ? [start.lng, start.lat] : [30.8, 26.8], zoom: start ? (point ? 17 : 14) : 5, cooperativeGestures: true });
      } catch { setFailed(true); return; }
      picker.current = map;
      map.addControl(new ml.NavigationControl({ showCompass: false }), 'top-left');
      const el = document.createElement('div');
      el.className = 'shop-pin';
      el.innerHTML = '<span></span>';
      marker.current = new ml.Marker({ element: el, draggable: true, anchor: 'bottom' });
      marker.current.on('dragend', () => { const p = marker.current?.getLngLat(); if (p) pick.current({ lat: p.lat, lng: p.lng }); });
      map.on('click', ({ lngLat }) => pick.current({ lat: lngLat.lat, lng: lngLat.lng }));
      map.on('load', () => setLoaded(true));
    }).catch(() => setFailed(true));
    return () => {
      disposed = true;
      picker.current?.remove();
      picker.current = null;
      marker.current = null;
    };
    // the map is made once; the city and the pin move it below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // a new city: open the map there (only while there is no pin yet)
  useEffect(() => {
    const map = picker.current;
    if (!loaded || !map || point || !center) return;
    map.jumpTo({ center: [center.lng, center.lat], zoom: 14 });
  }, [loaded, center, point]);

  useEffect(() => {
    const map = picker.current;
    const pin = marker.current;
    if (!loaded || !map || !pin) return;
    if (!point) { pin.remove(); return; }
    pin.setLngLat([point.lng, point.lat]).addTo(map);
    if (!map.getBounds().contains([point.lng, point.lat])) map.jumpTo({ center: [point.lng, point.lat], zoom: 17 });
  }, [loaded, point]);

  if (failed) return <p className="err" role="status">{t('الخريطة مش شغالة دلوقتي. استخدم «أنا في المحل دلوقتي» وإنت في المحل.')}</p>;
  return (
    <div ref={container} role="region" aria-label={t('خريطة مكان المحل')} style={{ height: 260, isolation: 'isolate', borderRadius: 12, overflow: 'hidden' }} />
  );
}
