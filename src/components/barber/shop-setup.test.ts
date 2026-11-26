import { describe, expect, it } from 'vitest';
import { setupProgress } from './shop-setup';

describe('shop setup progress', () => {
  const empty = { dismissed: false, photos: false, services: false, hours: false, breaks: false, team: false, profile: false };

  it('counts six optional tasks and hides when dismissed or complete', () => {
    expect(setupProgress(empty)).toEqual({ done: 0, total: 6, visible: true });
    expect(setupProgress({ ...empty, photos: true, services: true })).toEqual({ done: 2, total: 6, visible: true });
    expect(setupProgress({ ...empty, dismissed: true }).visible).toBe(false);
    expect(setupProgress({ dismissed: false, photos: true, services: true, hours: true, breaks: true, team: true, profile: true })).toEqual({ done: 6, total: 6, visible: false });
  });
});
