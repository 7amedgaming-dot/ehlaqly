import { matchesSearch } from './search-text';

/**
 * The person's own order of the «المزيد» list (master plan R8.1), kept in prefs.more.
 * Keys the order does not know (a section added later, or one this plan just unlocked) keep their
 * default place after the ordered ones; keys the plan does not show are ignored.
 */
export function orderMore<T extends { k: string }>(items: T[], order: string[]): T[] {
  const at = (k: string) => { const i = order.indexOf(k); return i < 0 ? Infinity : i; };
  return items.map((x, i) => ({ x, i })).sort((a, b) => at(a.x.k) - at(b.x.k) || a.i - b.i).map((p) => p.x);
}

/** Moves one key a step up (-1) or down (+1) in the list as shown, and returns the new full order. */
export function moveMore(shown: string[], k: string, dir: -1 | 1): string[] {
  const list = [...shown];
  const i = list.indexOf(k); const j = i + dir;
  if (i < 0 || j < 0 || j >= list.length) return list;
  [list[i], list[j]] = [list[j], list[i]];
  return list;
}

/** The search box: matches the shown label (Arabic or English) and the key. */
export const findMore = <T extends { k: string }>(items: T[], q: string, label: (x: T) => string) =>
  q.trim() ? items.filter((x) => matchesSearch(`${label(x)} ${x.k}`, q)) : items;
