import { admin, allow, clientIp } from '@/lib/server/otp';
import { lpKindOk, lpSectionOk } from '@/lib/lp';

export const dynamic = 'force-dynamic';

// Landing CTA counter (LP3-01). Stores only day + kind + section; the IP is used only for the shared rate limit.
export async function POST(req: Request) {
  const body = await req.json().catch(() => null) as { kind?: unknown; section?: unknown } | null;
  if (!body || !lpKindOk(body.kind) || !lpSectionOk(body.section)) return new Response(null, { status: 400 });
  if (!(await allow('lp:' + clientIp(req.headers), 600, 60))) return new Response(null, { status: 429 });
  const { error } = await admin().rpc('landing_cta_count', { p_kind: body.kind, p_section: body.section });
  if (error) console.error('landing count failed');
  return new Response(null, { status: error ? 503 : 204 });
}
