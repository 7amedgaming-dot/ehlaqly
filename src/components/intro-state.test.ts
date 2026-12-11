import { expect, it } from 'vitest';
import { canSkipIntro, shouldPlayIntro } from './intro-state';

it('shows skip only during playback', () => {
  expect([canSkipIntro('in'), canSkipIntro('out'), canSkipIntro('gone')]).toEqual([true, false, false]);
});

it('skips repeated opens and respects reduced motion', () => {
  expect(shouldPlayIntro(false, false)).toBe(true);
  expect(shouldPlayIntro(true, false)).toBe(false);
  expect(shouldPlayIntro(false, true)).toBe(false);
});
