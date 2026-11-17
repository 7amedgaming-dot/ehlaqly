import { NextRequest } from 'next/server';
import { extractCode, incomingMessages, markVerified, replyOk, signatureOk } from '@/lib/server/wa-verify';

/**
 * Meta WhatsApp Cloud API webhook.
 *  GET  — Meta's one-time handshake: echoes hub.challenge when hub.verify_token matches WHATSAPP_VERIFY_TOKEN.
 *  POST — incoming messages. The body must carry Meta's signature (app secret); then every text with a
 *         6-digit code verifies the open check for the sender's number. Always answers 200 quickly.
 */
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const p = req.nextUrl.searchParams;
  const token = process.env.WHATSAPP_VERIFY_TOKEN;
  if (token && p.get('hub.mode') === 'subscribe' && p.get('hub.verify_token') === token) {
    return new Response(p.get('hub.challenge') ?? '', { status: 200, headers: { 'Content-Type': 'text/plain' } });
  }
  return new Response('forbidden', { status: 403 });
}

export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!signatureOk(raw, req.headers.get('x-hub-signature-256'), process.env.WHATSAPP_APP_SECRET || '')) {
    return new Response('bad signature', { status: 401 });
  }
  let payload: unknown;
  try { payload = JSON.parse(raw); } catch { return new Response('ok'); }
  for (const m of incomingMessages(payload)) {
    const code = extractCode(m.text);
    if (!code) continue;
    if (await markVerified(m.phone, code)) await replyOk(m.phone);
  }
  return new Response('ok');
}
