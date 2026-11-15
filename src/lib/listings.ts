/**
 * Barber shops from open map data (OpenStreetMap) that are not on احلقلي yet. Public, read-only data:
 * read straight from the database with the public key, also before the rest of the app goes live.
 */
export interface Listing {
  id: string;
  name: string;
  lat: number;
  lng: number;
  phone: string | null;
  whatsapp: string | null;
  address: string;
  hours: string;
  distance_km: number;
}

const URL_ = process.env.NEXT_PUBLIC_SUPABASE_URL;
const KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
export const listingsAvailable = Boolean(URL_ && KEY);

async function rpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  if (!URL_ || !KEY) throw new Error('القائمة مش متاحة دلوقتي.');
  const res = await fetch(`${URL_}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  const body = await res.text();
  if (!res.ok) {
    let msg = 'حصلت مشكلة. جرّب تاني.';
    try { msg = (JSON.parse(body) as { message?: string }).message || msg; } catch { /* keep default */ }
    throw new Error(msg);
  }
  return (body ? JSON.parse(body) : null) as T;
}

export const nearbyListings = (lat: number, lng: number, radiusKm = 15) =>
  rpc<Listing[]>('nearby_listings', { p_lat: lat, p_lng: lng, p_radius_km: radiusKm, p_limit: 120 });

/** «ده محلي» (claim) or «امسحوا محلي» (remove). The احلقلي team checks it by phone. */
export const sendListingRequest = (listing: string, kind: 'claim' | 'remove', name: string, phone: string, note = '') =>
  rpc<null>('listing_request', { p_listing: listing, p_kind: kind, p_name: name, p_phone: phone, p_note: note });

/** WhatsApp links need the international form: 01xxxxxxxxx → 201xxxxxxxxx. */
export const waNumber = (p: string) => (p.startsWith('0') ? `2${p}` : p);
