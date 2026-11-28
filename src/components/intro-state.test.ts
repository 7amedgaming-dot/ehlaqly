import { expect, it } from 'vitest';
import { canSkipIntro } from './intro-state';

it('shows skip only during playback', () => {
  expect(['in', 'up', 'out', 'gone'].map((p) => canSkipIntro(p as Parameters<typeof canSkipIntro>[0]))).toEqual([true, false, false, false]);
});
