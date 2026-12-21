import 'server-only';
import { cache } from 'react';
import { createClient } from '@supabase/supabase-js';
import type { ShopLinkData } from '@/lib/shop-link';

async function publicLookup<T>(fn: string, args: Record<string, string>): Promise<T | null | undefined> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return undefined;
  const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.rpc(fn, args).abortSignal(AbortSignal.timeout(3500));
  return error ? undefined : data as T | null;
}

export const publicShopLink = cache((slug: string) => publicLookup<ShopLinkData>('shop_public', { p_slug: slug }));
/** The shop's week of opening hours (shop_hours_get is open to visitors), so the first paint already says «open until …». */
export const publicShopHours = (shopId: string) => publicLookup<unknown>('shop_hours_get', { p_shop: shopId });
export const publicBarberLink =(id: string) => publicLookup<unknown>('barber_public', { p_chair: id });
