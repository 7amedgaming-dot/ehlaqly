import { NextRequest } from 'next/server';
import { allow, clientIp } from '@/lib/server/otp';

/**
 * Nearby barbers for the customer's home page (Location System 2.0: shops_search).
 * - With lat/lng: only shops inside the circle (1, 3, 5, 10 or 20 km), nearest first, each with its distance.
 *   Without: no distance at all; filter by governorate / city instead. q = name, district, governorate, city, service.
 *   Pages of 20 (offset). Shops whose place is unverified-bad are left out by the database.
 * - Which shops: احلقلي shops only (verified, on a trial or a valid plan). Membership,
 *   services, prices, queue and booking come from احلقلي.
 * - Google Places adds the photo, rating, address and open-now for shops linked to their own place.
 *   Google data is fetched for each request and not stored. The key stays on the server.
 * - If Google fails, shops still show with احلقلي's own data, and `google` says why. No made-up shops.
 */

type DbShop = {
  id: string; slug: string; shop_code?: number; name: string; area: string; lat: number; lng: number; distance_km: number | null;
  gov_name?: string | null; city_name?: string | null;
  rating_avg: number; rating_count: number; is_open: boolean; queue_len: number; free_chairs: number; chairs: number;
  photo: string | null; offer: string | null; hours: string; min_price: number | null; google_place_id: string | null; everywhere: boolean; badge?: boolean;
  services?: string[]; service_names?: string[]; featured?: boolean; featured_order?: number | null; opens_at?: string | null;
};
type GooglePlace = {
  formattedAddress?: string; rating?: number; userRatingCount?: number; googleMapsUri?: string;
  regularOpeningHours?: { openNow?: boolean };
  photos?: { name?: string; authorAttributions?: { displayName?: string; uri?: string }[] }[];
};
type GoogleState = 'ok' | 'off' | 'denied' | 'failed';

const DETAILS_FIELDS = 'id,formattedAddress,rating,userRatingCount,googleMapsUri,regularOpeningHours.openNow,photos';

async function googleDetails(placeId: string, key: string): Promise<{ place?: GooglePlace; status: number }> {
  const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(placeId)}?languageCode=ar&regionCode=EG`, {
    headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': DETAILS_FIELDS },
    cache: 'no-store',
    signal: AbortSignal.timeout(2500),
  });
  if (!res.ok) return { status: res.status };
  return { place: (await res.json()) as GooglePlace, status: 200 };
}

export async function GET(req: NextRequest) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anon) return Response.json({ error: 'SEARCH_UNAVAILABLE' }, { status: 503 });
  // each search can call Google once per shop: cap it per visitor
  if (!(await allow('nearby:' + clientIp(req.headers), 60, 40, true))) return Response.json({ error: 'RATE_LIMITED' }, { status: 429 });

  const sp = req.nextUrl.searchParams;
  const rawLat = sp.get('lat'), rawLng = sp.get('lng');
  const located = !!rawLat && !!rawLng;
  const lat = located ? Number(rawLat) : null;
  const lng = located ? Number(rawLng) : null;
  if (located && (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat!) > 90 || Math.abs(lng!) > 180)) {
    return Response.json({ error: 'INVALID_LOCATION' }, { status: 400 });
  }
  const radius = Math.max(1, Math.min(20, Number(sp.get('radius') ?? 5) || 5));
  const text = (k: string, max: number) => (sp.get(k) || '').trim().slice(0, max) || null;
  const city = Number(sp.get('city')) || null;
  const offset = Math.max(0, Math.min(2000, Number(sp.get('offset')) || 0));

  // 1. احلقلي shops (the database decides who is listed and bookable).
  const search = () => fetch(`${url}/rest/v1/rpc/shops_search`, {
    method: 'POST',
    headers: { apikey: anon, Authorization: `Bearer ${anon}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_lat: lat, p_lng: lng, p_radius_km: radius, p_q: text('q', 60), p_governorate: text('gov', 20),
                           p_city: city, p_service: text('service', 30), p_limit: 20, p_offset: offset }),
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  let db = await search();
  // the shared database stalls now and then (visitors have a 3-second limit there): it only reads, so ask once more
  if (!db || db.status >= 500) db = await search();
  if (!db || !db.ok) {
    console.error('shops_search failed:', db?.status ?? 'network');
    return Response.json({ error: 'SEARCH_FAILED' }, { status: 502 });
  }
  const found = (await db.json()) as { located: boolean; radius: number | null; total: number; offset: number; shops: DbShop[] };
  const shops = found.shops;

  // 2. Google details for linked shops (only when a key is set; off today: Location 2.0 uses no Google API).
  const key = process.env.GOOGLE_MAPS_API_KEY;
  let google: GoogleState = key ? 'ok' : 'off';
  const details = new Map<string, GooglePlace>();
  const linked = shops.filter((s) => s.google_place_id).slice(0, 20);
  if (key && linked.length) {
    const results = await Promise.all(linked.map((s) => googleDetails(s.google_place_id!, key).catch(() => ({ status: 0 }) as { place?: GooglePlace; status: number })));
    results.forEach((r, i) => { if (r.place) details.set(linked[i].id, r.place); });
    const bad = results.find((r) => !r.place);
    if (bad) {
      google = bad.status === 403 || bad.status === 401 ? 'denied' : 'failed';
      // Status only: never the key or the request URL.
      console.error('Google Place Details failed:', bad.status);
    }
  }

  return Response.json({
    google,
    located: found.located,
    radius: found.radius ?? radius,
    total: found.total,
    offset: found.offset,
    shops: shops.map((s) => {
      const g = details.get(s.id);
      const photo = g?.photos?.[0];
      return {
        id: s.id, slug: s.slug, code: s.shop_code ?? null, name: s.name, area: s.area, lat: s.lat, lng: s.lng, distanceKm: s.distance_km ?? null,
        govName: s.gov_name ?? null, cityName: s.city_name ?? null,
        placeId: s.google_place_id, isOpen: s.is_open, queueLen: s.queue_len, freeChairs: s.free_chairs, chairs: s.chairs,
        offer: s.offer, hours: s.hours, minPrice: s.min_price, photo: s.photo, everywhere: !!s.everywhere, badge: !!s.badge,
        services: s.services ?? [], serviceNames: s.service_names ?? [], featured: !!s.featured,
        featuredOrder: s.featured ? s.featured_order ?? 100 : null, opensAt: s.opens_at ?? null,
        rating: s.rating_count ? Number(s.rating_avg) : null, ratingCount: s.rating_count,
        google: g ? {
          address: g.formattedAddress ?? null,
          rating: g.rating ?? null,
          ratingCount: g.userRatingCount ?? 0,
          mapsUrl: g.googleMapsUri ?? null,
          openNow: g.regularOpeningHours?.openNow ?? null,
          photoName: photo?.name ?? null,
          photoAuthor: photo?.authorAttributions?.[0] ? { name: photo.authorAttributions[0].displayName ?? '', uri: photo.authorAttributions[0].uri ?? null } : null,
        } : null,
      };
    }),
  }, { headers: { 'Cache-Control': 'no-store' } });
}
