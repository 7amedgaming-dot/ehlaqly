import { paymobConfig } from '@/lib/server/paymob';

/** Back from Paymob's page: to the desk. The webhook, not this page, decides whether the plan was paid. */
export async function GET() {
  const config = paymobConfig();
  const to = (config?.app ?? '') + '/barber?paymob=return';
  return new Response(null, { status: 303, headers: { Location: to, 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' } });
}
