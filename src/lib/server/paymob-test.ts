import { createHmac, timingSafeEqual } from 'node:crypto';

const gateway = 'https://accept.paymob.com';
const productionDatabase = 'gpqklmywdycqwcrxexgv.supabase.co';
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function origin(value: string | undefined): URL | null {
  try {
    const url = new URL(value ?? '');
    return url.protocol === 'https:' && url.href === url.origin + '/' ? url : null;
  } catch { return null; }
}

export function paymobTestConfig(env: Record<string, string | undefined> = process.env) {
  const app = origin(env.PAYMOB_TEST_ORIGIN);
  const db = origin(env.NEXT_PUBLIC_SUPABASE_URL);
  const testDb = origin(env.PAYMOB_TEST_SUPABASE_URL);
  const shopId = env.PAYMOB_TEST_SHOP_ID ?? '';
  const secret = env.PAYMOB_TEST_SECRET_KEY ?? '';
  const publicKey = env.PAYMOB_TEST_PUBLIC_KEY ?? '';
  const hmac = env.PAYMOB_TEST_HMAC_SECRET ?? '';
  const methods = [Number(env.PAYMOB_TEST_CARD_ID), Number(env.PAYMOB_TEST_WALLET_ID)];
  if (!app || app.hostname === 'ehlaqly.com' || app.hostname === 'www.ehlaqly.com'
    || !db || db.hostname === productionDatabase || db.origin !== testDb?.origin
    || !uuid.test(shopId) || !secret.startsWith('sk_test_') || !publicKey.startsWith('pk_test_')
    || !hmac || !env.SUPABASE_SERVICE_ROLE_KEY || methods[0] === methods[1]
    || !methods.every(positiveInteger)) return null;
  return { app: app.origin, shopId, secret, publicKey, hmac, methods };
}

type Config = NonNullable<ReturnType<typeof paymobTestConfig>>;
export type TestInvoice = { id: string; egp: number; plan_name: string; free: boolean };

export async function createPaymobTestIntention(config: Config, invoice: TestInvoice) {
  const amount = invoice.egp * 100;
  const response = await fetch(gateway + '/v1/intention/', {
    method: 'POST',
    headers: { Authorization: 'Token ' + config.secret, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(10_000),
    redirect: 'error',
    body: JSON.stringify({
      amount, currency: 'EGP', payment_methods: config.methods, special_reference: invoice.id,
      expiration: 900,
      items: [{ name: 'Ehlaqly – ' + invoice.plan_name, amount, quantity: 1 }],
      billing_data: {
        first_name: 'Ehlaqly', last_name: 'Test', email: 'paymob-test@example.com',
        phone_number: '+201000000000', apartment: 'NA', floor: 'NA', street: 'NA',
        building: 'NA', shipping_method: 'NA', postal_code: 'NA', city: 'NA', state: 'NA', country: 'EGY',
      },
      notification_url: config.app + '/api/paymob/webhook',
      redirection_url: config.app + '/api/paymob/return',
    }),
  });
  if (!response.ok) throw new Error('Paymob test request failed');
  const { intention_order_id: orderId, client_secret: clientSecret } = await response.json();
  if (!positiveInteger(orderId) || typeof clientSecret !== 'string' || !clientSecret) {
    throw new Error('Unexpected Paymob test response');
  }
  const url = new URL('/unifiedcheckout/', gateway);
  url.searchParams.set('publicKey', config.publicKey);
  url.searchParams.set('clientSecret', clientSecret);
  return { orderId, url: url.href };
}

function positiveInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? value as Record<string, unknown> : {};
}

export function verifiedPaymobTestCallback(body: unknown, querySignature: string | null, config: Config) {
  const { type, obj, hmac } = record(body);
  const tx = record(obj);
  const order = record(tx.order);
  const source = record(tx.source_data);
  const signature = querySignature ?? hmac;
  if (type !== 'TRANSACTION' || typeof signature !== 'string' || !/^[a-f0-9]{128}$/i.test(signature)) return null;
  const values = [
    tx.amount_cents, tx.created_at, tx.currency, tx.error_occured, tx.has_parent_transaction, tx.id,
    tx.integration_id, tx.is_3d_secure, tx.is_auth, tx.is_capture, tx.is_refunded,
    tx.is_standalone_payment, tx.is_voided, order.id, tx.owner, tx.pending,
    source.pan, source.sub_type, source.type, tx.success,
  ];
  if (values.some(value => value != null && !['string', 'number', 'boolean'].includes(typeof value))) return null;
  const signed = createHmac('sha512', config.hmac).update(values.join('')).digest();
  if (!timingSafeEqual(signed, Buffer.from(signature, 'hex'))) return null;
  if (!positiveInteger(order.id) || !positiveInteger(tx.id) || !positiveInteger(tx.amount_cents)
    || !positiveInteger(tx.integration_id) || !config.methods.includes(tx.integration_id) || tx.currency !== 'EGP'
    || tx.pending !== false || tx.success !== true || tx.error_occured !== false || tx.is_auth !== false
    || tx.has_parent_transaction !== false || tx.is_refunded !== false || tx.is_voided !== false) return { ignored: true } as const;
  return { order: order.id, transaction: tx.id, amount: tx.amount_cents };
}
