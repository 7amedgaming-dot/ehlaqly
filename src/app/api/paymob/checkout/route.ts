import { requestUser, tokenHeaders } from '@/lib/server/accounts';
import { admin } from '@/lib/server/otp';
import { createPaymobTestIntention, paymobTestConfig, type TestInvoice } from '@/lib/server/paymob-test';

const failure = (error: string, status: number) => Response.json({ error }, { status, headers: tokenHeaders });
const unavailable = 'دفع Paymob التجريبي مش متاح دلوقتي.';

async function permitted(req: Request, shopId: string) {
  const user = await requestUser(req);
  if (!user || user.anonymous) return null;
  const { data } = await admin().from('shops').select('id').eq('id', shopId)
    .eq('owner_id', user.id).is('deleted_at', null).maybeSingle();
  return data ? user : null;
}

export async function GET(req: Request) {
  const config = paymobTestConfig();
  const shop = new URL(req.url).searchParams.get('shop');
  const available = !!config && shop === config.shopId && !!(await permitted(req, config.shopId).catch(() => null));
  return Response.json({ available }, { headers: tokenHeaders });
}

export async function POST(req: Request) {
  const config = paymobTestConfig();
  if (!config) return failure(unavailable, 404);
  const input = await req.json().catch(() => null);
  if (!input || input.shop !== config.shopId || typeof input.plan !== 'string' || !/^[a-z0-9_-]{1,40}$/.test(input.plan)
    || !['month', 'year'].includes(input.cycle) || (input.coupon != null && (typeof input.coupon !== 'string' || input.coupon.length > 20))) {
    return failure('بيانات الاشتراك ناقصة أو المحل ده مش متاح للاختبار.', 400);
  }
  const user = await permitted(req, config.shopId).catch(() => null);
  if (!user) return failure(unavailable, 403);
  const db = admin();
  const { data, error } = await db.rpc('paymob_test_create_order', {
    p_user: user.id, p_shop: config.shopId, p_plan: input.plan, p_cycle: input.cycle, p_coupon: input.coupon ?? null,
  });
  if (error || !data) return failure(error?.code === 'P0001' ? error.message : unavailable, 409);
  const invoice = data as TestInvoice;
  if (invoice.free) return Response.json({ free: true }, { headers: tokenHeaders });

  try {
    const checkout = await createPaymobTestIntention(config, invoice);
    const bound = await db.rpc('paymob_test_bind_order', {
      p_invoice: invoice.id, p_shop: config.shopId, p_order: checkout.orderId,
    });
    if (bound.error || bound.data !== true) return failure(unavailable, 409);
    return Response.json({ url: checkout.url }, { headers: tokenHeaders });
  } catch {
    // The invoice stays retryable. Checkout can replace it without marking it as paid.
    return failure('مقدرناش نفتح صفحة Paymob التجريبية. جرّب تاني.', 502);
  }
}
