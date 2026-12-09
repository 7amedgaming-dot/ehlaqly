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

/**
 * Send what waits, oldest first. Stops at the first lost connection and keeps the rest; a sale the
 * server refuses leaves the queue and comes back in `refused` so the desk can show it.
 */
export async function flushSales(store: Store, uid: string, shop: string, send: (args: Record<string, unknown>) => Promise<unknown>) {
  let sent = 0; const refused: { sale: QueuedSale; message: string }[] = [];
  for (const sale of queuedSales(store, uid, shop)) {
    try { await send(sale.args); sent++; } catch (e) {
      if (isOffline(e)) break;
      refused.push({ sale, message: (e as Error).message });
    }
    save(store, uid, shop, queuedSales(store, uid, shop).filter((s) => s.key !== sale.key));
  }
  return { sent, refused, left: queuedSales(store, uid, shop).length };
}
