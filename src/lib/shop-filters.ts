import { uiLocale } from '@/lib/i18n';
import { matchesSearch } from '@/lib/search-text';

/** The fields of a nearby shop the customer's search and filters look at. */
export type FilterableShop = {
  // distanceKm null: the customer has no location
  name: string; area: string; distanceKm: number | null; everywhere?: boolean; isOpen: boolean; freeChairs: number;
  minPrice: number | null; rating: number | null; featuredOrder?: number | null; services?: string[]; serviceNames?: string[];
};

export type Sort = 'near' | 'top' | 'cheap' | 'chairs' | 'featured';
export type ShopFilters = {
  q: string;                 // shop name, area or service
  sort: Sort;
  openNow: boolean;
  freeChair: boolean;
  maxKm: number | null;      // null = the whole search radius
  maxPrice: number | null;   // the shop's cheapest service costs at most this
  minRating: number | null;  // 3, 4, 4.5 …; shops without ratings are left out when set
  service: string | null;    // a service key the shop must offer
};

export const NO_FILTERS: ShopFilters = { q: '', sort: 'near', openNow: false, freeChair: false, maxKm: null, maxPrice: null, minRating: null, service: null };
export const DISTANCE_STEPS = [1, 2, 5, 10];
export const PRICE_STEPS = [50, 100, 150, 200, 300];
export const RATING_STEPS = [3, 4, 4.5];

/** How many filters (not the search text or the sort) are on: for the «الفلاتر (2)» label. */
export function activeFilterCount(f: ShopFilters): number {
  return [f.openNow, f.freeChair, f.maxKm != null, f.maxPrice != null, f.minRating != null, f.service != null].filter(Boolean).length;
}

/**
 * Search and filter the nearby list. Open-now and rating come from the caller (Google's when linked, else احلقلي's).
 * «everywhere» test shops stay first, as in the database order; the rest keep nearest-first unless another sort is chosen.
 */
const km = (s: { distanceKm: number | null }) => s.distanceKm ?? Infinity;

export function filterShops<S extends FilterableShop>(list: S[], f: ShopFilters, view: { open: (s: S) => boolean; rating: (s: S) => number | null }): S[] {
  const out = list.filter((s) => {
    if (f.q.trim() && !matchesSearch([s.name, s.area, ...(s.serviceNames ?? [])].join(' '), f.q)) return false;
    if (f.openNow && !view.open(s)) return false;
    if (f.freeChair && !(s.isOpen && s.freeChairs > 0)) return false;
    if (f.maxKm != null && !s.everywhere && km(s) > f.maxKm) return false;
    if (f.maxPrice != null && (s.minPrice == null || s.minPrice > f.maxPrice)) return false;
    if (f.minRating != null && (view.rating(s) ?? 0) < f.minRating) return false;
    if (f.service && !(s.services ?? []).includes(f.service)) return false;
    return true;
  });
  const first = (a: S, b: S) => Number(!!b.everywhere) - Number(!!a.everywhere);
  const value = (s: S): number | null => {
    switch (f.sort) {
      case 'top': return view.rating(s);
      case 'cheap': return s.minPrice;
      case 'chairs': return view.open(s) ? s.freeChairs : 0;
      case 'featured': return s.featuredOrder ?? null;
      default: return s.distanceKm;   // null without a location: the database order stays
    }
  };
  return out.sort((a, b) => {
    const pinned = first(a, b);
    if (pinned) return pinned;
    const av = value(a), bv = value(b);
    if (av == null || bv == null) return Number(av == null) - Number(bv == null) || (a.distanceKm == null || b.distanceKm == null ? 0 : km(a) - km(b));
    return (av - bv) || km(a) - km(b);
  });
}

/** «بيفتح النهارده 10 ص» / «بيفتح بكرة 10 ص» / «بيفتح السبت 10 ص», in Cairo time. */
export function opensLabel(iso: string | null | undefined, now: Date = new Date(), lang: 'ar' | 'en' = 'ar'): string | null {
  if (!iso) return null;
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return null;
  const day = (d: Date) => d.toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
  const diff = Math.round((Date.parse(day(at)) - Date.parse(day(now))) / 86400000);
  const locale = lang === 'en' ? 'en-GB' : 'ar-EG';
  const time = at.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit', timeZone: 'Africa/Cairo' });
  if (lang === 'en') {
    const when = diff <= 0 ? 'today' : diff === 1 ? 'tomorrow' : at.toLocaleDateString('en-GB', { weekday: 'long', timeZone: 'Africa/Cairo' });
    return `Opens ${when} at ${time}`;
  }
  const when = diff <= 0 ? 'النهارده' : diff === 1 ? 'بكرة' : at.toLocaleDateString(uiLocale(), { weekday: 'long', timeZone: 'Africa/Cairo' });
  return `بيفتح ${when} الساعة ${time}`;
}

/**
 * The shop for the big «أقرب حلاق ليك» card on the customer home (decision 80): the nearest open shop, else the
 * nearest one. «everywhere» test shops come after real nearby shops. Without a distance (no location) there is no
 * «nearest» (Location 2.0: never call a shop near without a real location).
 */
export function nearestShop<S extends FilterableShop>(list: S[]): S | null {
  const byDist = list.filter((s) => s.distanceKm != null || s.everywhere).sort((a, b) => Number(!!a.everywhere) - Number(!!b.everywhere) || km(a) - km(b));
  return byDist.find((x) => x.isOpen) ?? byDist[0] ?? null;
}

/** Straight-line distance in km, rounded to 2 decimals (the shop page's «على بعد …» when the area is set). */
export function kmBetween(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad, dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * 6371 * Math.asin(Math.min(1, Math.sqrt(h))) * 100) / 100;
}

/** Day of the week in Cairo (0 = Sunday), the same numbering as shop_hours. */
export function cairoDow(now: Date): number {
  const name = new Intl.DateTimeFormat('en-US', { weekday: 'short', timeZone: 'Africa/Cairo' }).format(now);
  return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(name);
}
