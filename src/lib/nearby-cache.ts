// The live API can enrich a shop with provider data. Keep it out of offline storage.
export function offlineNearby<T extends { shops: { google: unknown; placeId?: string | null }[] }>(data: T) {
  return { ...data, shops: data.shops.map(shop => ({ ...shop, google: null, placeId: null })) };
}
