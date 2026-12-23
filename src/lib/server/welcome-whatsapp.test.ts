import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { flushShopWelcomes } from './welcome-whatsapp';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('./otp', () => ({ admin: () => ({ rpc }) }));

const answer = (status: number, message: string) => new Response(JSON.stringify({ status, message }), { status });
const finished = () => rpc.mock.calls.filter(([fn]) => fn === 'finish_shop_welcome');
beforeEach(() => {
  rpc.mockReset().mockImplementation(async (fn) => ({ data: fn === 'claim_shop_welcomes' ? [{ id: 's1', phone: '+201012345678', name: '', shop: 'صالون\n  سيد' }] : null }));
  for (const [k, v] of Object.entries({ BEON_API_KEY: 'test-token', BEON_CHANNEL_ID: '7', BEON_WELCOME_TEMPLATE_ID: '55' })) vi.stubEnv(k, v);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

it('stays off, and claims nothing, until the template number is set', async () => {
  vi.stubEnv('BEON_WELCOME_TEMPLATE_ID', '');
  const f = vi.spyOn(globalThis, 'fetch');
  await flushShopWelcomes();
  expect(rpc).not.toHaveBeenCalled();
  expect(f).not.toHaveBeenCalled();
});

it('sends the template with clean values and closes the message', async () => {
  const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(answer(200, 'Message sent.'));
  await flushShopWelcomes();
  expect(JSON.parse(String(f.mock.calls[0][1]!.body))).toEqual({ phoneNumber: '+201012345678', name: 'كابتن', template_id: 55, template_vars: ['كابتن', 'صالون سيد'] });
  expect(finished()).toEqual([['finish_shop_welcome', { p_shop: 's1' }]]);
});

it('a refusal is tried again later; no answer is not, so nobody gets it twice', async () => {
  const f = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(answer(403, 'Your marketing templates limit is exhausted.'));
  await flushShopWelcomes();
  expect(finished()).toHaveLength(0);
  f.mockRejectedValueOnce(new Error('timeout'));
  await flushShopWelcomes();
  expect(finished()).toHaveLength(1);
});
