import { beforeEach, describe, expect, it, vi } from 'vitest';

const { call } = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock('@/lib/sb', () => ({ call }));

import { myBookings } from './my-bookings';

describe('myBookings', () => {
  beforeEach(() => call.mockReset());

  it('shares one request between callers while it runs', async () => {
    let done!: (v: unknown[]) => void;
    call.mockReturnValueOnce(new Promise((r) => { done = r; }));
    const a = myBookings();
    const b = myBookings();
    expect(call).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenCalledWith('my_bookings');
    done([{ tab: 'upcoming' }]);
    expect(await a).toEqual([{ tab: 'upcoming' }]);
    expect(await b).toBe(await a);
  });

  it('asks again once the answer arrived', async () => {
    call.mockResolvedValueOnce([]).mockResolvedValueOnce([{ tab: 'completed' }]);
    await myBookings();
    expect(await myBookings()).toEqual([{ tab: 'completed' }]);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it('does not keep a failed request', async () => {
    call.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce([]);
    await expect(myBookings()).rejects.toThrow('down');
    await expect(myBookings()).resolves.toEqual([]);
    expect(call).toHaveBeenCalledTimes(2);
  });
});