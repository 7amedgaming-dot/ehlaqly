import { MAX_PEOPLE } from '@/lib/catalog';

/** A service the shop added has the key «c8700542b:تحديد»: the part before the colon is unique and is what travels. */
const short = (key: string) => key.split(':')[0];

/**
 * «احجز تاني»: the shop page opens with the same people and services as an old booking.
 * Only the choice travels in the link (`?again=hair.beard~kids`); prices and lengths always come
 * from the shop's current list, so a re-booking is at today's prices.
 */
export function againParam(services: string[][]): string {
  return services.slice(0, MAX_PEOPLE).map((m) => m.map(short).filter((k) => /^[a-z0-9_]{1,40}$/.test(k)).join('.')).join('~');
}

export function rebookLink(slug: string, services: string[][]): string {
  const again = againParam(services);
  return `/s/${slug}${again.replace(/~/g, '') ? `?again=${encodeURIComponent(again)}` : ''}#book`;
}

/** The people and services from `?again=`, keeping only services the shop still offers. Null = nothing usable. */
export function parseAgain(raw: string | null | undefined, offered: Iterable<string>): string[][] | null {
  if (!raw) return null;
  const ok = new Map([...offered].map((k) => [short(k), k]));
  const people = raw.split('~').slice(0, MAX_PEOPLE).map((p) => [...new Set(p.split('.').flatMap((k) => ok.get(k) ?? []))]);
  return people.length && people.some((m) => m.length) ? people : null;
}

type Visit = { slug: string; shop: string; tab: string; barber?: string | null; barber_id?: string | null; finished_at?: string | null; services: string[][] };

/**
 * Decision 85 «حلاقي المعتاد»: the barber the customer finished most visits with (ties: the latest visit).
 * Null when no finished visit names a barber.
 */
export function usualBarber<T extends Visit>(visits: T[]): (T & { visits: number }) | null {
  const seen = new Map<string, { last: T; n: number }>();
  for (const v of visits) {
    if (v.tab !== 'completed' || !v.barber_id || !v.barber) continue;
    const key = v.slug + '/' + v.barber_id;
    const cur = seen.get(key);
    if (!cur) seen.set(key, { last: v, n: 1 });
    else {
      cur.n += 1;
      if ((v.finished_at ?? '') > (cur.last.finished_at ?? '')) cur.last = v;
    }
  }
  let best: { last: T; n: number } | null = null;
  for (const x of seen.values()) {
    if (!best || x.n > best.n || (x.n === best.n && (x.last.finished_at ?? '') > (best.last.finished_at ?? ''))) best = x;
  }
  return best ? { ...best.last, visits: best.n } : null;
}

/** The shop page with the usual barber chosen and the same services as that visit. */
export function usualLink(slug: string, barberId: string, services: string[][]): string {
  const link = rebookLink(slug, services);
  const [path, hash] = link.split('#');
  return `${path}${path.includes('?') ? '&' : '?'}barber=${encodeURIComponent(barberId)}#${hash}`;
}
