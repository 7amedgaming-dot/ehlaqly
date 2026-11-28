import { expect, it } from 'vitest';
import { iosBookingLink, iosRoute, isEhlaqlyIos } from './ios-app';

it('uses the companion rules only in the iOS bundle and keeps existing service routes', () => {
  expect(isEhlaqlyIos('Mobile Safari EhlaqlyIOS')).toBe(true);
  expect(isEhlaqlyIos('iPhone Mobile Safari')).toBe(false);
  expect(isEhlaqlyIos('EhlaqlyApp EhlaqlyFCM')).toBe(false);
  expect(iosRoute('/barbers')).toBe('/barber');
  expect(iosRoute('/admin/login')).toBe('/explore');
  expect(iosRoute('/auth/connect')).toBe('/explore');
  expect(iosRoute('/auth/callback')).toBeNull();
  expect(iosRoute('/s/s-shop')).toBeNull();
});

it('only opens Ehlaqly shop or ticket links from a QR scan', () => {
  expect(iosBookingLink('https://ehlaqly.com/s/s-shop?preview=1')).toBe('/s/s-shop');
  expect(iosBookingLink('https://ehlaqly.com/r/73386cc6-1593-45f4-8f39-54bba0597732')).toBe('/r/73386cc6-1593-45f4-8f39-54bba0597732');
  expect(iosBookingLink('https://ehlaqly.com.evil.test/s/shop')).toBeNull();
  expect(iosBookingLink('https://ehlaqly.com/barbers')).toBeNull();
  expect(iosBookingLink('javascript:alert(1)')).toBeNull();
});
