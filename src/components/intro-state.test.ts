import { expect, it } from 'vitest';
import { canSkipIntro, introEndsOnLanding } from './intro-state';

it('shows skip only during playback', () => {
  expect(['in', 'up', 'out', 'gone'].map((p) => canSkipIntro(p as Parameters<typeof canSkipIntro>[0]))).toEqual([true, false, false, false]);
});

it('ends on the landing page on the website, on its buttons in the app', () => {
  expect(introEndsOnLanding(false)).toBe(true);
  expect(introEndsOnLanding(true)).toBe(false);
});
