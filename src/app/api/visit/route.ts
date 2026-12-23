import { admin, allow, clientIp } from '@/lib/server/otp';
import { isBot, visitOk } from '@/lib/visits';

export const dynamic = 'force-dynamic';

// V4 3.2: one visit by kind of device and source. Nothing about the person is stored; the IP is used only for the shared rate limit.
export async function POST(req: Request) {
  const b: unknown = await req.json().catch(() => null);
  if (!visitOk(b)) return new Response(null, { status: 400 });
  if (isBot(req.headers.get('user-agent'))) return new Response(null, { status: 204 });
  if (!(await allow('visit:' + clientIp(req.headers), 600, 60))) return new Response(null, { status: 429 });
  const { error } = await admin().rpc('site_visit_count', { p_device: b.device, p_source: b.source, p_first: b.first });
  if (error) console.error('visit count failed');
  return new Response(null, { status: error ? 503 : 204 });
}
