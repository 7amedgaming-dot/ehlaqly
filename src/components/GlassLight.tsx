'use client';
import { useEffect } from 'react';

const GLASS = '.card,.shop-card,.auth-card,.quick-card,.kpi,.set-group,.desk-head,.who-card,.plan-card,.tier-card,.best,.summary,.bill,'
  + '.svc,.svc-tile,.price-tile,.signature-audience,.signature-feature,.signature-plan,.signature-marketing,.signature-start,.signature-mz-card,.signature-shop-wins figure';

/** The highlight on a glass card follows the mouse (glass-ui.css reads --gx / --gy). Touch screens and reduced motion skip it. */
export default function GlassLight({ on }: { on: boolean }) {
  useEffect(() => {
    if (!on || !matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)').matches) return;
    let lit: HTMLElement | null = null;
    let frame = 0;
    const off = () => { lit?.style.removeProperty('--gx'); lit?.style.removeProperty('--gy'); lit = null; };
    const move = (e: PointerEvent) => {
      const el = e.target instanceof Element ? e.target.closest<HTMLElement>(GLASS) : null;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (el !== lit) off();
        if (!el) return;
        lit = el;
        const r = el.getBoundingClientRect();
        el.style.setProperty('--gx', `${Math.round(e.clientX - r.left)}px`);
        el.style.setProperty('--gy', `${Math.round(e.clientY - r.top)}px`);
      });
    };
    document.addEventListener('pointermove', move, { passive: true });
    document.documentElement.addEventListener('pointerleave', off);
    return () => {
      cancelAnimationFrame(frame); off();
      document.removeEventListener('pointermove', move);
      document.documentElement.removeEventListener('pointerleave', off);
    };
  }, [on]);
  return null;
}
