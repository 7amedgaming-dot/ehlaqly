import 'server-only';
import { createHmac, timingSafeEqual } from 'node:crypto';

/**
 * Paymob online plan payments (server only). Off unless every variable is set; the keys never reach the browser.
 *  PAYMOB_SECRET_KEY   sk_live_… (or sk_test_… on a test database only)
 *  PAYMOB_PUBLIC_KEY   pk_live_… / pk_test_… (the same mode as the secret key)
 *  PAYMOB_HMAC_SECRET  signs the webhook
 *  PAYMOB_INTEGRATION_IDS  comma list of the integration ids to offer (card, wallet, Apple Pay …)
 *  NEXT_PUBLIC_SITE_URL    https origin the webhook and return pages live on
 * A test key on the production database is refused: a test card must never start a real plan.
 */
const gateway = 'https://accept.paymob.com';
const productionDatabase = 'gpqklmywdycqwcrxexgv.supabase.co';
export const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function origin(value: string | undefined): URL | null {
  try {
    const url = new URL(value ?? '');
    return url.protocol === 'https:' && url.href === url.origin + '/' ? url : null;
  } catch { return null; }
}

const positiveInteger = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;

export function paymobConfig(env: Record<string, string | undefined> = process.env) {
  const app = origin(env.NEXT_PUBLIC_SITE_URL);
  const db = origin(env.NEXT_PUBLIC_SUPABASE_URL);
  const secret = env.PAYMOB_SECRET_KEY ?? '';
  const publicKey = env.PAYMOB_PUBLIC_KEY ?? '';
  const hmac = env.PAYMOB_HMAC_SECRET ?? '';
  const methods = (env.PAYMOB_INTEGRATION_IDS ?? '').split(',').map((x) => Number(x.trim())).filter((x) => x !== 0);
  const live = secret.startsWith('sk_live_') && publicKey.startsWith('pk_live_');
  const test = secret.startsWith('sk_test_') && publicKey.startsWith('pk_test_');
  if (!app || !db || !(live || test) || (test && db.hostname === productionDatabase) || hmac.length < 16
    || !env.SUPABASE_SERVICE_ROLE_KEY || methods.length === 0 || methods.length > 6 || !methods.every(positiveInteger)
    || new Set(methods).size !== methods.length) return null;
  return { app: app.origin, secret, publicKey, hmac, methods, mode: live ? 'live' as const : 'test' as const };
}

export type PaymobConfig = NonNullable<ReturnType<typeof paymobConfig>>;
export type PlanInvoice = { id: string; egp: number; plan_name: string; free: boolean };
export type Payer = { first_name: string; last_name: string; email: string; phone_number: string };

/** Create a Paymob intention for the invoice; returns the Paymob order id and the hosted checkout URL. */
export async function createIntention(config: PaymobConfig, invoice: PlanInvoice, payer: Payer, fetcher: typeof fetch = fetch) {
  if (!uuid.test(invoice.id) || !Number.isSafeInteger(invoice.egp) || invoice.egp <= 0) throw new Error('Bad invoice');
  const amount = invoice.egp * 100;
  const response = await fetcher(gateway + '/v1/intention/', {
    method: 'POST',
    headers: { Authorization: 'Token ' + config.secret, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(10_000),
    redirect: 'error',
    body: JSON.stringify({
      amount, currency: 'EGP', payment_methods: config.methods, special_reference: invoice.id, expiration: 1800,
      items: [{ name: ('Ehlaqly – ' + invoice.plan_name).slice(0, 50), amount, quantity: 1 }],
      billing_data: { ...payer, apartment: 'NA', floor: 'NA', street: 'NA', building: 'NA', shipping_method: 'NA',
        postal_code: 'NA', city: 'NA', state: 'NA', country: 'EGY' },
      notification_url: config.app + '/api/paymob/webhook',
      redirection_url: config.app + '/api/paymob/return',
    }),
  });
  if (!response.ok) throw new Error('Paymob request failed');
  const { intention_order_id: orderId, client_secret: clientSecret } = await response.json() as Record<string, unknown>;
  if (!positiveInteger(orderId) || typeof clientSecret !== 'string' || !clientSecret) throw new Error('Unexpected Paymob response');
  const url = new URL('/unifiedcheckout/', gateway);
  url.searchParams.set('publicKey', config.publicKey);
  url.searchParams.set('clientSecret', clientSecret);
  return { orderId, url: url.href };
}

const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' ? v as Record<string, unknown> : {});

/** The fields Paymob signs on a transaction callback, in Paymob's order. */
export function signedString(tx: Record<string, unknown>): string | null {
  const order = record(tx.order);
  const source = record(tx.source_data);
  const values = [
    tx.amount_cents, tx.created_at, tx.currency, tx.error_occured, tx.has_parent_transaction, tx.id,
    tx.integration_id, tx.is_3d_secure, tx.is_auth, tx.is_capture, tx.is_refunded,
    tx.is_standalone_payment, tx.is_voided, order.id, tx.owner, tx.pending,
    source.pan, source.sub_type, source.type, tx.success,
  ];
  if (values.some((v) => v != null && !['string', 'number', 'boolean'].includes(typeof v))) return null;
  return values.map((v) => (v == null ? '' : String(v))).join('');
}

/**
 * A webhook body → the paid order, { ignored } for a signed callback that is not a clean success, or null when the
 * signature is missing or wrong.
 */
export function verifiedCallback(body: unknown, querySignature: string | null, config: PaymobConfig) {
  const { type, obj, hmac } = record(body);
  const tx = record(obj);
  const signature = querySignature ?? hmac;
  if (type !== 'TRANSACTION' || typeof signature !== 'string' || !/^[a-f0-9]{128}$/i.test(signature)) return null;
  const text = signedString(tx);
  if (text == null) return null;
  const signed = createHmac('sha512', config.hmac).update(text).digest();
  if (!timingSafeEqual(signed, Buffer.from(signature, 'hex'))) return null;
  const order = record(tx.order);
  if (!positiveInteger(order.id) || !positiveInteger(tx.id) || !positiveInteger(tx.amount_cents)
    || !positiveInteger(tx.integration_id) || !config.methods.includes(tx.integration_id) || tx.currency !== 'EGP'
    || tx.pending !== false || tx.success !== true || tx.error_occured !== false || tx.is_auth !== false
    || tx.has_parent_transaction !== false || tx.is_refunded !== false || tx.is_voided !== false) return { ignored: true } as const;
  return { order: order.id, transaction: tx.id, amount: tx.amount_cents };
}
