/**
 * Supabase connection. Turned on only when NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY are set;
 * until then the app keeps running on the local demo store (src/lib/store.tsx).
 *
 * Only the public "anon" key is ever used in the app. The service-role key must never reach the browser
 * or the Android app: it stays on the server (Edge Functions) only.
 */
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export { isLive } from './env';
import { isLive } from './env';

let client: SupabaseClient | null = null;
export function supabase(): SupabaseClient {
  if (!isLive) throw new Error('Supabase is not configured (set NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY).');
  client ??= createClient(url!, anonKey!, {
    auth: { persistSession: true, autoRefreshToken: true },
    realtime: { params: { eventsPerSecond: 5 } },
  });
  return client;
}

/** Calls a database function and turns its Arabic error message into a thrown Error the UI can show as is. */
async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase().rpc(fn, args);
  if (error) throw new Error(error.message || 'حصلت مشكلة. جرّب تاني.');
  return data as T;
}

export interface LiveShopRow {
  id: string; slug: string; name: string; area: string; lat: number; lng: number; distance_km: number;
  rating_avg: number; rating_count: number; is_open: boolean; queue_len: number; free_chairs: number; photo: string | null; offer: string | null;
}
export interface LiveShopState {
  chairs: { id: string; position: number; barber: string; status: 'free' | 'busy' | 'waiting' | 'off'; ends_at: string | null; grace_until: string | null }[];
  queue: { id: string; no: number; start_min: number; chair_id: string; duration_min: number; mine: boolean; name: string | null; services: string[] | null }[];
  next_no: number;
}

export const api = {
  // reads
  nearbyShops: (lat: number, lng: number, radiusKm = 5) => rpc<LiveShopRow[]>('nearby_shops', { p_lat: lat, p_lng: lng, p_radius_km: radiusKm }),
  shopState: (shopId: string) => rpc<LiveShopState | null>('shop_state', { p_shop: shopId }),
  // customer
  ensureProfile: (name: string, phone: string) => rpc('ensure_profile', { p_name: name, p_phone: phone }),
  book: (shopId: string, members: string[][], prefChairId: string | null, mode: 'walk' | 'car', travelMin: number) =>
    rpc<{ ticket_ids: string[] }>('book', { p_shop: shopId, p_members: members, p_pref_chair: prefChairId, p_mode: mode, p_travel_min: travelMin }),
  checkIn: (ticketId: string) => rpc('check_in', { p_ticket: ticketId }),
  late: (ticketId: string) => rpc('late', { p_ticket: ticketId }),
  cancel: (ticketId: string) => rpc('cancel', { p_ticket: ticketId }),
  pay: (ticketId: string, method: string, tip: number, stars: number, tags: string[], comment: string) =>
    rpc('pay', { p_ticket: ticketId, p_method: method, p_tip: tip, p_stars: stars, p_tags: tags, p_comment: comment }),
  // barber
  registerOwner: (a: { name: string; phone: string; shopName: string; area: string; lat: number; lng: number; hours: string; barbers: string[]; prices: Record<string, number> }) =>
    rpc<string>('register_owner', {
      p_name: a.name, p_phone: a.phone, p_shop_name: a.shopName, p_area: a.area, p_lat: a.lat, p_lng: a.lng,
      p_hours: a.hours, p_barbers: a.barbers, p_prices: a.prices,
    }),
  joinAsWorker: (name: string, phone: string, code: string) => rpc<string>('join_as_worker', { p_name: name, p_phone: phone, p_code: code }),
  finish: (chairId: string) => rpc('shop_finish', { p_chair: chairId }),
  startNext: (chairId: string) => rpc('shop_start_next', { p_chair: chairId }),
  toggleBreak: (chairId: string) => rpc('shop_toggle_break', { p_chair: chairId }),
  arrived: (chairId: string) => rpc('shop_arrived', { p_chair: chairId }),
  noShow: (chairId: string) => rpc('shop_no_show', { p_chair: chairId }),
  remove: (ticketId: string) => rpc('shop_remove', { p_ticket: ticketId }),
  addWalkIn: (shopId: string, services: string[], prefChairId: string | null, name: string) =>
    rpc<string>('shop_add_walk_in', { p_shop: shopId, p_services: services, p_pref_chair: prefChairId, p_name: name }),
  updateShop: (shopId: string, patch: { isOpen?: boolean; autoAdvance?: boolean; grace?: number; photos?: string[]; offer?: string }) =>
    rpc('shop_update', { p_shop: shopId, p_is_open: patch.isOpen ?? null, p_auto_advance: patch.autoAdvance ?? null, p_grace: patch.grace ?? null, p_photos: patch.photos ?? null, p_offer: patch.offer ?? null }),
};

/** Live updates for one shop: calls onChange whenever its chairs, queue or settings change. Returns an unsubscribe function. */
export function watchShop(shopId: string, onChange: () => void) {
  const ch = supabase()
    .channel(`shop:${shopId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'chairs', filter: `shop_id=eq.${shopId}` }, onChange)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'shops', filter: `id=eq.${shopId}` }, onChange)
    .subscribe();
  return () => { supabase().removeChannel(ch); };
}

/** The signed-in user's own notifications as they arrive ("leave now", "your turn", ...). */
export function watchMyNotifications(userId: string, onNew: (n: { title: string; body: string; kind: string }) => void) {
  const ch = supabase()
    .channel(`notifications:${userId}`)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
      (p) => onNew(p.new as { title: string; body: string; kind: string }))
    .subscribe();
  return () => { supabase().removeChannel(ch); };
}
