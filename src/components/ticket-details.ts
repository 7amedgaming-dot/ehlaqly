import { SITE } from '@/lib/site';

export function ticketUrl(id: string) {
  return `${SITE}/r/${encodeURIComponent(id)}`;
}

export function ticketMap(lat: number | null, lng: number | null) {
  if (lat === null || lng === null || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  return `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: `${lat},${lng}` })}`;
}

export function ticketCustomerName(name: string, people: number) {
  return people > 1 ? name.replace(/ · فرد [0-9٠-٩]+$/, '') : name;
}
