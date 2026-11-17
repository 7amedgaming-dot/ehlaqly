import { NextRequest } from 'next/server';
import { status } from '@/lib/server/wa-verify';

/** Did the WhatsApp message for this check arrive? { verified, expired } — nothing else is shown. */
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const s = await status(req.nextUrl.searchParams.get('id') ?? '');
  if (!s) return Response.json({ error: 'not found' }, { status: 404 });
  return Response.json(s, { headers: { 'Cache-Control': 'no-store' } });
}
