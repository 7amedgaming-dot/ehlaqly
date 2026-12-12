/**
 * Ehlaqly 2.0 decision 24: a quick sale made with no internet waits on this device and is sent when it
 * comes back. Only quick sales (pos_sell) queue: the server refuses a second sale with the same key, so a
 * resend after a half-lost reply never doubles it. The queue belongs to one account and one shop.
 * shortcut: the invoice gets the time it reached the server, not the time of the sale; send `at` to pos_sell if a shop needs the exact hour.
 */
export type QueuedSale = { key: string; at: string; amount: number; args: Record<string, unknown> };
type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const slot = (uid: string, shop: string) => `ehlaqly:offline-sales:v1:${uid}:${shop}`;

export function queuedSales(store: Store, uid: string, shop: string): QueuedSale[] {
  try { const v = JSON.parse(store.getItem(slot(uid, shop)) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}

const save = (store: Store, uid: string, shop: string, list: QueuedSale[]) => {
  if (list.length) store.setItem(slot(uid, shop), JSON.stringify(list)); else store.removeItem(slot(uid, shop));
};

export function queueSale(store: Store, uid: string, shop: string, sale: QueuedSale) {
  const list = queuedSales(store, uid, shop).filter((s) => s.key !== sale.key);
  save(store, uid, shop, [...list, sale]);
}

/** No connection (the browser says so, or the request never reached the server). */
export function isOffline(e: unknown, online = typeof navigator === 'undefined' || navigator.onLine !== false): boolean {
  return !online || (e as { code?: unknown })?.code === 'offline' || /failed to fetch|networkerror|load failed|network request failed/i.test(String((e as Error)?.message ?? e));
}

/** Sales the server refused (a business rule): kept for the desk to review instead of deleted. */
const reviewSlot = (uid: string, shop: string) => `ehlaqly:offline-sales-review:v1:${uid}:${shop}`;
export type RefusedSale = { sale: QueuedSale; message: string };

export function salesToReview(store: Store, uid: string, shop: string): RefusedSale[] {
  try { const v = JSON.parse(store.getItem(reviewSlot(uid, shop)) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; }
}

export function clearSalesToReview(store: Store, uid: string, shop: string) { store.removeItem(reviewSlot(uid, shop)); }

/**
 * Send what waits, oldest first. Only a business refusal from the database (`refused(e)`, P0001) takes a sale
 * out of the queue, into the «محتاج مراجعة» list. A lost connection, an expired sign-in, a timeout or a server
 * error keeps it and stops this run: pos_sell is idempotent by p_key, so the next run may resend it safely.
 */
export async function flushSales(store: Store, uid: string, shop: string, send: (args: Record<string, unknown>) => Promise<unknown>,
                                 refused: (e: unknown) => boolean) {
  let sent = 0; const newlyRefused: RefusedSale[] = [];
  for (const sale of queuedSales(store, uid, shop)) {
    try { await send(sale.args); sent++; } catch (e) {
      if (isOffline(e) || !refused(e)) break;
      const entry = { sale, message: (e as Error).message };
      const review = salesToReview(store, uid, shop).filter((item) => item.sale.key !== sale.key);
      store.setItem(reviewSlot(uid, shop), JSON.stringify([...review, entry]));
      newlyRefused.push(entry);
    }
    save(store, uid, shop, queuedSales(store, uid, shop).filter((s) => s.key !== sale.key));
  }
  return { sent, refused: newlyRefused, left: queuedSales(store, uid, shop).length };
}
