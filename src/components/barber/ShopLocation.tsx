'use client';

import { useEffect, useRef, useState } from 'react';
import type { CircleMarker, Map } from 'leaflet';
import { useT } from '@/components/PrefsProvider';
import 'leaflet/dist/leaflet.css';

export type ShopPoint = { lat: number; lng: number };

export default function ShopLocation({ point, onPick }: { point: ShopPoint | null; onPick: (point: ShopPoint) => void }) {
  const t = useT();
  const container = useRef<HTMLDivElement>(null);
  const picker = useRef<Map | null>(null);
  const marker = useRef<CircleMarker | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let disposed = false;
    void import('leaflet').then((L) => {
      if (disposed || !container.current) return;
      const map = L.map(container.current, { scrollWheelZoom: false }).setView([30.0444, 31.2357], 12);
      picker.current = map;
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      marker.current = L.circleMarker(map.getCenter(), { color: '#99251e', radius: 9, fillOpacity: 0 });
      map.on('click', ({ latlng }) => onPick({ lat: latlng.lat, lng: latlng.lng }));
      setLoaded(true);
    });
    return () => {
      disposed = true;
      picker.current?.remove();
      picker.current = null;
      marker.current = null;
    };
  }, [onPick]);

  useEffect(() => {
    const map = picker.current;
    const pin = marker.current;
    if (!loaded || !point || !map || !pin) return;
    pin.setLatLng([point.lat, point.lng]).setStyle({ fillOpacity: 0.8 }).addTo(map);
    if (!map.getBounds().contains(pin.getLatLng())) map.setView(pin.getLatLng(), 15);
  }, [loaded, point]);

  return (
    <div className="grid gap-2">
      <div ref={container} role="region" aria-label={t('خريطة مكان المحل')} style={{ height: 230, isolation: 'isolate' }} />
      <button type="button" className="btn sm ghost" disabled={!loaded} onClick={() => {
        const center = picker.current?.getCenter();
        if (center) onPick({ lat: center.lat, lng: center.lng });
      }}>{t('اختار نص الخريطة')}</button>
    </div>
  );
}
