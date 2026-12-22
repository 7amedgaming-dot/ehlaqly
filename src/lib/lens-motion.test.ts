import { describe, expect, it } from 'vitest';
import { TRIP_MS, edgesAt, lensTransform, restAt, tripFrames } from './lens-motion';

const times = Array.from({ length: 101 }, (_, i) => (i / 100) * TRIP_MS);

describe('nav lens motion', () => {
  it('starts where it was and ends exactly on the tab', () => {
    expect(edgesAt(restAt(2), 0, 3, 0)).toEqual(restAt(2));
    expect(edgesAt(restAt(2), 0, 3, TRIP_MS)).toEqual(restAt(0));
  });

  it('stretches on the way, more for a longer trip', () => {
    const longest = (to: number) => Math.max(...times.map((ms) => { const e = edgesAt(restAt(0), to, 3, ms); return e.hi - e.lo; }));
    expect(longest(1)).toBeGreaterThan(1.25);
    expect(longest(2)).toBeGreaterThan(longest(1));
    expect(longest(2)).toBeLessThan(2);
  });

  it('stays inside the bar and never jumps, in both directions', () => {
    for (const [from, to] of [[0, 1], [1, 0], [0, 2], [2, 0], [1, 2]]) {
      let before = edgesAt(restAt(from), to, 3, 0);
      for (const ms of times) {
        const e = edgesAt(restAt(from), to, 3, ms);
        expect(e.lo).toBeGreaterThanOrEqual(0);
        expect(e.hi).toBeLessThanOrEqual(3);
        expect(Math.abs(e.lo - before.lo)).toBeLessThan(0.2);
        expect(Math.abs(e.hi - before.hi)).toBeLessThan(0.2);
        before = e;
      }
    }
  });

  it('mirrors in RTL and rests on the tab', () => {
    expect(lensTransform(restAt(1), 100, false)).toBe('translateX(100.00px) scale(1.0000, 1.0000)');
    expect(lensTransform(restAt(1), 100, true)).toBe('translateX(-100.00px) scale(1.0000, 1.0000)');
    const frames = tripFrames(restAt(0), 2, 3, 100, true);
    expect(frames[0].transform).toContain('translateX(0.00px)');
    expect(frames[frames.length - 1].transform).toBe('translateX(-200.00px) scale(1.0000, 1.0000)');
  });
});