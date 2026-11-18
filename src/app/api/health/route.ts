/** Railway checks this before switching traffic to a new version. No database call: it must stay cheap. */
export const dynamic = 'force-dynamic';
export function GET() {
  return Response.json({ ok: true });
}
