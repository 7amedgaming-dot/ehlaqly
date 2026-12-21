import { call, sb } from '@/lib/sb';

/** Share concurrent booking reads for the same signed-in account. Results expire when the request settles. */
let running: { userId: string; promise: Promise<unknown[]> } | null = null;

export async function myBookings<T>(): Promise<T[]> {
  const { data, error } = await sb().auth.getSession();
  if (error) throw error;
  const userId = data.session?.user.id;
  if (!userId) return [];
  if (!running || running.userId !== userId) {
    const promise = call<unknown[]>('my_bookings');
    const request = { userId, promise };
    running = request;
    const clear = () => { if (running === request) running = null; };
    promise.then(clear, clear);
  }
  return running.promise as Promise<T[]>;
}
