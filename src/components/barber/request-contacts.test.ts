import { expect, it } from 'vitest';
import { bookingWhatsApp } from './request-contacts';

it('creates a direct chat link from a valid stored local or international number', () => {
  expect(bookingWhatsApp('01012345678')).toBe('https://wa.me/201012345678');
  expect(bookingWhatsApp('+14155551234')).toBe('https://wa.me/14155551234');
  expect(bookingWhatsApp('')).toBeNull();
  expect(bookingWhatsApp('javascript:alert(0)')).toBeNull();
});
