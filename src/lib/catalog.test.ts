import { expect, test } from 'vitest';
import { svcList } from './catalog';

test('a booking service list is translated only when the screen passes its translator', () => {
  const t = (ar: string) => `<${ar}>`;
  expect(svcList(['hair', 'c0a1b2c3d:صبغة'])).toBe('قص شعر + صبغة');
  expect(svcList(['hair', 'beard'], t)).toBe('<قص شعر> + <دقن>');
  expect(svcList([], t)).toBe('<الخدمة تتحدد في المحل>');
});
