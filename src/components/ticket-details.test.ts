import { expect, it } from 'vitest';
import { ticketCustomerName, ticketMap, ticketEstimate } from './ticket-details';

it('uses shop coordinates and the group customer name', () => {
  expect(new URL(ticketMap(30.03, 31.21)!).searchParams.get('destination')).toBe('30.030000,31.210000');
  expect(ticketMap(null, 31.21)).toBeNull();
  expect(ticketCustomerName('رامي · فرد ١', 2)).toBe('رامي');
  expect(ticketCustomerName('رامي', 1)).toBe('رامي');
});


it('only estimates owned tickets and counts earlier rows for the projected chair', () => {
  const queue = [
    { id: 'another', chair_id: 'b', start_min: 0, mine: false },
    { id: 'ahead', chair_id: 'a', start_min: 0, mine: false },
    { id: 'mine', chair_id: 'a', start_min: 15, mine: true },
    { id: 'later', chair_id: 'a', start_min: 30, mine: false },
  ];
  expect(ticketEstimate(queue, 'mine')).toEqual({ minutes: 15, ahead: 1 });
  expect(ticketEstimate(queue, 'ahead')).toBeNull();
  expect(ticketEstimate([{ ...queue[2], start_min: null }], 'mine')).toBeNull();
  expect(ticketEstimate([{ ...queue[2], chair_id: null, start_min: 0 }], 'mine')).toEqual({ minutes: 0, ahead: null });
});
