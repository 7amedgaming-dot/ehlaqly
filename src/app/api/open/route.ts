import { admin, allow, clientIp } from '@/lib/server/otp';
import { isBot } from '@/lib/visits';
import { OPEN_KINDS } from '@/lib/open-now';

export const dynamic = 'force-dynamic';

// Admin 4.0 (4.2أ): one open device, by kind only. Nothing about the person is stored; the IP is used only for the shared rate limit.
export async function POST(req: Request) {
  const b = (await req.json().catch(() => null)) as { kind?: unknown } | null;
  const kind = OPEN_KINDS.find((k) => k === b?.kind);
  if (!kind) return new Response(null, { status: 400 });
  if (isBot(req.headers.get('user-agent'))) return new Response(null, { status: 204 });
  // shortcut: about 200 open devices per IP; raise it if a mobile network shares one IP among more
  if (!(await allow('open:' + clientIp(req.headers), 600, 400))) return new Response(null, { status: 429 });
  const { error } = await admin().rpc('open_now_count', { p_kind: kind });
  if (error) console.error('open count failed');
  return new Response(null, { status: error ? 503 : 204 });
}
