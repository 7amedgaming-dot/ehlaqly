import { expect, it } from 'vitest';
import { ticketCustomerName, ticketMap } from './ticket-details';

it('uses shop coordinates and the group customer name', () => {
  expect(new URL(ticketMap(30.03, 31.21)!).searchParams.get('query')).toBe('30.03,31.21');
  expect(ticketMap(null, 31.21)).toBeNull();
  expect(ticketCustomerName('رامي · فرد ١', 2)).toBe('رامي');
  expect(ticketCustomerName('رامي', 1)).toBe('رامي');
});
