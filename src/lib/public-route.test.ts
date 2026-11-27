import { expect, it } from 'vitest';
import { publicRoute } from './public-route';

it('checks public entities and keeps the private ticket gate and staff preview', () => {
  const id = '00000000-0000-0000-0000-000000000000';
  expect(publicRoute('/s-1234567890', false)).toEqual({ kind: 'short-shop', slug: 's-1234567890' });
  expect(publicRoute('/s/s-1234567890', false)).toEqual({ kind: 'shop', slug: 's-1234567890' });
  expect(publicRoute('/screen/s-1234567890', false)).toEqual({ kind: 'shop', slug: 's-1234567890' });
  expect(publicRoute(`/b/${id}`, false)).toEqual({ kind: 'barber', id });
  expect(publicRoute('/r/invalid', false)).toEqual({ kind: 'missing' });
  expect(publicRoute('/b/%', false)).toEqual({ kind: 'missing' });
  expect(publicRoute(`/r/${id}`, false)).toEqual({ kind: 'pass' });
  expect(publicRoute('/s/s-1234567890', true)).toEqual({ kind: 'pass' });
});
