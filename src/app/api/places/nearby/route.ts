import { NextRequest } from 'next/server';
import { allow, clientIp } from '@/lib/server/otp';
import { externalPlaces, type RawPlace } from '@/lib/external-places';

const response = (state: string, places: ReturnType<typeof externalPlaces> = []) =>
  Response.json({ state, places }, { headers: { 'Cache-Control': 'no-store' } });

export async function GET(req: NextRequest) {
  const key = process.env.GOOGLE_MAPS_API_KEY;
  if (!key || process.env.GOOGLE_NEARBY_ENABLED !== '1') return response('off');
  const params = req.nextUrl.searchParams;
  const latitude = Number(params.get('lat')?.trim() || NaN);
  const longitude = Number(params.get('lng')?.trim() || NaN);
  const radius = Number(params.get('radius') || 5);
  if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) ||
      Math.abs(longitude) > 180 || !Number.isFinite(radius) || radius < 1 || radius > 30) {
    return Response.json({ error: 'INVALID_LOCATION' }, { status: 400 });
  }
  if (!(await allow('google-nearby:' + clientIp(req.headers), 60, 10, true))) return response('limited');
  try {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anon) return response('off');
    const flags = await fetch(`${url}/rest/v1/rpc/app_flags`, {
      method: 'POST', headers: { apikey: anon, 'Content-Type': 'application/json' },
      body: '{}', cache: 'no-store', signal: AbortSignal.timeout(2000),
    });
    if (!flags.ok || (await flags.json()).google_nearby?.on !== true) return response('off');
    const upstream = await fetch('https://places.googleapis.com/v1/places:searchNearby', {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(4000),
      headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key,
        'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.businessStatus,places.rating,places.userRatingCount,places.internationalPhoneNumber,places.attributions,places.location,places.photos,places.regularOpeningHours' },
      body: JSON.stringify({ includedTypes: ['barber_shop'], rankPreference: 'DISTANCE', maxResultCount: 12,
        languageCode: params.get('lang') === 'en' ? 'en' : 'ar', regionCode: 'EG',
        locationRestriction: { circle: { center: { latitude, longitude }, radius: radius * 1000 } } }),
    });
    if (!upstream.ok) {
      console.warn('Google Nearby Search status', upstream.status);
      return response(upstream.status === 429 ? 'limited' : 'unavailable');
    }
    const data = await upstream.json() as { places?: RawPlace[] };
    return response('ok', externalPlaces(data.places ?? []));
  } catch {
    console.warn('Google Nearby Search unavailable');
    return response('unavailable');
  }
}
