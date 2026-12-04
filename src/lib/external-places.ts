export type RawPlace = {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  businessStatus?: string;
  rating?: number;
  userRatingCount?: number;
  internationalPhoneNumber?: string;
  location?: { latitude?: number; longitude?: number };
  regularOpeningHours?: { weekdayDescriptions?: string[] };
  photos?: { name?: string; googleMapsUri?: string; authorAttributions?: { displayName?: string; uri?: string }[] }[];
  attributions?: { provider?: string; providerUri?: string }[];
};

function httpsLink(url: string | undefined) {
  if (!url) return null;
  try { return new URL(url).protocol === 'https:' ? url : null; } catch { return null; }
}

export function externalPlaces(input: RawPlace[]) {
  const byId = new Map<string, {
    id: string; name: string; address: string | null; phone: string | null; rating: number | null;
    location: { latitude: number; longitude: number } | null; hours: string[];
    photo: { name: string; sourceUrl: string | null; credits: { name: string; url: string | null }[] } | null;
    ratingCount: number | null; attributions: { name: string; url: string | null }[];
  }>();
  for (const place of input) {
    const { id } = place;
    const name = place.displayName?.text?.trim();
    if (!id || !name || byId.has(id) || place.businessStatus === 'CLOSED_PERMANENTLY') continue;
    const phone = place.internationalPhoneNumber ?? '';
    const rating = place.rating;
    const ratingCount = place.userRatingCount;
    const { latitude, longitude } = place.location ?? {};
    const location = typeof latitude === 'number' && Number.isFinite(latitude) && Math.abs(latitude) <= 90 &&
      typeof longitude === 'number' && Number.isFinite(longitude) && Math.abs(longitude) <= 180 ? { latitude, longitude } : null;
    const photo = place.photos?.find((entry) => entry.name?.startsWith(`places/${id}/photos/`) &&
      /^places\/[\w-]+\/photos\/[\w~.-]+$/.test(entry.name));

    byId.set(id, { id, name, location, hours: place.regularOpeningHours?.weekdayDescriptions ?? [],
      photo: photo?.name ? { name: photo.name, sourceUrl: httpsLink(photo.googleMapsUri), credits: (photo.authorAttributions ?? []).flatMap((credit) => credit.displayName ?
        [{ name: credit.displayName, url: httpsLink(credit.uri) }] : []) } : null, address: place.formattedAddress?.trim() || null,
      phone: /^\+?[0-9][0-9 ()-]{5,24}$/.test(phone) ? phone.replace(/[^+0-9]/g, '') : null,
      rating: typeof rating === 'number' && rating >= 1 && rating <= 5 ? rating : null,
      ratingCount: typeof ratingCount === 'number' && Number.isInteger(ratingCount) && ratingCount > 0 ? ratingCount : null,
      attributions: (place.attributions ?? []).flatMap((entry) => entry.provider ? [{
        name: entry.provider, url: httpsLink(entry.providerUri),
      }] : []),
    });
  }
  return [...byId.values()];
}

/** Straight-line distance in km; not a driving route or an ETA. */
export function nearbyDistanceKm(lat: number, lng: number, location: { latitude: number; longitude: number }): number {
  const rad = Math.PI / 180;
  const a = Math.sin((location.latitude - lat) * rad / 2) ** 2 +
    Math.cos(lat * rad) * Math.cos(location.latitude * rad) * Math.sin((location.longitude - lng) * rad / 2) ** 2;
  return 6371.0088 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, a))));
}

export function rankExternalPlaces(places: ReturnType<typeof externalPlaces>, lat: number, lng: number, radius: number) {
  return places.flatMap(place => {
    if (!place.location) return [];
    const distanceKm = nearbyDistanceKm(lat, lng, place.location);
    return distanceKm <= radius ? [{ ...place, distanceKm }] : [];
  }).sort((a, b) => a.distanceKm - b.distanceKm || a.id.localeCompare(b.id));
}
