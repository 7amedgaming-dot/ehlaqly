import { describe, expect, it } from 'vitest';
import { hasEnglish } from '../lib/i18n';
import { chooseStars, REVIEW_STARS, REVIEW_TAGS, toggleReviewTag } from './visit-review';

describe('visit review suggestions', () => {
  it('gives each rating its own localized suggestions', () => {
    const tags = REVIEW_STARS.flatMap((stars) => [...REVIEW_TAGS[stars]]);
    expect(new Set(tags).size).toBe(tags.length);
    expect(tags.every(hasEnglish)).toBe(true);
  });

  it('clears selected suggestions when the stars change', () => {
    const tag = REVIEW_TAGS[1][0];
    const one = toggleReviewTag({ stars: 1, tags: [] }, tag);
    expect(chooseStars(one, 1)).toEqual({ stars: 1, tags: [tag] });
    const five = chooseStars(one, 5);
    expect(toggleReviewTag(five, tag)).toEqual({ stars: 5, tags: [] });
  });

  it('lets customers select or deselect a valid suggestion', () => {
    const tag = REVIEW_TAGS[3][0];
    const selected = toggleReviewTag({ stars: 3, tags: [] }, tag);
    expect(selected.tags).toEqual([tag]);
    expect(toggleReviewTag(selected, tag).tags).toEqual([]);
  });
});
