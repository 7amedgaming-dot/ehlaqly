import { afterEach, expect, it, vi } from 'vitest';
import { flushDueAccountDeletions } from './account-delete';

const { rpc, updateUserById, list, remove } = vi.hoisted(() => ({ rpc: vi.fn(), updateUserById: vi.fn(), list: vi.fn(), remove: vi.fn() }));
vi.mock('./otp', () => ({ admin: () => ({ rpc, auth: { admin: { updateUserById } }, storage: { from: () => ({ list, remove }) } }) }));

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

it('deletes the accounts whose recovery period ended: login banned, shop photos removed; a withdrawn one is skipped (R8.12)', async () => {
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', 'test');
  rpc.mockImplementation(async (name: string, args: { p_user?: string }) => {
    if (name === 'account_deletions_due') return { data: ['u1', 'u2'], error: null };
    if (name === 'account_delete_due') return { data: args.p_user === 'u1' ? { already: false, shops: ['s1'], photos: [] } : null, error: null };
    return { data: null, error: null };
  });
  updateUserById.mockResolvedValue({ error: null });
  list.mockResolvedValue({ data: [{ name: 'a.jpg' }], error: null });
  remove.mockResolvedValue({ error: null });
  await flushDueAccountDeletions();
  expect(updateUserById).toHaveBeenCalledTimes(1);
  expect(updateUserById).toHaveBeenCalledWith('u1', expect.objectContaining({ email: 'deleted-u1@deleted.ehlaqly.app', ban_duration: '876000h' }));
  expect(remove).toHaveBeenCalledWith(['s1/a.jpg']);
});

it('does nothing without the server key', async () => {
  vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', '');
  await flushDueAccountDeletions();
  expect(rpc).not.toHaveBeenCalled();
});
