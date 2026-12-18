import { admin, allow, clientIp } from '@/lib/server/otp';
import { lpKindOk, lpSectionOk, lpVitalOk } from '@/lib/lp';

export const dynamic = 'force-dynamic';

// Landing counters (LP3-01): CTA clicks by kind + section, Web Vitals by metric + rating.
// Nothing about the person is stored; the IP is used only for the shared rate limit.
export async function POST(req: Request) {
  const b = await req.json().catch(() => null) as { kind?: unknown; section?: unknown; metric?: unknown; rating?: unknown } | null;
  const cta = !!b && lpKindOk(b.kind) && lpSectionOk(b.section);
  const vital = !!b && !cta && lpVitalOk(b.metric, b.rating);
  if (!cta && !vital) return new Response(null, { status: 400 });
  if (!(await allow('lp:' + clientIp(req.headers), 600, 60))) return new Response(null, { status: 429 });
  const { error } = cta
    ? await admin().rpc('landing_cta_count', { p_kind: b!.kind, p_section: b!.section })
    : await admin().rpc('landing_vital_count', { p_metric: b!.metric, p_rating: b!.rating });
  if (error) console.error('landing count failed');
  return new Response(null, { status: error ? 503 : 204 });
}
