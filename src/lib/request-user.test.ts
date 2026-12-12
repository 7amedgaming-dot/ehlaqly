import { beforeEach, describe, expect, it, vi } from 'vitest';

const fake = vi.hoisted(() => ({
  getUser: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
}));
vi.mock('@/lib/server/otp', () => ({
  admin: () => ({ auth: { getUser: fake.getUser }, from: fake.from }),
}));
import { requestUser } from './server/accounts';

const user = { id: 'u1', email: 'test@example.invalid', is_anonymous: false };
const active = { deleted_at: null, suspended_at: null };
const req = (token?: string) => new Request('http://localhost/api/test', {
  headers: token ? { Authorization: 'Bearer ' + token } : {},
});

beforeEach(() => {
  vi.resetAllMocks();
  fake.getUser.mockResolvedValue({ data: { user }, error: null });
  fake.from.mockReturnValue({ select: fake.select });
  fake.select.mockReturnValue({ eq: fake.eq });
  fake.eq.mockReturnValue({ maybeSingle: fake.maybeSingle });
  fake.maybeSingle.mockResolvedValue({ data: active, error: null });
});

describe('requestUser account lifecycle guard (#356)', () => {
  it('keeps active accounts and restricts the profile lookup to the authenticated caller', async () => {
    expect(await requestUser(req('token'))).toEqual({ id: 'u1', email: user.email, anonymous: false });
    expect(fake.getUser).toHaveBeenCalledWith('token');
    expect(fake.from).toHaveBeenCalledWith('profiles');
    expect(fake.select).toHaveBeenCalledWith('deleted_at, suspended_at');
    expect(fake.eq).toHaveBeenCalledWith('id', 'u1');
  });

  it('permits a genuinely new OAuth account without a profile', async () => {
    fake.maybeSingle.mockResolvedValue({ data: null, error: null });
    expect(await requestUser(req('token'))).toMatchObject({ id: 'u1' });
  });

  it('keeps an active anonymous guest', async () => {
    fake.getUser.mockResolvedValue({ data: { user: { ...user, email: null, is_anonymous: true } }, error: null });
    expect(await requestUser(req('token'))).toEqual({ id: 'u1', email: null, anonymous: true });
  });

  it('rejects a deleted profile even when Auth recognizes the token', async () => {
    fake.maybeSingle.mockResolvedValue({ data: { ...active, deleted_at: '2026-12-12T00:00:00Z' }, error: null });
    expect(await requestUser(req('token'))).toBeNull();
  });

  it('rejects a suspended profile', async () => {
    fake.maybeSingle.mockResolvedValue({ data: { ...active, suspended_at: '2026-12-12T00:00:00Z' }, error: null });
    expect(await requestUser(req('token'))).toBeNull();
  });

  it('fails closed on profile read failure', async () => {
    fake.maybeSingle.mockResolvedValue({ data: null, error: { message: 'unavailable' } });
    expect(await requestUser(req('token'))).toBeNull();
  });

  it('does not access the database for absent or invalid credentials', async () => {
    expect(await requestUser(req())).toBeNull();
    expect(fake.getUser).not.toHaveBeenCalled();
    fake.getUser.mockResolvedValue({ data: { user: null }, error: { message: 'invalid token' } });
    expect(await requestUser(req('bad'))).toBeNull();
    expect(fake.from).not.toHaveBeenCalled();
  });
});
