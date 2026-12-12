'use client';
import { useCallback, useEffect, useState } from 'react';
import { call, callOr } from './sb';
import type { Service } from '@/components/barber/pos-lib';

/** One service as the owner saves it (`shop_service_configure`). */
export type ServiceSave = { key: string; name: string; price: number; active: boolean; description: string; photo: string | null; duration: number | null };

/** The shop's services and, for the owner, what each costs the shop. A failure lands in `err`. */
export function useShopServices(shopId: string, owner: boolean) {
  const [list, setList] = useState<Service[] | null>(null);
  const [costs, setCosts] = useState<Record<string, number>>({});
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => Promise.all([
    call<Service[]>('shop_service_list', { p_shop: shopId }),
    owner ? call<Record<string, number>>('shop_service_costs_get', { p_shop: shopId }) : Promise.resolve({}),
  ]).then(([l, c]) => { setList(l); setCosts(c); }).catch((e) => setErr((e as Error).message)), [shopId, owner]);
  useEffect(() => { void load(); }, [load]);
  return { list, costs, err, load };
}

const one = (shopId: string, it: ServiceSave) => call('shop_service_configure', {
  p_shop: shopId, p_key: it.key, p_name: it.name, p_price: it.price, p_active: it.active,
  p_description: it.description, p_photo: it.photo, p_duration: it.duration,
});

/** Saves many services in one request, all or nothing (refactor part 9); one call each where the batch isn't there yet. */
export const saveServices = (shopId: string, items: ServiceSave[]) =>
  callOr('shop_services_configure_batch', { p_shop: shopId, p_items: items }, async () => { for (const it of items) await one(shopId, it); });

/** Saves one service, then its cost and category when they changed. Throws the database's error. */
export async function saveService(shopId: string, it: ServiceSave, cost: { was: number | null; now: number | null }, category: { was: string; now: string }) {
  await one(shopId, it);
  if (cost.now !== cost.was) await call('shop_service_cost_set', { p_shop: shopId, p_key: it.key, p_cost: cost.now });
  if (category.now.trim() !== category.was) await call('shop_service_category_set', { p_shop: shopId, p_key: it.key, p_category: category.now });
}

export const removeService = (shopId: string, key: string) => call('shop_service_remove', { p_shop: shopId, p_key: key });
export const addService = (shopId: string, name: string, price: number, minutes: number) =>
  call('shop_service_add', { p_shop: shopId, p_name: name, p_price: price, p_duration: minutes });
