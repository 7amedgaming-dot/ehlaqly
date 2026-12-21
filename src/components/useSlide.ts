import { useLayoutEffect, useRef, type RefObject } from 'react';
import { usePrefs } from '@/lib/prefs-context';

/** iOS navigation curve: leaves fast, lands softly. */
const EASE = 'cubic-bezier(.32,.72,0,1)';

/** Which side the new page comes from, in pixels: forward from the end side, back from the start side (mirrored in RTL). */
export const slideFrom = (from: number, to: number, rtl: boolean, width: number) =>
  Math.round(Math.min(width * 0.22, 110) * (to < from ? -1 : 1) * (rtl ? -1 : 1));

/**
 * Glass only: when `page` changes, the content of `ref` slides in like an iPhone page.
 * `order` is the page's place (tab position, deeper pages after their tab), so going back slides back.
 */
export function useSlide(ref: RefObject<HTMLElement | null>, page: string, order: number, skip = '.desk-nav,.admin-tabs') {
  const { prefs } = usePrefs();
  const last = useRef({ page, order });
  useLayoutEffect(() => {
    const from = last.current;
    last.current = { page, order };
    const box = ref.current;
    if (!box?.animate || from.page === page || prefs.style !== 'glass' || prefs.motion === 'reduce'
      || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const x = slideFrom(from.order, order, document.documentElement.dir === 'rtl', box.clientWidth);
    for (const el of box.children) {
      if (el.matches(skip)) continue;
      // a transform would drag a fixed booking button along with the page, so that page only fades
      const move = el.querySelector('.book-sticky') ? {} : { transform: `translateX(${x}px)` };
      el.animate([{ opacity: 0, ...move }, { opacity: 1 }], { duration: 420, easing: EASE });
    }
  }, [ref, page, order, skip, prefs.style, prefs.motion]);
}
