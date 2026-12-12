import { userClient } from '@/app/api/booking-chat/user';
import { buildMarketingRequestQuote } from '@/lib/marketing-request';
import { UUID_RE } from '@/lib/server/db-down';

export const dynamic = 'force-dynamic';
const reply = (body: object, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** Interim marketing enquiry intake: existing private support inbox, never a paid order. */
export async function POST(req: Request) {
  const me = await userClient(req);
  if (!me) return reply({ error: 'sign_in_required' }, 401);
  const input: unknown = await req.json().catch(() => null);
  if (!input || typeof input !== 'object' || Array.isArray(input)) return reply({ error: 'invalid_request' }, 400);
  const x = input as Record<string, unknown>;
  if (typeof x.shopId !== 'string' || !UUID_RE.test(x.shopId) ||
      typeof x.requestKey !== 'string' || !UUID_RE.test(x.requestKey)) return reply({ error: 'invalid_request' }, 400);
  let quote;
  try { quote = buildMarketingRequestQuote(x.request); } catch { return reply({ error: 'invalid_request' }, 400); }
  if (quote.kind === 'promotion') return reply({ error: 'not_available' }, 400);
  const shops = await me.db.rpc('my_shops');
  if (shops.error || !Array.isArray(shops.data)) return reply({ error: 'try_again' }, 503);
  if (!shops.data.some((s: { id?: string; owner?: boolean } | null) => s !== null && s.id === x.shopId && s.owner === true)) return reply({ error: 'not_allowed' }, 403);
  const body = [
    'Marketing enquiry — not an order or payment confirmation.',
    'Shop ID: ' + x.shopId,
    'Service: ' + quote.kind + ' / ' + quote.packageKey,
    'Estimated total: ' + (quote.amountPiastres / 100).toFixed(2) + ' EGP',
    'Duration: ' + quote.durationDays + ' days',
    ...(quote.kind === 'meta' ? ['Daily ad budget: ' + (x.request as {dailyEgp: number}).dailyEgp + ' EGP'] : []),
  ].join('\n');
  // The existing RPC independently enforces authentication, idempotency, private access and rate limits.
  const result = await me.db.rpc('support_ticket_create', {
    p_key: x.requestKey, p_subject: 'Marketing enquiry: ' + quote.kind + ' / ' + quote.packageKey, p_body: body,
  });
  if (result.error || typeof result.data !== 'string') return reply({ error: 'try_again' }, 503);
  return reply({ enquiryId: result.data, estimateOnly: true });
}
