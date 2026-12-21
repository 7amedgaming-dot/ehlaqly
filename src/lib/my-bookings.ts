import { call } from '@/lib/sb';

/**
 * The signed-in customer's bookings (my_bookings), shared by every part of the screen that reads them:
 * the «حجوزاتي» tab dot, the home banner, «احجز تاني» and the bookings page. Calls made while a request
 * is still running get that same answer, so opening a screen, or one realtime change, costs one request
 * instead of one per part (B-08). Nothing is kept once the answer arrives: the next call always asks
 * the database again, and no account data outlives the request.
 */
let running: Promise<unknown[]> | null = null;

export function myBookings<T>(): Promise<T[]> {
  if (!running) {
    const p = call<unknown[]>('my_bookings');
    running = p;
    const clear = () => { if (running === p) running = null; };
    p.then(clear, clear);
  }
  return running as Promise<T[]>;
}