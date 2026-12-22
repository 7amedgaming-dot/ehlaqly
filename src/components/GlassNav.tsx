'use client';

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react';
import { TRIP_MS, edgesAt, restAt, tripFrames, type Edges } from '@/lib/lens-motion';
import { usePrefs } from '@/lib/prefs-context';
import Icon from './Icon';

/** Remembered on this device so the folded rail survives navigation and reloads. */
const COMPACT_KEY = 'ehlaqly:nav-compact';
/** The lens only follows a finger on the phone bar; the desktop rail is a list. */
const PHONE_BAR = '(max-width: 47.99rem)';
/** Finger travel before a press becomes a drag, so ordinary taps stay ordinary taps. */
const DRAG_START = 10;

type Drag = { id: number; x: number; active: boolean };

/** Where each bar's lens is, or is heading. Kept outside React: «الرئيسية» mounts its own bar, and the lens must carry on there. */
type Trip = { el: HTMLElement; from: Edges; to: number; count: number; anim: Animation | null };
const trips = new Map<string, Trip>();
const edgesNow = (t: Trip): Edges => {
  const ms = t.anim?.currentTime;
  return t.anim ? edgesAt(t.from, t.to, t.count, typeof ms === 'number' ? ms : 0) : t.from;
};

/** The tabs the lens moves between: the bar's own links/buttons, not the desktop-only extras. */
function tabsOf(nav: HTMLElement, count: number) {
  return Array.from(nav.children).filter((el): el is HTMLElement => el instanceof HTMLElement
    && (el.tagName === 'A' || el.tagName === 'BUTTON')
    && !el.classList.contains('side-only') && !el.classList.contains('glass-fold')).slice(0, count);
}

/** Fractional tab position under the finger, 0 … count-1, in reading order (RTL aware). */
function positionAt(nav: HTMLElement, x: number, count: number) {
  const r = nav.getBoundingClientRect();
  const width = (r.width - 10) / count;
  const offset = getComputedStyle(nav).direction === 'rtl' ? r.right - 5 - x : x - r.left - 5;
  return Math.min(count - 1, Math.max(0, offset / width - 0.5));
}

/**
 * Glass navigation: a lens that flows to the active tab and stretches on the way (like iOS, lens-motion.ts),
 * can be dragged with a finger across the phone bar, and a fold button for the desktop rail.
 * Keep the moving lens outside the tab order. The live tab list can vary by shop and permissions.
 */
export function useGlassNav(bar: 'customer' | 'desk', count: number, index: number) {
  const { prefs, t } = usePrefs();
  const enabled = prefs.style === 'glass';
  const [compact, setCompact] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const lens = useRef<HTMLSpanElement>(null);
  const press = useRef<Drag | null>(null);

  // read after mount: the server render has no storage, so the first paint stays the same on both sides
  useEffect(() => {
    try { if (localStorage.getItem(COMPACT_KEY) === '1') setCompact(true); } catch { /* storage unavailable */ }
  }, []);

  // the tapped tab, until the route catches up: the lens sets off with the finger instead of a beat later
  const [pending, setPending] = useState<number | null>(null);
  const target = pending ?? index;
  useEffect(() => {
    if (pending == null) return;
    if (pending === index) { setPending(null); return; }
    const id = setTimeout(() => setPending(null), 2000);   // the navigation never came: back to the real tab
    return () => clearTimeout(id);
  }, [pending, index]);

  // before paint, so the lens is never seen on the new tab first and then pulled back to travel there
  useLayoutEffect(() => {
    const el = lens.current;
    if (!enabled || !el || target < 0) { trips.delete(bar); return; }
    const last = trips.get(bar);
    if (drag != null) {
      last?.anim?.cancel();
      trips.set(bar, { el, from: { lo: drag - 0.05, hi: drag + 1.05 }, to: drag, count, anim: null });   // the held lens is 1.1 wide
      return;
    }
    if (last && last.el === el && last.to === target && last.count === count) return;
    const from = last && last.count === count ? edgesNow(last) : restAt(target);
    last?.anim?.cancel();
    const trip: Trip = { el, from: restAt(target), to: target, count, anim: null };
    trips.set(bar, trip);
    const still = Math.abs(from.lo - target) < 0.01 && Math.abs(from.hi - target - 1) < 0.01;
    const width = parseFloat(getComputedStyle(el).width);   // «auto» while the lens is hidden (the desktop rail)
    if (still || !width || !el.animate || prefs.motion === 'reduce' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    trip.from = from;
    trip.anim = el.animate(tripFrames(from, target, count, width, getComputedStyle(el).direction === 'rtl'), { duration: TRIP_MS });
  }, [bar, count, target, drag, enabled, prefs.motion]);
  const toggleCompact = () => setCompact((v) => {
    const next = !v;
    try { if (next) localStorage.setItem(COMPACT_KEY, '1'); else localStorage.removeItem(COMPACT_KEY); } catch { /* storage unavailable */ }
    return next;
  });

  const reset = () => { press.current = null; setDrag(null); };
  const onPointerDown = (e: PointerEvent<HTMLElement>) => {
    if (!enabled || count < 2 || e.pointerType === 'mouse' || !matchMedia(PHONE_BAR).matches) return;
    press.current = { id: e.pointerId, x: e.clientX, active: false };
  };
  const onPointerMove = (e: PointerEvent<HTMLElement>) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    if (!p.active) {
      if (Math.abs(e.clientX - p.x) < DRAG_START) return;
      p.active = true;
      // captured from here on: the release lands on the bar itself, so we choose the tab below
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    }
    setDrag(positionAt(e.currentTarget, e.clientX, count));
  };
  const onPointerUp = (e: PointerEvent<HTMLElement>) => {
    const p = press.current;
    if (!p || p.id !== e.pointerId) return;
    const wasDrag = p.active;
    const landing = Math.round(positionAt(e.currentTarget, e.clientX, count));
    reset();
    if (wasDrag && landing !== index) tabsOf(e.currentTarget, count)[landing]?.click();
  };

  const onClickCapture = (e: MouseEvent<HTMLElement>) => {
    const i = tabsOf(e.currentTarget, count).findIndex((tab) => tab.contains(e.target as Node));
    if (i >= 0 && i !== index) setPending(i);
  };

  const shown = drag ?? Math.max(0, target);
  const lifted = drag != null;
  const style = enabled ? {
    '--tab-count': Math.max(1, count),
    '--tab-index': shown,
    '--lens-opacity': target < 0 && !lifted ? 0 : 1,
  } as CSSProperties : undefined;
  const nav = enabled ? {
    style,
    'data-lens-drag': lifted || undefined,
    onPointerDown, onPointerMove, onPointerUp, onPointerCancel: reset, onClickCapture,
  } : { style };

  const label = compact ? t('كبّر القايمة') : t('صغّر القايمة');
  const toggle = enabled && (
    <button type="button" className="glass-fold" onClick={toggleCompact}
      aria-expanded={!compact} aria-label={label} title={label}>
      <Icon name="chevron" size={18} /><span>{label}</span>
    </button>
  );
  return { nav, lens: enabled && <span ref={lens} className="glass-lens" aria-hidden />, toggle, compact: enabled && compact };
}
