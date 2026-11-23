import { NextRequest } from 'next/server';
import { allow, clientIp } from '@/lib/server/otp';

/**
 * Google details for one shop's own linked place (shop page): address, rating, open now, weekly
 * hours, up to 6 photos (served through /api/places/photo). Fetched per view, not stored. The key
 * stays on the server; on failure the page simply shows احلقلي's own data.
 */
const FIELDS = 'formattedAddress,rating,userRatingCount,googleMapsUri,regularOpeningHours.openNow,regularOpeningHours.weekdayDescriptions,photos';

export async function GET(req: NextRequest) {
  const id = req.nextUrl.searchParams.get('id') ?? '';
  if (!/^[A-Za-z0-9_-]{10,300}$/.test(id)) return Response.json({ google: 'failed' }, { status: 400 });
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key) return Response.json({ google: 'off' });
  // every call is billed by Google: cap it per visitor (refused if the limit can't be checked)
  if (!(await allow('gplace:' + clientIp(req.headers), 600, 60))) return Response.json({ google: 'failed' }, { status: 429 });
  const res = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(id)}?languageCode=ar&regionCode=EG`, {
    headers: { 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': FIELDS }, cache: 'no-store',
  }).catch(() => null);
  if (!res || !res.ok) {
    console.error('Google Place Details failed:', res?.status ?? 'network');
    return Response.json({ google: res && (res.status === 403 || res.status === 401) ? 'denied' : 'failed' });
  }
  const p = (await res.json()) as {
    formattedAddress?: string; rating?: number; userRatingCount?: number; googleMapsUri?: string;
    regularOpeningHours?: { openNow?: boolean; weekdayDescriptions?: string[] };
    photos?: { name?: string; authorAttributions?: { displayName?: string; uri?: string }[] }[];
  };
  return Response.json({
    google: 'ok',
    address: p.formattedAddress ?? null,
    rating: p.rating ?? null,
    ratingCount: p.userRatingCount ?? 0,
    mapsUrl: p.googleMapsUri ?? null,
    openNow: p.regularOpeningHours?.openNow ?? null,
    week: p.regularOpeningHours?.weekdayDescriptions ?? [],
    photos: (p.photos ?? []).slice(0, 6).filter((x) => x.name).map((x) => ({
      name: x.name!, author: x.authorAttributions?.[0]?.displayName ?? '', authorUri: x.authorAttributions?.[0]?.uri ?? null,
    })),
  }, { headers: { 'Cache-Control': 'no-store' } });
}
