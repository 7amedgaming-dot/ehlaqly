import { createHmac } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPaymobTestIntention, paymobTestConfig, verifiedPaymobTestCallback } from './paymob-test';

const env = {
  PAYMOB_TEST_ORIGIN: 'https://staging.example.com',
  NEXT_PUBLIC_SUPABASE_URL: 'https://staging.supabase.co',
  PAYMOB_TEST_SUPABASE_URL: 'https://staging.supabase.co',
  PAYMOB_TEST_SHOP_ID: '00000000-0000-0000-0000-000000000001',
  PAYMOB_TEST_SECRET_KEY: 'sk_test_fixture',
  PAYMOB_TEST_PUBLIC_KEY: 'pk_test_fixture',
  PAYMOB_TEST_HMAC_SECRET: 'fixture',
  SUPABASE_SERVICE_ROLE_KEY: 'fixture',
  PAYMOB_TEST_CARD_ID: '4097558',
  PAYMOB_TEST_WALLET_ID: '4097559',
};
const config = paymobTestConfig(env)!;
const obj = {
  amount_cents: 100000, created_at: '2024-06-13T11:33:44.592345', currency: 'EGP', error_occured: false,
  has_parent_transaction: false, id: 192036465, integration_id: 4097558, is_3d_secure: true,
  is_auth: false, is_capture: false, is_refunded: false, is_standalone_payment: true,
  is_voided: false, order: { id: 217503754 }, owner: 302852, pending: false,
  source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' }, success: true,
};
const signature = createHmac('sha512', env.PAYMOB_TEST_HMAC_SECRET)
  .update('1000002024-06-13T11:33:44.592345EGPfalsefalse1920364654097558truefalsefalsefalsetruefalse217503754302852false2346MasterCardcardtrue')
  .digest('hex');

afterEach(() => vi.unstubAllGlobals());

describe('Paymob test API', () => {
  it('allows test credentials and a separately configured database only', () => {
    expect(config).toBeTruthy();
    expect(paymobTestConfig({ ...env, PAYMOB_TEST_SECRET_KEY: 'sk_live_fixture' })).toBeNull();
    expect(paymobTestConfig({ ...env, PAYMOB_TEST_ORIGIN: 'https://ehlaqly.com' })).toBeNull();
    const prod = 'https://gpqklmywdycqwcrxexgv.supabase.co';
    expect(paymobTestConfig({ ...env, NEXT_PUBLIC_SUPABASE_URL: prod, PAYMOB_TEST_SUPABASE_URL: prod })).toBeNull();
    expect(paymobTestConfig({ ...env, PAYMOB_TEST_SUPABASE_URL: 'https://different.supabase.co' })).toBeNull();
  });

  it('verifies the documented HMAC fields and refuses a changed order or amount', () => {
    const verify = (data: unknown, conf = config) => verifiedPaymobTestCallback({ type: 'TRANSACTION', obj: data }, signature, conf);
    expect(verify(obj)).toEqual({ order: 217503754, transaction: 192036465, amount: 100000 });
    expect(verify({ ...obj, amount_cents: 1 })).toBeNull();
    expect(verify({ ...obj, order: { id: 1 } })).toBeNull();
    expect(verify(obj, { ...config, methods: [1, 2] })).toEqual({ ignored: true });
  });

  it('uses the database price in piastres, test method IDs and the configured callback origin', async () => {
    const fetcher = vi.fn(async (url: string, options: RequestInit) => {
      expect(url).toBe('https://accept.paymob.com/v1/intention/');
      expect(options.headers).toMatchObject({ Authorization: 'Token sk_test_fixture' });
      expect(JSON.parse(String(options.body))).toMatchObject({
        amount: 10500, currency: 'EGP', payment_methods: [4097558, 4097559],
        notification_url: 'https://staging.example.com/api/paymob/webhook',
        redirection_url: 'https://staging.example.com/api/paymob/return',
      });
      return Response.json({ intention_order_id: 789, client_secret: 'test+token' });
    });
    vi.stubGlobal('fetch', fetcher);
    const intention = await createPaymobTestIntention(config, { id: env.PAYMOB_TEST_SHOP_ID, egp: 105, plan_name: 'Pro', free: false });
    expect(intention.orderId).toBe(789);
    expect(new URL(intention.url).searchParams.get('clientSecret')).toBe('test+token');
  });
});
