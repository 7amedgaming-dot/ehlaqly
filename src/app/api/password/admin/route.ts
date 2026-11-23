import { NextRequest } from 'next/server';
import { admin, allow, clientIp, devEcho, userIdForLogin } from '@/lib/server/otp';
import { emailOk, mailOn, normEmail, sendResetLink } from '@/lib/server/mail';
import { SITE } from '@/lib/site';

/**
 * «نسيت كلمة المرور» for admin accounts: { email } → a one-time Supabase recovery link by e-mail,
 * only when that address belongs to an admin. The answer is the same either way (no hint whether
 * the address exists), the time taken is padded, and it is rate-limited per IP and per address.
 * The link opens /auth/reset, which checks it with Supabase (valid, not used, not expired).
 */
const SAME = { ok: true, message: 'لو الإيميل ده تبع حساب إدارة، هيوصلك عليه لينك تغيير كلمة السر خلال دقايق.' };
const MIN_MS = 1200;

export async function POST(req: NextRequest) {
  const started = Date.now();
  const pad = async () => { const left = MIN_MS - (Date.now() - started); if (left > 0) await new Promise((r) => setTimeout(r, left)); };
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !mailOn()) return Response.json({ error: 'الاسترجاع بالإيميل مش متاح دلوقتي. كلّم الدعم.' }, { status: 503 });

  const body = (await req.json().catch(() => ({}))) as { email?: string };
  const email = normEmail(String(body.email ?? ''));
  if (!emailOk(email)) return Response.json({ error: 'اكتب إيميل صحيح.' }, { status: 400 });

  const ip = clientIp(req.headers);
  if (!(await allow(`admreset:ip:${ip}`, 900, 5)) || !(await allow(`admreset:em:${email}`, 3600, 3))) {
    await pad();
    return Response.json({ error: 'طلبات كتير. استنى شوية وجرّب تاني.' }, { status: 429 });
  }

  let devLink: string | undefined;
  try {
    const uid = await userIdForLogin(email);
    const db = admin();
    const role = uid ? ((await db.from('profiles').select('role').eq('id', uid).maybeSingle()).data as { role: string } | null)?.role : null;
    if (uid && role === 'admin') {
      const { data, error } = await db.auth.admin.generateLink({ type: 'recovery', email });
      const hashed = data?.properties?.hashed_token;
      if (error || !hashed) console.error('admin reset: link failed');
      else {
        // never build the link from the request's Host header (it could point the e-mail at another site)
        const base = devEcho() ? new URL(req.url).origin : SITE;
        const link = `${base}/auth/reset?token_hash=${encodeURIComponent(hashed)}`;
        if (devEcho()) devLink = link;   // local testing only, never on Railway/Vercel
        else await sendResetLink(email, link);
      }
    }
  } catch { console.error('admin reset failed'); }

  await pad();
  return Response.json(devLink ? { ...SAME, devLink } : SAME, { headers: { 'Cache-Control': 'no-store' } });
}
