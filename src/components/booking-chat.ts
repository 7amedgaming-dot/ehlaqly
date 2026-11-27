export type BookingMessage = { id: number; body: string; mine: boolean; at: string };

export function mergeBookingMessages(current: BookingMessage[], added: BookingMessage[]) {
  const messages = new Map(current.map((message) => [message.id, message]));
  for (const message of added) messages.set(message.id, message);
  return [...messages.values()].sort((a, b) => a.id - b.id);
}
