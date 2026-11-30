export const REVIEW_TAGS = {
  1: ['الخدمة ما اتعملتش زي ما طلبت', 'الاستقبال كان سيئ', 'دفعت سعر مختلف عن اللي ظهر لي'],
  2: ['استنيت أكتر من المتوقع', 'الحلاقة كانت محتاجة تعديل', 'نظافة الأدوات محتاجة تتحسن'],
  3: ['الحلاقة مقبولة وفيها تفاصيل تتحسن', 'التعامل كويس والميعاد اتأخر شوية', 'التجربة كانت عادية'],
  4: ['الحلاقة قريبة جدًا من اللي طلبت', 'الدور اتحرك بسرعة', 'المحل نضيف والتعامل كويس'],
  5: ['النتيجة بالظبط زي ما طلبت', 'دخلت في ميعادي من غير انتظار', 'تجربة ممتازة وهحجز تاني'],
} as const;

export const REVIEW_STARS = [1, 2, 3, 4, 5] as const;
export type ReviewStars = typeof REVIEW_STARS[number];

export type ReviewChoice = { stars: ReviewStars | 0; tags: string[] };

export function chooseStars(choice: ReviewChoice, stars: ReviewStars): ReviewChoice {
  return choice.stars === stars ? choice : { stars, tags: [] };
}

export function toggleReviewTag(choice: ReviewChoice, tag: string): ReviewChoice {
  if (!choice.stars || !REVIEW_TAGS[choice.stars].some((suggestion) => suggestion === tag)) return choice;
  return { ...choice, tags: choice.tags.includes(tag) ? choice.tags.filter((x) => x !== tag) : [...choice.tags, tag] };
}
