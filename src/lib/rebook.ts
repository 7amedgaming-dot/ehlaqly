import { MAX_PEOPLE } from '@/lib/catalog';

/**
 * «احجز تاني»: the shop page opens with the same people and services as an old booking.
 * Only the choice travels in the link (`?again=hair.beard~kids`); prices and lengths always come
 * from the shop's current list, so a re-booking is at today's prices.
 */
export function againParam(services: string[][]): string {
  return services.slice(0, MAX_PEOPLE).map((m) => m.filter((k) => /^[a-z0-9_]{1,40}$/.test(k)).join('.')).join('~');
}

export function rebookLink(slug: string, services: string[][]): string {
  const again = againParam(services);
  return `/s/${slug}${again.replace(/~/g, '') ? `?again=${encodeURIComponent(again)}` : ''}#book`;
}

/** The people and services from `?again=`, keeping only services the shop still offers. Null = nothing usable. */
export function parseAgain(raw: string | null | undefined, offered: Iterable<string>): string[][] | null {
  if (!raw) return null;
  const ok = new Set(offered);
  const people = raw.split('~').slice(0, MAX_PEOPLE).map((p) => [...new Set(p.split('.').filter((k) => ok.has(k)))]);
  return people.length && people.some((m) => m.length) ? people : null;
}
