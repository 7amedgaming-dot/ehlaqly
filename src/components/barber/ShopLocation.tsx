'use client';

import { useEffect, useRef, useState } from 'react';
import type { Map, Marker } from 'leaflet';
import { useT } from '@/components/PrefsProvider';
import 'leaflet/dist/leaflet.css';

export type ShopPoint = { lat: number; lng: number };

/**
 * #304: the shop's pin. The map opens on `center` (the chosen city); the pin is put by a tap on the map
 * or by dragging it, never taken from the map's centre, so an untouched map saves nothing.
 */
export default function ShopLocation({ point, center, onPick }: {
  point: ShopPoint | null; center: ShopPoint | null; onPick: (point: ShopPoint) => void;
}) {
  const t = useT();
  const container = useRef<HTMLDivElement>(null);
  const picker = useRef<Map | null>(null);
  const marker = useRef<Marker | null>(null);
  const pick = useRef(onPick);
  pick.current = onPick;
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let disposed = false;
    void import('leaflet').then((L) => {
      if (disposed || !container.current) return;
      const start = point ?? center;
      const map = L.map(container.current, { scrollWheelZoom: false }).setView(start ? [start.lat, start.lng] : [26.8, 30.8], start ? (point ? 17 : 14) : 6);
      picker.current = map;
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
      }).addTo(map);
      const icon = L.divIcon({ className: 'shop-pin', html: '<span></span>', iconSize: [30, 30], iconAnchor: [15, 36] });   // the rotated tip sits ~21px under the box centre
      marker.current = L.marker(map.getCenter(), { draggable: true, icon, keyboard: false });
      marker.current.on('dragend', () => { const p = marker.current?.getLatLng(); if (p) pick.current({ lat: p.lat, lng: p.lng }); });
      map.on('click', ({ latlng }) => pick.current({ lat: latlng.lat, lng: latlng.lng }));
      setLoaded(true);
    });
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
    map.setView([center.lat, center.lng], 14);
  }, [loaded, center, point]);

  useEffect(() => {
    const map = picker.current;
    const pin = marker.current;
    if (!loaded || !map || !pin) return;
    if (!point) { pin.remove(); return; }
    pin.setLatLng([point.lat, point.lng]).addTo(map);
    if (!map.getBounds().contains(pin.getLatLng())) map.setView(pin.getLatLng(), 17);
  }, [loaded, point]);

  return (
    <div ref={container} role="region" aria-label={t('خريطة مكان المحل')} style={{ height: 260, isolation: 'isolate' }} />
  );
}
