/** Days and hours left until `iso` (a date from the server), never below zero. */
export function timeLeft(iso: string, now = Date.now()): { d: number; h: number } {
  const ms = Math.max(0, new Date(iso).getTime() - now);
  const hours = Math.floor(ms / 3_600_000);
  return { d: Math.floor(hours / 24), h: hours % 24 };
}
