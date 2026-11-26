'use client';
import { useEffect } from 'react';
import { useSession } from '@/lib/session';
import { call } from '@/lib/sb';
import { markRefDone, readRef } from '@/lib/referral';

/** Once a customer is signed in, tell the database which barber's QR brought them (see src/lib/referral.ts). */
export default function ReferralClaim() {
  const { me } = useSession();
  useEffect(() => {
    if (!me.loggedIn || me.role !== 'customer') return;
    let shop: string | null = null;
    try { shop = readRef(localStorage); } catch { return; }
    if (!shop) return;
    void call<boolean>('referral_claim', { p_shop: shop }).catch(() => false).then(() => { try { markRefDone(localStorage, shop!); } catch { /* ignore */ } });
  }, [me.loggedIn, me.role]);
  return null;
}
