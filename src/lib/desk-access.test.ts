import { describe, expect, it } from 'vitest';
import { FEATURE_ROWS, deskAllows, hasFeature } from './desk-access';

describe('desk access per kind of shop', () => {
  it('«محل بسيط» opens requests, numbers, home visits and the shop page only', () => {
    expect(deskAllows('simple', 3, 'requests')).toBe(true);
    expect(deskAllows('simple', 3, 'pos')).toBe(false);
    expect(deskAllows('simple', 3, 'queue')).toBe(false);
  });
  it('customizing is only for «محل كبير»', () => {
    expect(deskAllows('system', 2, 'custom')).toBe(false);
    expect(deskAllows('system', 1, 'custom')).toBe(true);
  });
  it('the comparison table follows the same rules', () => {
    const row = FEATURE_ROWS.find((r) => r.needs.includes('pos'))!;
    expect(hasFeature('simple', 3, row.needs)).toBe(false);
    expect(hasFeature('system', 2, row.needs)).toBe(true);
    expect(FEATURE_ROWS.length).toBeGreaterThanOrEqual(6);
  });
});
