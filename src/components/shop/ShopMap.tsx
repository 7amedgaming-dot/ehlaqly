'use client';

import dynamic from 'next/dynamic';
import { useEffect, useRef, useState } from 'react';
import type { MapPoint } from '@/components/MapView';

const MapView = dynamic(() => import('@/components/MapView'), { ssr: false });

/**
 * The map near the bottom of the shop page. MapLibre (about 270 KB compressed) and its tiles start loading only
 * when this spot comes within 400px of the screen, so on a slow phone they don't compete with the shop photo
 * and the booking buttons (Lighthouse mobile 2026-12-21: performance 57, LCP 8.0 s, 4.1 MB, mostly the map).
 * The box keeps the map's height before it loads, so nothing below it jumps.
 */
export default function ShopMap({ label, points, height = 220 }: { label: string; points: MapPoint[]; height?: number }) {
  const spot = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);

  useEffect(() => {
    const el = spot.current;
    if (!el || near) return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setNear(true); io.disconnect(); }
    }, { rootMargin: '400px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [near]);

  return (
    <div ref={spot} style={{ minHeight: height }}>
      {near && <MapView label={label} height={height} points={points} />}
    </div>
  );
}
