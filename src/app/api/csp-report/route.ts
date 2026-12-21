import { cspViolation } from '@/lib/csp';

export const dynamic = 'force-dynamic';

/**
 * Content-Security-Policy-Report-Only reports (L03-17). Logs one line per new violation kind
 * (directive + blocked origin + first path segment) to the server log, at most once an hour per
 * server instance, so a busy page does not flood the log. Nothing about the person is kept: no IP,
 * no query string, no ids. No database call.
 */
const MAX_BODY = 16_384;
const QUIET_MS = 60 * 60 * 1000;
const MAX_KINDS = 500;
const seen = new Map<string, number>();

export async function POST(req: Request) {
  const raw = await req.text().catch(() => '');
  if (!raw || raw.length > MAX_BODY) return new Response(null, { status: 400 });
  const v = cspViolation(raw);
  if (!v) return new Response(null, { status: 400 });
  const key = `${v.directive} ${v.blocked} ${v.page}`;
  const now = Date.now();
  const last = seen.get(key);
  if (last === undefined || now - last > QUIET_MS) {
    if (seen.size >= MAX_KINDS) seen.clear();
    seen.set(key, now);
    console.warn(`csp report-only: ${key}`);
  }
  return new Response(null, { status: 204 });
}
