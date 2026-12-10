export type BookingMessage = {
  id: number; body: string | null; mine: boolean; at: string;
  kind?: 'text' | 'image' | 'location' | 'system'; state?: 'sent' | 'delivered' | 'read' | null; client?: string | null;
};

export function mergeBookingMessages(current: BookingMessage[], added: BookingMessage[]) {
  const messages = new Map(current.map((message) => [message.id, message]));
  for (const message of added) messages.set(message.id, message);
  return [...messages.values()].sort((a, b) => a.id - b.id);
}

/** System lines carry numbers from the database; this turns them into a key + values for t(). */
export function systemLine(body: string): [string, Record<string, string>?] {
  let m = body.match(/^⏰ تذكير: فاضل (\d+) دقيقة على الميعاد \((.+)\)\.$/);
  if (m) return ['⏰ تذكير: فاضل {v0} دقيقة على الميعاد ({v1}).', { v0: m[1], v1: m[2] }];
  m = body.match(/^⏳ (الزبون|المحل) هيتأخر حوالي (\d+) دقيقة\.$/);
  if (m) return [m[1] === 'الزبون' ? '⏳ الزبون هيتأخر حوالي {v0} دقيقة.' : '⏳ المحل هيتأخر حوالي {v0} دقيقة.', { v0: m[2] }];
  m = body.match(/^🕒 الميعاد اتغيّر: (.+)\.$/);
  if (m) return ['🕒 الميعاد اتغيّر: {v0}.', { v0: m[1] }];
  return [body];
}
