import { describe, expect, it } from 'vitest';
import { slideFrom } from './useSlide';

describe('page slide direction', () => {
  it('comes from the end side going forward and the start side going back, mirrored in Arabic', () => {
    expect(slideFrom(0, 1, false, 390)).toBe(86);
    expect(slideFrom(1, 0, false, 390)).toBe(-86);
    expect(slideFrom(0, 1, true, 390)).toBe(-86);
    expect(slideFrom(1, 0, true, 390)).toBe(86);
    expect(slideFrom(0, 1, false, 1400)).toBe(110);
  });
});
