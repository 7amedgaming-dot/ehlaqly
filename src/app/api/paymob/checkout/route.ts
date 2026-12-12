import { requestUser, tokenHeaders } from '@/lib/server/accounts';
import { admin } from '@/lib/server/otp';
import { createIntention, paymobConfig, uuid, type PlanInvoice } from '@/lib/server/paymob';

const failure = (error: string, status: number) => Response.json({ error }, { status, headers: tokenHeaders });
const unavailable = 'الدفع بالكارت أو المحفظة مش متاح دلوقتي. استخدم فودافون كاش أو إنستاباي.';

async function owner(req: Request, shopId: string) {
  const user = await requestUser(req);
  if (!user || user.anonymous || !uuid.test(shopId)) return null;
  const { data } = await admin().from('shops').select('id').eq('id', shopId).eq('owner_id', user.id).is('deleted_at', null).maybeSingle();
  return data ? user : null;
}

/** Is online payment offered? (No keys are sent; only true / false.) */
export async function GET() {
  return Response.json({ available: !!paymobConfig() }, { headers: tokenHeaders });
}

/** The owner pays a plan online: a plan invoice marked Paymob, then Paymob's hosted checkout. */
export async function POST(req: Request) {
  const config = paymobConfig();
  if (!config) return failure(unavailable, 404);
  const input = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!input || typeof input.shop !== 'string' || typeof input.plan !== 'string' || !/^[a-z0-9_-]{1,40}$/.test(input.plan)
    || !['month', 'year'].includes(input.cycle as string) || (input.coupon != null && (typeof input.coupon !== 'string' || input.coupon.length > 20))) {
    return failure('بيانات الاشتراك ناقصة.', 400);
  }
  const user = await owner(req, input.shop).catch(() => null);
  if (!user) return failure('مش مسموح.', 403);
  const db = admin();
  const { data, error } = await db.rpc('paymob_create_order', {
    p_user: user.id, p_shop: input.shop, p_plan: input.plan, p_cycle: input.cycle, p_coupon: input.coupon ?? null,
  });
  if (error || !data) return failure(error?.code === 'P0001' ? error.message : unavailable, 409);
  const invoice = data as PlanInvoice;
  if (invoice.free) return Response.json({ free: true }, { headers: tokenHeaders });
  const { data: prof } = await db.from('profiles').select('full_name, phone').eq('id', user.id).maybeSingle();
  const name = (prof?.full_name ?? '').trim().split(/\s+/);
  try {
    const checkout = await createIntention(config, invoice, {
      first_name: (name[0] || 'Ehlaqly').slice(0, 40), last_name: (name.slice(1).join(' ') || 'Barber').slice(0, 40),
      email: user.email && !/@(phone|demo)\.ehlaqly\.app$/.test(user.email) ? user.email : 'billing@ehlaqly.com',
      phone_number: prof?.phone || '+201000000000',
    });
    const bound = await db.rpc('paymob_bind_order', { p_invoice: invoice.id, p_shop: input.shop, p_order: checkout.orderId });
    if (bound.error || bound.data !== true) { console.error('paymob checkout: bind failed', bound.error?.message ?? 'refused'); return failure(unavailable, 409); }
    return Response.json({ url: checkout.url }, { headers: tokenHeaders });
  } catch (e) {
    console.error('paymob checkout: intention failed', (e as Error).message);
    // the invoice stays pending and is replaced by the next order; nothing is marked paid
    return failure('مقدرناش نفتح صفحة الدفع. جرّب تاني.', 502);
  }
}
