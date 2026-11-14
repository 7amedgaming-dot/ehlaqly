'use client';
import { useEffect, useRef, useState } from 'react';
import { useApp } from '@/lib/store';
import type { AppEvent, Audience } from '@/lib/types';
import { soundOn, speak } from '@/lib/speak';
import Icon from '@/components/Icon';

/** Shows new events as toasts (and as a system notification for important customer alerts when the tab is hidden). */
export default function Toasts({ audience, shopId }: { audience: Audience; shopId?: string }) {
  const { s } = useApp();
  const seen = useRef<Set<string> | null>(null);
  const [items, setItems] = useState<AppEvent[]>([]);

  useEffect(() => {
    const relevant = s.events.filter((e) => e.to === audience && (!shopId || e.shopId === shopId));
    if (!seen.current) {
      seen.current = new Set(relevant.map((e) => e.id));
      return;
    }
    const fresh = relevant.filter((e) => !seen.current!.has(e.id));
    if (!fresh.length) return;
    fresh.forEach((e) => seen.current!.add(e.id));
    setItems((cur) => [...fresh.reverse(), ...cur].slice(0, 3));
    fresh.forEach((e) => {
      window.setTimeout(() => setItems((cur) => cur.filter((x) => x.id !== e.id)), 5500);
      if (audience === 'customer' && (e.kind === 'bell' || e.kind === 'ok') && document.hidden && 'Notification' in window && Notification.permission === 'granted') {
        try { new Notification(e.title, { body: e.body, icon: '/icon.svg', tag: e.id }); } catch { /* unsupported */ }
      }
      if (audience === 'customer' && e.kind === 'bell' && 'vibrate' in navigator) navigator.vibrate?.([200, 100, 200]);
      if (audience === 'customer' && (e.kind === 'bell' || e.kind === 'ok') && soundOn()) speak(`${e.title}. ${e.body}`);
    });
  }, [s.events, audience, shopId]);

  return (
    <div className="toasts" aria-live="polite">
      {items.map((e) => (
        <div key={e.id} className={`toast ${e.kind}`}>
          <div className="ti" aria-hidden="true"><Icon name={e.kind === 'bell' ? 'bell' : e.kind === 'ok' ? 'check' : e.kind === 'warn' ? 'alert' : 'bell'} size={18} /></div>
          <div><b>{e.title}</b><span>{e.body}</span></div>
        </div>
      ))}
    </div>
  );
}
