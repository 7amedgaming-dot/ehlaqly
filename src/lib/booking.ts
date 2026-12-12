'use client';
import { useEffect, useState } from 'react';
import { call, sb } from './sb';
import { bookingAttempt, clearBookingAttempt, type BookingAttempt } from './booking-attempt';

export type Slot = { at: string; state: 'available' | 'full' | 'unavailable' };
export type SlotAvailability = { slots: Slot[]; next: string | null };

/**
 * The shop's half-hour slots for one day and party (`key` = the JSON of `shop_customer_slots`' arguments, null = not asked).
 * Read now, every 20 s and when the tab comes back; `retry` changes force a read. undefined while the first read for
 * this key runs, null when it failed.
 */
export function useSlotAvailability(key: string | null, retry: number): SlotAvailability | null | undefined {
  const [result, setResult] = useState<{ key: string; availability: SlotAvailability | null } | null>(null);
  useEffect(() => {
    if (!key) return;
    let current = true;
    let loading = false;
    const refresh = async () => {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const availability = await call<SlotAvailability>('shop_customer_slots', JSON.parse(key));
        if (current) setResult({ key, availability });
      } catch {
        if (current) setResult({ key, availability: null });
      } finally {
        loading = false;
      }
    };
    void refresh();
    const timer = window.setInterval(refresh, 20000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      current = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [key, retry]);
  return result?.key === key ? result.availability : undefined;
}

export type BookArgs = {
  p_shop: string; p_members: { services: string[]; chair_id: string | null }[]; p_mode: 'walk'; p_travel_min: number; p_at: string | null;
};

/**
 * Sends one booking. A retry of the same booking (same args and account) reuses its request id, so a lost reply
 * never books twice (`booking-attempt`). The kept attempt is cleared once the booking went through.
 * Throws the database's error; `attempt` keeps the id for the retry.
 */
export async function placeBooking(storageKey: string, attempt: { current: BookingAttempt | null }, args: BookArgs,
  looks: { style: string; note: string }[]): Promise<string> {
  const { data: { session } } = await sb().auth.getSession();
  attempt.current = await bookingAttempt(storageKey, attempt.current, { ...args, account: session?.user.id });
  const r = await call<{ request_id: string }>('book', { ...args, p_request_id: attempt.current.key });
  if (looks.some((l) => l.style || l.note.trim())) await call('set_request_style', { p_request: r.request_id, p_items: looks }).catch(() => {});
  attempt.current = null;
  clearBookingAttempt(storageKey);
  return r.request_id;
}
