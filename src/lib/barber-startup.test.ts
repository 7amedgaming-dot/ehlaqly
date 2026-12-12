import { describe, expect, it, vi } from 'vitest';
import { loadBarberStart } from './barber-startup';
import type { SignInWays } from './sb';

function setup() {
  return {
    readSession: vi.fn<() => Promise<{ user: { is_anonymous?: boolean } } | null>>().mockResolvedValue({ user: { is_anonymous: false } }),
    readShops: vi.fn<() => Promise<string[]>>().mockResolvedValue(['shop']),
    readGmail: vi.fn<() => Promise<boolean>>().mockResolvedValue(true),
    readWays: vi.fn<() => Promise<SignInWays>>().mockResolvedValue({ login: 'phone', email: null, phone: null, phone_verified: true }),
  };
}

describe('barber startup', () => {
  it('does not request shop data for a signed-out or anonymous session', async () => {
    const d = setup();
    d.readSession.mockResolvedValueOnce(null).mockResolvedValueOnce({ user: { is_anonymous: true } });
    expect(await loadBarberStart(d)).toEqual({ signedIn: false });
    expect(await loadBarberStart(d)).toEqual({ signedIn: false });
    expect(d.readShops).not.toHaveBeenCalled();
  });
  it('reads the session once and skips onboarding checks for an existing shop', async () => {
    const d = setup();
    expect(await loadBarberStart(d)).toEqual({ signedIn: true, shops: ['shop'], gmail: true, phoneOk: true });
    expect(d.readSession).toHaveBeenCalledTimes(1);
    expect(d.readGmail).not.toHaveBeenCalled();
    expect(d.readWays).not.toHaveBeenCalled();
  });
  it('starts both onboarding checks before either resolves', async () => {
    const d = setup();
    d.readShops.mockResolvedValue([]);
    let resolveGmail!: (value: boolean) => void;
    d.readGmail.mockReturnValue(new Promise(resolve => { resolveGmail = resolve; }));
    d.readWays.mockResolvedValue({ login: 'email', email: 'test@example.invalid', phone: null, phone_verified: false });
    const result = loadBarberStart(d);
    await vi.waitFor(() => expect(d.readWays).toHaveBeenCalledTimes(1));
    resolveGmail(false);
    expect(await result).toEqual({ signedIn: true, shops: [], gmail: false, phoneOk: false });
  });
  it('does not turn a failed shop lookup into registration', async () => {
    const d = setup();
    d.readShops.mockRejectedValue(new Error('unavailable'));
    await expect(loadBarberStart(d)).rejects.toThrow('unavailable');
    expect(d.readGmail).not.toHaveBeenCalled();
  });
  it('does not bypass failed onboarding checks', async () => {
    const d = setup();
    d.readShops.mockResolvedValue([]);
    d.readGmail.mockRejectedValue(new Error('unavailable'));
    await expect(loadBarberStart(d)).rejects.toThrow('unavailable');
  });
});
