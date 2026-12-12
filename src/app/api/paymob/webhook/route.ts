import { admin } from '@/lib/server/otp';
import { paymobConfig, verifiedCallback } from '@/lib/server/paymob';

/** Paymob's transaction callback: signed (HMAC-SHA512); settles the plan invoice once. */
export async function POST(req: Request) {
  const config = paymobConfig();
  if (!config) return new Response(null, { status: 404 });
  const text = await req.text().catch(() => '');
  if (!text || text.length > 128_000) return new Response(null, { status: 400 });
  let body: unknown;
  try { body = JSON.parse(text); } catch { return new Response(null, { status: 400 }); }
  const callback = verifiedCallback(body, new URL(req.url).searchParams.get('hmac'), config);
  if (!callback) return new Response(null, { status: 401 });
  if ('ignored' in callback) return new Response(null, { status: 204 });
  const { error } = await admin().rpc('paymob_confirm_order', {
    p_order: callback.order, p_amount: callback.amount, p_transaction: callback.transaction,
  });
  if (error) console.error('paymob webhook: confirm failed', error.message);
  return new Response(null, { status: error ? 503 : 204 });   // 503: Paymob retries
}
