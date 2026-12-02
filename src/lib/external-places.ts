export type RawPlace = {
  id?: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  businessStatus?: string;
  rating?: number;
  userRatingCount?: number;
  internationalPhoneNumber?: string;
  attributions?: { provider?: string; providerUri?: string }[];
};

export function externalPlaces(input: RawPlace[]) {
  const byId = new Map<string, {
    id: string; name: string; address: string | null; phone: string | null; rating: number | null;
    ratingCount: number | null; attributions: { name: string; url: string | null }[];
  }>();
  for (const place of input) {
    const { id } = place;
    const name = place.displayName?.text?.trim();
    if (!id || !name || byId.has(id) || place.businessStatus === 'CLOSED_PERMANENTLY') continue;
    const phone = place.internationalPhoneNumber ?? '';
    const rating = place.rating;
    const ratingCount = place.userRatingCount;
    byId.set(id, { id, name, address: place.formattedAddress?.trim() || null,
      phone: /^\+?[0-9][0-9 ()-]{5,24}$/.test(phone) ? phone.replace(/[^+0-9]/g, '') : null,
      rating: typeof rating === 'number' && rating >= 1 && rating <= 5 ? rating : null,
      ratingCount: typeof ratingCount === 'number' && Number.isInteger(ratingCount) && ratingCount > 0 ? ratingCount : null,
      attributions: (place.attributions ?? []).flatMap((entry) => entry.provider ? [{
        name: entry.provider, url: entry.providerUri?.startsWith('https://') ? entry.providerUri : null,
      }] : []),
    });
  }
  return [...byId.values()];
}
