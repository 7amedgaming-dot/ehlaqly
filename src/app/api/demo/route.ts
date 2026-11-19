import { createClient } from '@supabase/supabase-js';
import { DEMO_EMAIL, demoOn, isDemoLogin } from '@/lib/demo-login';
import { admin, allow, clientIp } from '@/lib/server/otp';

/**
 * Demo sign-in: { phone: '0000', password: '0000' } → a session for the demo account «تيست».
 * The server makes a one-time sign-in link for that account and uses it at once, so the account's
 * real password is never needed. Nothing else can be opened this way. Off when DEMO_LOGIN=0.
 */
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL, anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!demoOn() || !url || !anon) return Response.json({ error: 'الحساب التجريبي مقفول.' }, { status: 404 });
  if (!(await allow('demo:' + clientIp(req.headers), 900, 20))) return Response.json({ error: 'محاولات كتير. استنى شوية وجرّب تاني.' }, { status: 429 });
  const body = (await req.json().catch(() => ({}))) as { phone?: string; password?: string };
  if (!isDemoLogin(String(body.phone ?? ''), String(body.password ?? ''))) return Response.json({ error: 'الرقم أو كلمة السر مش مظبوطين.' }, { status: 400 });

  const { data, error } = await admin().auth.admin.generateLink({ type: 'magiclink', email: DEMO_EMAIL });
  const hashed = data?.properties?.hashed_token;
  if (error || !hashed) { console.error('demo: link failed'); return Response.json({ error: 'الحساب التجريبي مش جاهز.' }, { status: 503 }); }
  const pub = createClient(url, anon, { auth: { persistSession: false, autoRefreshToken: false } });
  const v = await pub.auth.verifyOtp({ type: 'magiclink', token_hash: hashed });
  const s = v.data.session;
  if (v.error || !s) { console.error('demo: verify failed'); return Response.json({ error: 'الحساب التجريبي مش جاهز.' }, { status: 503 }); }
  return Response.json({ access_token: s.access_token, refresh_token: s.refresh_token }, { headers: { 'Cache-Control': 'no-store' } });
}
