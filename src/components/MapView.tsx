'use client';

import { useEffect, useRef, useState } from 'react';
import type { GeoJSONSource, Map as MlMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useT } from '@/lib/prefs-context';
import { isDarkDocument, mapStyle } from '@/lib/maps';
import { scrollMotion } from '@/lib/prefs';

/** A point on the map. kind 'ehlaqly' = a shop on احلقلي, 'external' = an OSM place, else free (admin). */
export type MapPoint = { id: string; lat: number; lng: number; kind: string; color?: string; size?: number; opacity?: number };
type MapCenter = { lat: number; lng: number; zoom: number };

const COLORS: Record<string, string> = { ehlaqly: '#2563eb', external: '#8a8a8a' };
let rtlAsked = false;

/**
 * Location System 2.0: the one map (MapLibre GL JS + OpenFreeMap tiles, OSM credit shown by the map).
 * Clusters points when `cluster` is on; a tap on a point calls onPick(id). If the map can't start
 * (no WebGL, tiles blocked) it says so and calls onFail, so the screen keeps its list.
 */
export default function MapView({ points, center, cluster = false, fit = true, height = 320, label, onPick, onMove, onFail }: {
  points: MapPoint[]; center?: { lat: number; lng: number; zoom?: number } | null; cluster?: boolean; fit?: boolean; height?: number;
  label: string; onPick?: (id: string) => void; onMove?: (c: MapCenter) => void; onFail?: () => void;
}) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MlMap | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const cb = useRef({ onPick, onMove, onFail });
  cb.current = { onPick, onMove, onFail };

  useEffect(() => {
    let gone = false;
    const fail = () => { if (!gone) { setFailed(true); cb.current.onFail?.(); } };
    void import('maplibre-gl').then((ml) => {
      if (gone || !box.current) return;
      if (!rtlAsked) {   // Arabic street names need the RTL shaping plugin (self-hosted, BSD-2)
        rtlAsked = true;
        try { void ml.setRTLTextPlugin('/vendor/mapbox-gl-rtl-text-0.3.0.js', true); } catch { /* already set */ }
      }
      let m: MlMap;
      try {
        m = new ml.Map({
          container: box.current, style: mapStyle(isDarkDocument()),
          center: center ? [center.lng, center.lat] : [30.8, 26.8], zoom: center ? center.zoom ?? 13 : 5,
          attributionControl: { compact: true }, cooperativeGestures: true,
          locale: {
            'NavigationControl.ZoomIn': t('تكبير الخريطة'), 'NavigationControl.ZoomOut': t('تصغير الخريطة'),
            'AttributionControl.ToggleAttribution': t('مصدر الخريطة'), 'Map.Title': label,
            'CooperativeGesturesHandler.WindowsHelpText': t('استخدم Ctrl مع عجلة الماوس لتكبير الخريطة'),
            'CooperativeGesturesHandler.MacHelpText': t('استخدم ⌘ مع عجلة الماوس لتكبير الخريطة'),
            'CooperativeGesturesHandler.MobileHelpText': t('حرّك الخريطة بصباعين'),
          },
        });
      } catch { fail(); return; }
      map.current = m;
      m.addControl(new ml.NavigationControl({ showCompass: false }), 'top-left');
      m.on('error', (e) => { if (!m.isStyleLoaded() && !ready) console.warn('map error', e?.error?.message); });
      const timer = window.setTimeout(() => { if (!m.isStyleLoaded()) fail(); }, 15000);
      m.on('load', () => {
        window.clearTimeout(timer);
        m.addSource('pts', { type: 'geojson', data: { type: 'FeatureCollection', features: [] }, cluster, clusterRadius: 45, clusterMaxZoom: 14 });
        if (cluster) {
          m.addLayer({ id: 'clusters', type: 'circle', source: 'pts', filter: ['has', 'point_count'],
            paint: { 'circle-color': '#2563eb', 'circle-opacity': 0.85, 'circle-radius': ['step', ['get', 'point_count'], 16, 10, 21, 50, 27],
                     'circle-stroke-width': 2, 'circle-stroke-color': '#fff' } });
          m.addLayer({ id: 'cluster-n', type: 'symbol', source: 'pts', filter: ['has', 'point_count'],
            layout: { 'text-field': ['get', 'point_count_abbreviated'], 'text-size': 13, 'text-font': ['Noto Sans Bold'] },
            paint: { 'text-color': '#fff' } });
          m.on('click', 'clusters', async (e) => {
            const f = e.features?.[0];
            if (!f) return;
            const z = await (m.getSource('pts') as GeoJSONSource).getClusterExpansionZoom(f.properties.cluster_id as number);
            m.easeTo({ center: (f.geometry as GeoJSON.Point).coordinates as [number, number], zoom: z, animate: scrollMotion() === 'smooth' });
          });
        }
        m.addLayer({ id: 'pt', type: 'circle', source: 'pts', filter: ['!', ['has', 'point_count']],
          paint: { 'circle-color': ['get', 'color'], 'circle-radius': ['get', 'size'], 'circle-opacity': ['get', 'opacity'],
                   'circle-stroke-width': ['case', ['==', ['get', 'kind'], 'ehlaqly'], 2, 1], 'circle-stroke-color': '#fff' } });
        m.on('click', 'pt', (e) => { const id = e.features?.[0]?.properties?.id; if (id) cb.current.onPick?.(String(id)); });
        for (const l of ['pt', 'clusters']) {
          if (!m.getLayer(l)) continue;
          m.on('mouseenter', l, () => { m.getCanvas().style.cursor = 'pointer'; });
          m.on('mouseleave', l, () => { m.getCanvas().style.cursor = ''; });
        }
        m.on('moveend', (e) => {
          if (!(e as { originalEvent?: unknown }).originalEvent) return;   // only moves the person made
          const c = m.getCenter();
          cb.current.onMove?.({ lat: c.lat, lng: c.lng, zoom: m.getZoom() });
        });
        setReady(true);
      });
    }).catch(fail);
    return () => { gone = true; map.current?.remove(); map.current = null; };
    // made once; points and centre are applied below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // the parent may pass a new array each render: redraw only when the points really change
  const key = JSON.stringify(points);
  useEffect(() => {
    const m = map.current;
    if (!ready || !m) return;
    const good = (JSON.parse(key) as MapPoint[]).filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lng));
    (m.getSource('pts') as GeoJSONSource | undefined)?.setData({ type: 'FeatureCollection', features: good.map((p) => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      properties: { id: p.id, kind: p.kind, color: p.color ?? COLORS[p.kind] ?? '#555', size: p.size ?? (p.kind === 'ehlaqly' ? 8 : 6),
                    opacity: p.opacity ?? (p.kind === 'external' ? 0.8 : 0.95) } })) });
    if (fit && good.length > 1) {
      const lats = good.map((p) => p.lat), lngs = good.map((p) => p.lng);
      m.fitBounds([[Math.min(...lngs), Math.min(...lats)], [Math.max(...lngs), Math.max(...lats)]], { padding: 40, maxZoom: 15, duration: 0 });
    } else if (fit && good.length === 1) m.jumpTo({ center: [good[0].lng, good[0].lat], zoom: 15 });
  }, [ready, key, fit]);

  useEffect(() => {
    const m = map.current;
    if (!ready || !m || !center) return;
    m.jumpTo({ center: [center.lng, center.lat], zoom: center.zoom ?? m.getZoom() });
  }, [ready, center?.lat, center?.lng, center?.zoom]);   // eslint-disable-line react-hooks/exhaustive-deps

  if (failed) return <div className="empty small" role="status">{t('الخريطة مش شغالة دلوقتي. القايمة تحت شغالة عادي.')}</div>;
  return <div ref={box} className="map-view" style={{ height, borderRadius: 12, overflow: 'hidden', isolation: 'isolate' }} />;
}
