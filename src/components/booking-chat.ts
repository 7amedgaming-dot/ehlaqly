export type BookingMessage = {
  id: number; body: string | null; mine: boolean; at: string;
  kind?: 'text' | 'image' | 'location' | 'system'; state?: 'sent' | 'delivered' | 'read' | null; client?: string | null;
};

export function mergeBookingMessages(current: BookingMessage[], added: BookingMessage[]) {
  const messages = new Map(current.map((message) => [message.id, message]));
  for (const message of added) messages.set(message.id, message);
  return [...messages.values()].sort((a, b) => a.id - b.id);
}
