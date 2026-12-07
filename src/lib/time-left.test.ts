import { describe, expect, it } from 'vitest';
import { timeLeft } from './time-left';

describe('timeLeft', () => {
  const now = Date.parse('2026-12-07T10:00:00Z');
  it('splits into days and whole hours', () => {
    expect(timeLeft('2026-12-09T15:30:00Z', now)).toEqual({ d: 2, h: 5 });
    expect(timeLeft('2026-12-07T10:59:00Z', now)).toEqual({ d: 0, h: 0 });
  });
  it('never goes below zero', () => {
    expect(timeLeft('2026-12-01T00:00:00Z', now)).toEqual({ d: 0, h: 0 });
  });
});
