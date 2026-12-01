export const REVIEW_STARS = [1, 2, 3, 4, 5] as const;
export type ReviewStars = typeof REVIEW_STARS[number];

/** One suggestion chip: the Arabic text is what is saved; English is only for showing it. */
export type Suggestion = { ar: string; en: string };
export type Suggestions = Record<ReviewStars, Suggestion[]>;

/**
 * The plan's initial suggestions (§23), used until the admin's list loads from `review_suggestions`.
 * The database is the source: the admin edits them there, and rate_visit keeps only the current ones.
 */
export const DEFAULT_SUGGESTIONS: Suggestions = {
  1: [{ ar: 'تجربة غير مرضية', en: 'An unsatisfying experience' }, { ar: 'المكان غير نظيف', en: 'The place was not clean' }, { ar: 'عدم احترام الموعد', en: 'The appointment time was not respected' }],
  2: [{ ar: 'انتظار طويل', en: 'A long wait' }, { ar: 'الخدمة تحتاج تحسينًا', en: 'The service needs improvement' }, { ar: 'الحلاقة لم تكن كما طلبت', en: 'The haircut was not what I asked for' }],
  3: [{ ar: 'الخدمة مقبولة', en: 'The service was acceptable' }, { ar: 'يحتاج تنظيمًا أفضل', en: 'Needs better organisation' }, { ar: 'التجربة متوسطة', en: 'An average experience' }],
  4: [{ ar: 'حلاقة جيدة جدًا', en: 'A very good haircut' }, { ar: 'تعامل محترم', en: 'Respectful service' }, { ar: 'مكان نظيف', en: 'A clean place' }],
  5: [{ ar: 'حلاقة ممتازة', en: 'An excellent haircut' }, { ar: 'احترافية عالية', en: 'Very professional' }, { ar: 'هكرر الزيارة', en: 'I will come back' }],
};

/** Rows of the `review_suggestions` table → suggestions per star (a star with no rows keeps the default). */
export function suggestionsFromRows(rows: { stars: number; pos: number; text_ar: string; text_en: string }[]): Suggestions {
  const out = { ...DEFAULT_SUGGESTIONS };
  for (const s of REVIEW_STARS) {
    const mine = rows.filter((r) => r.stars === s).sort((a, b) => a.pos - b.pos).map((r) => ({ ar: r.text_ar, en: r.text_en }));
    if (mine.length) out[s] = mine;
  }
  return out;
}

export type ReviewChoice = { stars: ReviewStars | 0; tags: string[] };

/** Changing the stars clears the chosen suggestions (they belong to the old stars). */
export function chooseStars(choice: ReviewChoice, stars: ReviewStars): ReviewChoice {
  return choice.stars === stars ? choice : { stars, tags: [] };
}

/** Select or unselect one of the current star's suggestions (several can be selected). */
export function toggleReviewTag(choice: ReviewChoice, tag: string, list: Suggestions = DEFAULT_SUGGESTIONS): ReviewChoice {
  if (!choice.stars || !list[choice.stars].some((s) => s.ar === tag)) return choice;
  return { ...choice, tags: choice.tags.includes(tag) ? choice.tags.filter((x) => x !== tag) : [...choice.tags, tag] };
}

export type ReviewSort = 'new' | 'high' | 'low';
