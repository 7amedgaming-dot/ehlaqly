import { describe, expect, it } from 'vitest';
import { chooseStars, DEFAULT_SUGGESTIONS, REVIEW_STARS, suggestionsFromRows, toggleReviewTag } from './visit-review';

describe('visit review suggestions', () => {
  it('gives each rating three different suggestions in Arabic and English (the plan §23)', () => {
    for (const s of REVIEW_STARS) {
      expect(DEFAULT_SUGGESTIONS[s]).toHaveLength(3);
      expect(DEFAULT_SUGGESTIONS[s].every((x) => x.ar && x.en)).toBe(true);
    }
    const all = REVIEW_STARS.flatMap((s) => DEFAULT_SUGGESTIONS[s].map((x) => x.ar));
    expect(new Set(all).size).toBe(all.length);
  });

  it('clears selected suggestions when the stars change', () => {
    const tag = DEFAULT_SUGGESTIONS[1][0].ar;
    const one = toggleReviewTag({ stars: 1, tags: [] }, tag);
    expect(chooseStars(one, 1)).toEqual({ stars: 1, tags: [tag] });
    const five = chooseStars(one, 5);
    expect(toggleReviewTag(five, tag)).toEqual({ stars: 5, tags: [] });
  });

  it('lets customers select several suggestions and unselect them', () => {
    const [a, b] = DEFAULT_SUGGESTIONS[3].map((x) => x.ar);
    const both = toggleReviewTag(toggleReviewTag({ stars: 3, tags: [] }, a), b);
    expect(both.tags).toEqual([a, b]);
    expect(toggleReviewTag(both, a).tags).toEqual([b]);
  });

  it('uses the admin list from the database, in order, and keeps the default for a star with no rows', () => {
    const list = suggestionsFromRows([
      { stars: 5, pos: 2, text_ar: 'ب', text_en: 'B' }, { stars: 5, pos: 1, text_ar: 'أ', text_en: 'A' }, { stars: 5, pos: 3, text_ar: 'ج', text_en: 'C' },
    ]);
    expect(list[5].map((x) => x.ar)).toEqual(['أ', 'ب', 'ج']);
    expect(list[1]).toEqual(DEFAULT_SUGGESTIONS[1]);
    expect(toggleReviewTag({ stars: 5, tags: [] }, 'أ', list).tags).toEqual(['أ']);
    expect(toggleReviewTag({ stars: 5, tags: [] }, DEFAULT_SUGGESTIONS[5][0].ar, list).tags).toEqual([]);
  });
});
