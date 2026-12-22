'use client';

import { useEffect, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from 'react';
import { usePrefs } from '@/lib/prefs-context';
import Icon from './Icon';

/** Remembered on this device so the folded rail survives navigation and reloads. */
const COMPACT_KEY = 'ehlaqly:nav-compact';
/** The lens only follows a finger on the phone bar; the desktop rail is a list. */
const PHONE_BAR = '(max-width: 47.99rem)';
/** Finger travel before a press becomes a drag, so ordinary taps stay ordinary taps. */
const DRAG_START = 10;
/** How long a jump keeps the lens stretched: most of the way across, so the stretch is seen (liquid-glass.css travels in .9s). */
const STRETCH_MS = 450;

type Drag = { id: number; x: number; active: boolean };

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
 * Glass navigation: a lens that springs to the active tab and stretches on the way (like iOS),
 * can be dragged with a finger across the phone bar, and a fold button for the desktop rail.
 * Keep the moving lens outside the tab order. The live tab list can vary by shop and permissions.
 */
export function useGlassNav(count: number, index: number) {
  const { prefs, t } = usePrefs();
  const enabled = prefs.style === 'glass';
  const [compact, setCompact] = useState(false);
  const [drag, setDrag] = useState<number | null>(null);
  const [stretch, setStretch] = useState(0);
  const prev = useRef(index);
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

  // a jump stretches the lens along the way, more for a longer jump, and it settles back into shape as it lands
  useEffect(() => {
    const from = prev.current;
    if (from === target) return;
    prev.current = target;
    if (!enabled || target < 0 || from < 0) return;
    setStretch(Math.min(Math.abs(target - from), 3));
    const id = setTimeout(() => setStretch(0), STRETCH_MS);
    return () => clearTimeout(id);
  }, [target, enabled]);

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
    // longer and flatter while it travels; a lifted lens (finger drag) just swells a little
    '--lens-sx': lifted ? 1.1 : Math.min(1 + 0.22 * stretch, 1.5),
    '--lens-sy': lifted ? 1.04 : Math.max(1 - 0.07 * stretch, 0.86),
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
  return { style, nav, toggle, compact: enabled && compact };
}
