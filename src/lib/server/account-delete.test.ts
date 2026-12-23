import { afterEach, expect, it, vi } from 'vitest';
import { flushDueAccountDeletions, retireAuthLogin } from './account-delete';

const { rpc, updateUserById, deleteUser, getUserById, list, remove } = vi.hoisted(() => ({
  rpc: vi.fn(),
  updateUserById: vi.fn(),
  deleteUser: vi.fn(),
  getUserById: vi.fn(),
  list: vi.fn(),
  remove: vi.fn(),
}));
vi.mock('./otp', () => ({
  admin: () => ({
    rpc,
    from: () => ({ select: () => ({ in: async () => ({ data: [{ id: 'd1' }], error: null }) }) }),
    auth: { admin: { updateUserById, deleteUser, getUserById } },
    storage: { from: () => ({ list, remove }) },
  }),
}));

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

it('soft-deletes accounts whose recovery period ended, detaching identities and removing shop photos (R8.12, #356)', async () => {
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test');
  rpc.mockImplementation(async (name: string, args: { p_user?: string }) => {
    if (name === 'account_deletions_due') return { data: ['u1', 'u2'], error: null };
    if (name === 'account_delete_due') return { data: args.p_user === 'u1' ? { already: false, shops: ['s1'], photos: [] } : null, error: null };
    return { data: null, error: null };
  });
  updateUserById.mockResolvedValue({ error: null });
  deleteUser.mockResolvedValue({ data: { user: { id: 'u1' } }, error: null });
  list.mockResolvedValue({ data: [{ name: 'a.jpg' }], error: null });
  remove.mockResolvedValue({ error: null });
  await flushDueAccountDeletions();
  expect(deleteUser).toHaveBeenCalledTimes(1);
  expect(deleteUser).toHaveBeenCalledWith('u1', true);
  expect(updateUserById).toHaveBeenCalledWith('u1', { user_metadata: { name: null, phone: null, role: null, deleted: true } });
  expect(remove).toHaveBeenCalledWith(['s1/a.jpg', 'd1/a.jpg']);   // d1: uploaded by the team before the claim
});

it('treats an already soft-deleted user as an idempotent retry (#356)', async () => {
  const db = { auth: { admin: { updateUserById, deleteUser, getUserById } } } as unknown as Parameters<typeof retireAuthLogin>[0];
  updateUserById.mockResolvedValue({ error: { status: 404 } });
  deleteUser.mockResolvedValue({ data: { user: null }, error: { status: 404, code: 'user_not_found' } });
  expect(await retireAuthLogin(db, 'u1')).toBe(true);

  deleteUser.mockResolvedValue({ data: { user: null }, error: { status: 500, code: 'unexpected' } });
  getUserById.mockResolvedValue({ data: { user: { id: 'u1', deleted_at: '2026-12-12T00:00:00Z' } }, error: null });
  expect(await retireAuthLogin(db, 'u1')).toBe(true);

  getUserById.mockResolvedValue({ data: { user: { id: 'u1', deleted_at: null } }, error: null });
  expect(await retireAuthLogin(db, 'u1')).toBe(false);
});

it('does nothing without the server key', async () => {
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
  await flushDueAccountDeletions();
  expect(rpc).not.toHaveBeenCalled();
});
