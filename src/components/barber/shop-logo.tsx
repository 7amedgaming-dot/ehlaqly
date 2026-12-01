'use client';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { sb } from '@/lib/sb';

/** The shop's logo (master plan R8.5) for the desk and its invoices; '' = none. */
export const ShopLogo = createContext('');
export const useShopLogoUrl = () => useContext(ShopLogo);

/** Reads shops.logo_url (a public column). `reload` after the owner changes it. */
export function useShopLogo(shopId: string) {
  const [logo, setLogo] = useState('');
  const reload = useCallback(async () => {
    const { data } = await sb().from('shops').select('logo_url').eq('id', shopId).maybeSingle();
    setLogo((data as { logo_url?: string | null } | null)?.logo_url ?? '');
  }, [shopId]);
  useEffect(() => { void reload(); }, [reload]);
  return { logo, reload };
}
