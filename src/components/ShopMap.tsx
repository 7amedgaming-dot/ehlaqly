'use client';
import 'leaflet/dist/leaflet.css';
import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import type * as L from 'leaflet';

export interface MapPin { id: string; slug: string; lat: number; lng: number; cls: string; label: string; far: boolean; name: string }

export default function ShopMap({ center, radiusKm, pins }: { center: { lat: number; lng: number }; radiusKm: number; pins: MapPin[] }) {
  const el = useRef<HTMLDivElement>(null);
  const lib = useRef<typeof L | null>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const ring = useRef<L.Circle | null>(null);
  const latest = useRef({ pins, radiusKm });
  const lastRadius = useRef<number | null>(null);
  const router = useRouter();
  latest.current = { pins, radiusKm };

  const draw = () => {
    const Lf = lib.current, m = map.current, g = layer.current;
    if (!Lf || !m || !g) return;
    g.clearLayers();
    for (const p of latest.current.pins) {
      const icon = Lf.divIcon({ className: '', iconSize: [0, 0], html: `<span class="pin ${p.cls}${p.far ? ' far' : ''}" title="${p.name}">${p.label}</span>` });
      Lf.marker([p.lat, p.lng], { icon, keyboard: true, title: p.name }).on('click', () => router.push(`/s/${p.slug}`)).addTo(g);
    }
    const r = latest.current.radiusKm;
    if (lastRadius.current !== r) {
      ring.current?.remove();
      ring.current = Lf.circle([center.lat, center.lng], { radius: r * 1000, color: '#1E3FA0', weight: 2, dashArray: '6 6', fillOpacity: 0.06 }).addTo(m);
      m.fitBounds(ring.current.getBounds(), { padding: [8, 8] });
      lastRadius.current = r;
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const mod = await import('leaflet');
      const Lf = ((mod as unknown as { default?: typeof L }).default ?? mod) as typeof L;
      if (cancelled || !el.current || map.current) return;
      lib.current = Lf;
      const m = Lf.map(el.current, { zoomControl: false, attributionControl: true }).setView([center.lat, center.lng], 14);
      Lf.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(m);
      Lf.circleMarker([center.lat, center.lng], { radius: 7, color: '#fff', weight: 3, fillColor: '#1E3FA0', fillOpacity: 1 }).addTo(m).bindTooltip('إنت هنا');
      map.current = m;
      layer.current = Lf.layerGroup().addTo(m);
      draw();
    })();
    return () => {
      cancelled = true;
      map.current?.remove();
      map.current = null;
      layer.current = null;
      ring.current = null;
      lastRadius.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(draw); // redraw pins on every render (live wait times)

  return <div ref={el} className="map" role="region" aria-label="خريطة الحلاقين القريبين" />;
}
