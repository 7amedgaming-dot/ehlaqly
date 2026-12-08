import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { privatePath, track } from './pixel';

describe('Meta Pixel events', () => {
  const fbq = vi.fn();
  beforeEach(() => { fbq.mockReset(); vi.stubGlobal('window', { fbq }); });
  afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

  it('does nothing without a pixel id', () => {
    vi.stubEnv('NEXT_PUBLIC_META_PIXEL_ID', '');
    track('Schedule', 'no-id', { people: 1 });
    expect(fbq).not.toHaveBeenCalled();
  });

  it('fires each event once, with an eventID', () => {
    vi.stubEnv('NEXT_PUBLIC_META_PIXEL_ID', '123');
    track('Schedule', 'req-1', { people: 2, when: 'now' });
    track('Schedule', 'req-1', { people: 2, when: 'now' });
    expect(fbq).toHaveBeenCalledTimes(1);
    expect(fbq).toHaveBeenCalledWith('track', 'Schedule', { people: 2, when: 'now' }, { eventID: 'Schedule.req-1' });
  });

  it('sends Login as a custom event', () => {
    vi.stubEnv('NEXT_PUBLIC_META_PIXEL_ID', '123');
    track('Login', 'k-login', { role: 'customer', method: 'phone' });
    expect(fbq).toHaveBeenCalledWith('trackCustom', 'Login', { role: 'customer', method: 'phone' }, { eventID: 'Login.k-login' });
  });

  it('never sends name, phone or e-mail, even if a caller passes them', () => {
    vi.stubEnv('NEXT_PUBLIC_META_PIXEL_ID', '123');
    track('CompleteRegistration', 'k-pii', { role: 'barber', ...({ name: 'Ali', phone: '01012345678', email: 'a@b.c' } as object) });
    expect(fbq.mock.calls[0][2]).toEqual({ role: 'barber' });
    expect(JSON.stringify(fbq.mock.calls)).not.toMatch(/Ali|0101|@b\.c/);
  });

  it('a blocked pixel never throws', () => {
    vi.stubEnv('NEXT_PUBLIC_META_PIXEL_ID', '123');
    fbq.mockImplementation(() => { throw new Error('blocked'); });
    expect(() => track('Schedule', 'k-throw')).not.toThrow();
  });

  it('keeps secret addresses out of PageView', () => {
    expect(privatePath('/share/abc')).toBe(true);
    expect(privatePath('/auth/callback')).toBe(true);
    expect(privatePath('/s/hamed')).toBe(false);
    expect(privatePath('/authors')).toBe(false);
  });
});
