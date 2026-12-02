import { paymobTestConfig } from '@/lib/server/paymob-test';

export async function GET() {
  const config = paymobTestConfig();
  if (!config) return new Response(null, { status: 404 });
  return new Response(null, {
    status: 303,
    headers: { Location: config.app + '/barber?paymob_test=return', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
}
