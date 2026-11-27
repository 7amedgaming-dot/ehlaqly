import { expect, it } from 'vitest';
import { mergeBookingMessages } from './booking-chat';

it('orders earlier messages and deduplicates overlapping polls', () => {
  const msg = (id: number) => ({ id, mine: false, body: String(id), at: '' });
  expect(mergeBookingMessages([msg(2), msg(3)], [msg(1), msg(3), msg(4)]).map((m) => m.id)).toEqual([1, 2, 3, 4]);
});
