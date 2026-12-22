/**
 * The nav lens as a drop of liquid: two edges on their own springs. The edge facing the target runs ahead,
 * the other one follows, so the lens stretches while it travels and settles as the second edge arrives.
 * Positions are in tabs: a lens resting on tab 1 has the edges 1 and 2.
 */
export type Edges = { lo: number; hi: number };

/** Full length of one trip, in ms. The eye sees most of it in the first 600. */
export const TRIP_MS = 1000;
const FRAMES = 50;

export const restAt = (tab: number): Edges => ({ lo: tab, hi: tab + 1 });

/** Damped spring from 0 to 1, starting at rest; `s` in seconds. */
function spring(s: number, speed: number, damping: number) {
  const wd = speed * Math.sqrt(1 - damping * damping);
  return 1 - Math.exp(-damping * speed * s) * (Math.cos(wd * s) + (damping * speed / wd) * Math.sin(wd * s));
}

/** The lens `ms` into a trip. It never leaves the bar: at the first and last tab it presses against the end. */
export function edgesAt(from: Edges, to: number, count: number, ms: number): Edges {
  if (ms >= TRIP_MS) return restAt(to);
  const s = Math.max(0, ms) / 1000;
  const ahead = spring(s, 15, 0.85), behind = spring(s, 7.5, 0.68);
  const forward = to + 0.5 >= (from.lo + from.hi) / 2;
  const lo = from.lo + (to - from.lo) * (forward ? behind : ahead);
  const hi = from.hi + (to + 1 - from.hi) * (forward ? ahead : behind);
  return { lo: Math.max(0, lo), hi: Math.min(count, hi) };
}

/** One transform for place and shape together, so a browser can never show one without the other. */
export function lensTransform({ lo, hi }: Edges, width: number, rtl: boolean) {
  const long = hi - lo;
  const x = ((lo + hi) / 2 - 0.5) * width * (rtl ? -1 : 1);
  const flat = Math.min(1.03, Math.max(0.86, 1 - 0.16 * (long - 1)));
  return `translateX(${x.toFixed(2)}px) scale(${long.toFixed(4)}, ${flat.toFixed(4)})`;
}

export function tripFrames(from: Edges, to: number, count: number, width: number, rtl: boolean) {
  return Array.from({ length: FRAMES + 1 }, (_, i) =>
    ({ transform: lensTransform(edgesAt(from, to, count, (i / FRAMES) * TRIP_MS), width, rtl) }));
}