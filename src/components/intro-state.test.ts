import { expect, it } from 'vitest';
import { canSkipIntro } from './intro-state';

it('shows skip only during playback', () => {
  expect([canSkipIntro('in'), canSkipIntro('out'), canSkipIntro('gone')]).toEqual([true, false, false]);
});
