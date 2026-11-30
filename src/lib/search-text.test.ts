import { describe, expect, it } from 'vitest';
import { matchesSearch } from './search-text';

describe('shop and area search', () => {
  it('matches common Arabic spelling variants and repeated whitespace', () => {
    expect(matchesSearch('إسكندرية · سموحة', 'اسكندريه  سموحه')).toBe(true);
    expect(matchesSearch('مَدينَة نَصر', 'مدينة نصر')).toBe(true);
  });

  it('accepts case-insensitive Latin shop names and requires each query word', () => {
    expect(matchesSearch('E&M Barbershop', 'e&m barber')).toBe(true);
    expect(matchesSearch('E&M Barbershop', 'e&m غيتار')).toBe(false);
    expect(matchesSearch('المعادي', '')).toBe(true);
  });
});
