import { describe, expect, it } from 'vitest';
import { canReach, cleanStep } from './booking-steps';

describe('booking in 3 steps (decision 65)', () => {
  it('keeps a valid step and starts anything else at 1', () => {
    expect([cleanStep(2), cleanStep(3), cleanStep(4), cleanStep('3'), cleanStep(undefined)]).toEqual([2, 3, 1, 1, 1]);
  });
  it('opens the confirm step only for «now» or a free hour', () => {
    expect(canReach(2, { when: 'later', slotOk: false })).toBe(true);
    expect(canReach(3, { when: 'later', slotOk: false })).toBe(false);
    expect(canReach(3, { when: 'later', slotOk: true })).toBe(true);
    expect(canReach(3, { when: 'now', slotOk: false })).toBe(true);
  });
});
