import { useCallback, useRef } from 'react';
import { callOr } from '@/lib/sb';

/** The desk parts desk_boot returns (null = not readable by this person, or it failed). */
export type BootKey = 'acc' | 'access' | 'entitlements' | 'favorites' | 'home' | 'identity' | 'setup';
type Boot = Partial<Record<BootKey, unknown>>;

/**
 * Refactor part 9: the desk opens with one desk_boot request instead of one per part. `first(key, read)`
 * gives a part's first value from desk_boot; a part it doesn't have, and every later reload, uses
 * `read` (the part's own call), so errors and permissions show exactly as before. Before the migration
 * is applied (desk_boot missing) every part simply uses `read`.
 */
export function useDeskBoot(shopId: string) {
  const state = useRef<{ boot: Promise<Boot | null> | null; used: Set<BootKey> }>({ boot: null, used: new Set() });
  return useCallback(<T,>(key: BootKey, read: () => Promise<T>): Promise<T> => {
    const s = state.current;
    if (s.used.has(key)) return read();
    s.used.add(key);
    s.boot ??= callOr<Boot | null>('desk_boot', { p_shop: shopId }, async () => null).catch(() => null);
    return s.boot.then((b) => (b && b[key] != null ? (b[key] as T) : read()));
  }, [shopId]);
}
