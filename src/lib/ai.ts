/** What the assistant's route and its screen share. No secrets and no server code here. */
export type AiRole = 'admin' | 'barber' | 'customer';
/** One switch per role in the admin's «المفاتيح والصيانة». Missing = off. */
export const aiFlag = (role: AiRole) => `ai_${role}`;

/** «اسأل حمادة» in the help list opens the chat of the screen it is on. */
export const ASK_EVENT = 'ehlaqly:ask-hamada';

export type AiTurn = { role: 'user' | 'assistant'; content: string };
/** Numbers the server read from the database, shown as they are under the model's words. */
export type AiCard = { title: string; period?: string; rows: [label: string, value: string][] };
export type AiLink = { label: string; href: string };
/** A change the model asks for. Nothing is saved until the person presses the button; the browser then calls the normal RPC. */
export type AiAction = { kind: 'expense'; shop: string; category: string; categoryName: string; amount: number; note: string };
export type AiReply = { reply: string; cards: AiCard[]; links: AiLink[]; actions: AiAction[]; followups: string[]; /** A ready answer: no model was asked. */ saved?: true };
/** One line on the screen and in a saved chat (`ai_chats.lines`). */
export type AiLine = AiTurn & { more?: AiReply };
