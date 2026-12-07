import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { createIntention, paymobConfig, signedString, verifiedCallback } from './paymob';

const base = {
  NEXT_PUBLIC_SITE_URL: 'https://staging.example.com', NEXT_PUBLIC_SUPABASE_URL: 'https://abc.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'x', PAYMOB_SECRET_KEY: 'sk_test_1', PAYMOB_PUBLIC_KEY: 'pk_test_1',
  PAYMOB_HMAC_SECRET: '0123456789abcdef0123', PAYMOB_INTEGRATION_IDS: '111, 222',
};

describe('Paymob config', () => {
  it('is on only with every variable, one mode, and never test keys on the production database', () => {
    expect(paymobConfig(base)).toMatchObject({ mode: 'test', methods: [111, 222], app: 'https://staging.example.com' });
    expect(paymobConfig({ ...base, PAYMOB_HMAC_SECRET: '' })).toBeNull();
    expect(paymobConfig({ ...base, PAYMOB_PUBLIC_KEY: 'pk_live_1' })).toBeNull();   // mixed modes
    expect(paymobConfig({ ...base, NEXT_PUBLIC_SUPABASE_URL: 'https://gpqklmywdycqwcrxexgv.supabase.co' })).toBeNull();
    expect(paymobConfig({ ...base, NEXT_PUBLIC_SUPABASE_URL: 'https://gpqklmywdycqwcrxexgv.supabase.co',
      PAYMOB_SECRET_KEY: 'sk_live_1', PAYMOB_PUBLIC_KEY: 'pk_live_1' })).toMatchObject({ mode: 'live' });
    expect(paymobConfig({ ...base, PAYMOB_INTEGRATION_IDS: '111,111' })).toBeNull();
    expect(paymobConfig({ ...base, NEXT_PUBLIC_SITE_URL: 'http://staging.example.com' })).toBeNull();
  });
});

const config = paymobConfig(base)!;
const tx = {
  amount_cents: 100000, created_at: '2026-12-07T10:00:00', currency: 'EGP', error_occured: false, has_parent_transaction: false,
  id: 555, integration_id: 111, is_3d_secure: true, is_auth: false, is_capture: false, is_refunded: false,
  is_standalone_payment: true, is_voided: false, order: { id: 777 }, owner: 9, pending: false,
  source_data: { pan: '2346', sub_type: 'MasterCard', type: 'card' }, success: true,
};
const sign = (t: Record<string, unknown>) => createHmac('sha512', base.PAYMOB_HMAC_SECRET).update(signedString(t)!).digest('hex');

describe('Paymob webhook', () => {
  it('accepts a correctly signed success and returns the order, transaction and amount', () => {
    expect(verifiedCallback({ type: 'TRANSACTION', obj: tx }, sign(tx), config)).toEqual({ order: 777, transaction: 555, amount: 100000 });
  });
  it('refuses a wrong or missing signature and a changed amount', () => {
    expect(verifiedCallback({ type: 'TRANSACTION', obj: tx }, null, config)).toBeNull();
    expect(verifiedCallback({ type: 'TRANSACTION', obj: tx }, 'a'.repeat(128), config)).toBeNull();
    expect(verifiedCallback({ type: 'TRANSACTION', obj: { ...tx, amount_cents: 1 } }, sign(tx), config)).toBeNull();
  });
  it('ignores a signed failure, refund, or an integration that is not ours', () => {
    for (const t of [{ ...tx, success: false }, { ...tx, is_refunded: true }, { ...tx, pending: true }, { ...tx, integration_id: 999 }]) {
      expect(verifiedCallback({ type: 'TRANSACTION', obj: t }, sign(t), config)).toEqual({ ignored: true });
    }
  });
});

describe('Paymob intention', () => {
  it('sends the amount in piasters with our webhook and returns the hosted checkout', async () => {
    let sent: Record<string, unknown> = {};
    const fake = (async (_url: string, init: RequestInit) => {
      sent = JSON.parse(String(init.body));
      return new Response(JSON.stringify({ intention_order_id: 777, client_secret: 'cs_1' }), { status: 200 });
    }) as unknown as typeof fetch;
    const r = await createIntention(config, { id: '7f9c2a1e-1111-4222-8333-944455556666', egp: 1000, plan_name: 'الاحترافي', free: false },
      { first_name: 'a', last_name: 'b', email: 'a@b.co', phone_number: '+201000000000' }, fake);
    expect(sent).toMatchObject({ amount: 100000, currency: 'EGP', payment_methods: [111, 222], notification_url: 'https://staging.example.com/api/paymob/webhook' });
    expect(r).toEqual({ orderId: 777, url: 'https://accept.paymob.com/unifiedcheckout/?publicKey=pk_test_1&clientSecret=cs_1' });
  });
});
