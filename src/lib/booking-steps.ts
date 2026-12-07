/**
 * Booking in 3 steps (Ehlaqly 2.0 decision 65): 1 services (people, services, style, barber; all optional),
 * 2 time (now or a day and an hour), 3 confirm (review, name and phone, send). The step is kept with the draft,
 * so a reload or a sign-in comes back to the same place with every choice.
 */
export type BookStep = 1 | 2 | 3;
export const BOOK_STEPS: { n: BookStep; label: string }[] = [
  { n: 1, label: 'الخدمات' }, { n: 2, label: 'الميعاد' }, { n: 3, label: 'التأكيد' },
];

/** A kept or received value → a valid step (anything else starts at 1). */
export const cleanStep = (v: unknown): BookStep => (v === 2 || v === 3 ? v : 1);

/** Steps 1 and 2 are always open; confirming needs «now» or a free hour picked. */
export function canReach(target: BookStep, s: { when: 'now' | 'later'; slotOk: boolean }): boolean {
  return target < 3 || s.when === 'now' || s.slotOk;
}
