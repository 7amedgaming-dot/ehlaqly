import { describe, expect, it } from 'vitest';
import { code128, code128Bars } from './code128';

describe('code128', () => {
  it('encodes "Hi" with start B, the right check symbol and stop', () => {
    const w = code128('Hi')!;
    // start B (211214) · H=40 (231113) · i=73 (142112) · check (104 + 40 + 2·73) % 103 = 84 (124112) · stop (2331112)
    expect(w.join('')).toBe('211214' + '231113' + '142112' + '124112' + '2331112');
    // every symbol is 11 modules wide, the stop 13
    expect(w.reduce((a, b) => a + b, 0)).toBe(11 * 4 + 13);
  });
  it('refuses empty, too long and non-ASCII text', () => {
    expect(code128('')).toBeNull();
    expect(code128('x'.repeat(49))).toBeNull();
    expect(code128('شامبو')).toBeNull();
  });
  it('draws bars inside quiet zones', () => {
    const b = code128Bars('6221234567890')!;
    expect(b.width).toBe(10 + 11 * 15 + 13 + 10);
    expect(b.d.startsWith('M10 0h')).toBe(true);
  });
});
