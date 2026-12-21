import { beforeEach, describe, expect, it, vi } from 'vitest';

const { call, getSession } = vi.hoisted(() => ({ call: vi.fn(), getSession: vi.fn() }));
vi.mock('@/lib/sb', () => ({ call, sb: () => ({ auth: { getSession } }) }));

import { myBookings } from './my-bookings';

const session = (id: string) => ({ data: { session: { user: { id } } }, error: null });

describe('myBookings', () => {
  beforeEach(() => {
    call.mockReset();
    getSession.mockReset().mockResolvedValue(session('a'));
  });

  it('shares one request between callers while it runs', async () => {
    let done!: (v: unknown[]) => void;
    call.mockReturnValueOnce(new Promise((r) => { done = r; }));
    const a = myBookings();
    const b = myBookings();
    await Promise.resolve();
    expect(call).toHaveBeenCalledTimes(1);
    expect(call).toHaveBeenCalledWith('my_bookings');
    done([{ tab: 'upcoming' }]);
    expect(await a).toEqual([{ tab: 'upcoming' }]);
    expect(await b).toEqual(await a);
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

  it('never shares a pending request with a different account', async () => {
    let done!: (v: unknown[]) => void;
    call.mockReturnValueOnce(new Promise((r) => { done = r; })).mockResolvedValueOnce(['b']);
    const a = myBookings();
    await Promise.resolve();
    getSession.mockResolvedValue(session('b'));
    expect(await myBookings()).toEqual(['b']);
    done(['a']);
    expect(await a).toEqual(['a']);
    expect(call).toHaveBeenCalledTimes(2);
  });

  it('does not query while signed out', async () => {
    getSession.mockResolvedValue({ data: { session: null }, error: null });
    expect(await myBookings()).toEqual([]);
    expect(call).not.toHaveBeenCalled();
  });
});
