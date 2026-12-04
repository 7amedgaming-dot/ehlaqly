/** Keep an unchanged booking request safe to retry after an interrupted response. */
export async function bookingAttempt(storageKey: string, previous: BookingAttempt | null, request: object): Promise<BookingAttempt> {
  const input = JSON.stringify(request);
  // A context without SubtleCrypto can still retry in memory, without persisting form data.
  if (!globalThis.crypto?.subtle) {
    return previous?.signature === input ? previous : { signature: input, key: newKey() };
  }
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  const signature = hex(new Uint8Array(hash));
  let cached: BookingAttempt | null = null;
  try { cached = JSON.parse(sessionStorage.getItem(storageKey) || 'null') as BookingAttempt | null; } catch { /* storage unavailable */ }
  const saved = previous?.signature === signature ? previous : cached;
  if (saved?.signature === signature && typeof saved.key === 'string' && /^[a-zA-Z0-9_-]{8,64}$/.test(saved.key)) return saved;
  const attempt = { signature, key: newKey() };
  try { sessionStorage.setItem(storageKey, JSON.stringify(attempt)); } catch { /* storage unavailable */ }
  return attempt;
}

export type BookingAttempt = { key: string; signature: string };

const hex = (bytes: Uint8Array) => Array.from(bytes, (n) => n.toString(16).padStart(2, '0')).join('');
function newKey() {
  if (globalThis.crypto) return 'r-' + hex(crypto.getRandomValues(new Uint8Array(16)));
  return 'r-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
}

export function clearBookingAttempt(storageKey: string) {
  try { sessionStorage.removeItem(storageKey); } catch { /* storage unavailable */ }
}
