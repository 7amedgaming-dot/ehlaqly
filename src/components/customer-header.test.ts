import { expect, it } from 'vitest';
import { showAccountTools } from './customer-header';

it('only shows customer header tools on the account screen', () => {
  expect(['/account','/about','/settings','/explore','/s/example','/bookings'].map(showAccountTools)).toEqual([true,false,false,false,false,false]);
});
