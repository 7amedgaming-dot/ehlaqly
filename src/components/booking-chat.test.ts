import { expect, it } from 'vitest';
import { mergeBookingMessages } from './booking-chat';

it('orders earlier messages and deduplicates overlapping polls', () => {
  const msg = (id: number) => ({ id, mine: false, body: String(id), at: '' });
  expect(mergeBookingMessages([msg(2), msg(3)], [msg(1), msg(3), msg(4)]).map((m) => m.id)).toEqual([1, 2, 3, 4]);
});

it('reads the numbers out of system lines so they can be translated', async () => {
  const { systemLine } = await import('./booking-chat');
  expect(systemLine('⏰ تذكير: فاضل 30 دقيقة على الميعاد (5:19 ص).')).toEqual(['⏰ تذكير: فاضل {v0} دقيقة على الميعاد ({v1}).', { v0: '30', v1: '5:19 ص' }]);
  expect(systemLine('⏳ المحل هيتأخر حوالي 25 دقيقة.')).toEqual(['⏳ المحل هيتأخر حوالي {v0} دقيقة.', { v0: '25' }]);
  expect(systemLine('✅ المحل أكد الحجز.')).toEqual(['✅ المحل أكد الحجز.']);
});
