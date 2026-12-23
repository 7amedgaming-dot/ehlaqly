'use client';
import { useEffect } from 'react';

/**
 * Keyboard and screen reader behaviour of every sheet (L05-20), mounted once in the root layout.
 * A sheet is `.sheet-back` with an `aria-modal="true"` box: opening it moves the focus in, Tab stays inside, Escape does
 * what a tap outside does (or presses its `data-close` button), and closing gives the focus back to what opened it.
 */
const SHEET = '.sheet-back [aria-modal="true"], .sheet-back[aria-modal="true"]';
const CONTROLS = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

export default function ModalKeys() {
  useEffect(() => {
    let open: { box: HTMLElement; opener: HTMLElement | null }[] = [];
    let before: HTMLElement | null = null;   // what had the focus before a field with autoFocus took it
    const lost = () => !document.activeElement || document.activeElement === document.body;
    const sync = () => {
      const closed = open.filter((x) => !x.box.isConnected);
      const boxes = [...document.querySelectorAll<HTMLElement>(SHEET)];
      if (!closed.length && boxes.length === open.length) return;
      open = open.filter((x) => x.box.isConnected);
      if (closed.length && lost()) (closed.reverse().find((x) => x.opener?.isConnected)?.opener ?? open.at(-1)?.box)?.focus();
      for (const box of boxes) {
        if (open.some((x) => x.box === box)) continue;
        const active = document.activeElement as HTMLElement | null;
        const inside = box.contains(active);
        open.push({ box, opener: inside ? before : active });
        if (!inside) { box.tabIndex = -1; box.focus({ preventScroll: true }); }
      }
    };
    const onFocus = (e: FocusEvent) => {
      const from = e.relatedTarget as HTMLElement | null;
      if (from && from.closest(SHEET) !== (e.target as HTMLElement).closest(SHEET)) before = from;
    };
    const onKey = (e: KeyboardEvent) => {
      const box = open.at(-1)?.box;
      if (!box?.isConnected) return;
      if (e.key === 'Escape') {
        e.stopPropagation();   // the same key press must not reach a question this one opens
        (box.querySelector<HTMLElement>('[data-close]') ?? box.closest<HTMLElement>('.sheet-back'))?.click();
      } else if (e.key === 'Tab') {
        const els = [...box.querySelectorAll<HTMLElement>(CONTROLS)].filter((x) => x.getClientRects().length);
        const at = document.activeElement;
        if (!els.length) e.preventDefault();
        else if (!box.contains(at) || at === (e.shiftKey ? els[0] : els.at(-1)) || (e.shiftKey && at === box)) {
          e.preventDefault();
          els.at(e.shiftKey ? -1 : 0)!.focus();
        }
      }
    };
    const seen = new MutationObserver(sync);
    seen.observe(document.body, { childList: true, subtree: true });
    sync();
    document.addEventListener('focusin', onFocus);
    window.addEventListener('keydown', onKey, true);
    return () => { seen.disconnect(); document.removeEventListener('focusin', onFocus); window.removeEventListener('keydown', onKey, true); };
  }, []);
  return null;
}
