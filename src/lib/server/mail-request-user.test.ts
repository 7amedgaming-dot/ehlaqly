import { beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({ requestUser: vi.fn() }));
vi.mock('./accounts', () => ({ requestUser: fake.requestUser }));
import { userFromRequest } from './mail';

const req = new Request('http://localhost/api/email/start', { headers: { Authorization: 'Bearer t' } });
beforeEach(() => vi.resetAllMocks());

describe('recovery email account lifecycle (#356)', () => {
  it('uses the common account guard and refuses a rejected identity', async () => {
    fake.requestUser.mockResolvedValue(null);
    expect(await userFromRequest(req)).toBeNull();
    expect(fake.requestUser).toHaveBeenCalledWith(req);
  });
  it('preserves a valid phone sign-in and rejects unrelated email identities', async () => {
    fake.requestUser.mockResolvedValueOnce({ id: 'u1', email: '201001234567@phone.ehlaqly.app', anonymous: false });
    expect(await userFromRequest(req)).toEqual({ id: 'u1', phone: '+201001234567' });
    fake.requestUser.mockResolvedValueOnce({ id: 'u2', email: 'new@example.invalid', anonymous: false });
    expect(await userFromRequest(req)).toBeNull();
  });
});
