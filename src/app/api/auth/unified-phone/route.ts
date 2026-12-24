import { randomBytes } from 'node:crypto';
import { PW_MAX, PW_MIN } from '@/lib/password';
import { isE164, phoneLogin, profilePhone } from '@/lib/phone';
import { admin, allow, checkCode, clientIp, otpOn } from '@/lib/server/otp';
import { reverseOn } from '@/lib/server/wa-verify';
import { mergeGuests, passwordGrant, phoneOwner } from '@/lib/server/accounts';
import { acceptedTerms, NEED_TERMS, TERMS_VERSION } from '@/lib/terms';
import { canPhoneLogin, makeRegistrationProof, readRegistrationProof } from '@/lib/server/phone-registration-proof';

export const dynamic = 'force-dynamic';
const enabled = () => process.env.UNIFIED_PHONE_LOGIN === '1' && !!process.env.OTP_SECRET && otpOn() && !reverseOn();
const reply = (body: object, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const unavailable = () => reply({ error: 'مقدرناش نكمل دلوقتي. جرّب تاني.' }, 503);
const legacy = () => reply({ error: 'كمّل بطريقة الدخول الحالية لحسابك.', legacy: true }, 409);
type Body = { action?: string; phone?: string; code?: string; proof?: string; name?: string; role?: string; password?: string; accept?: boolean };

export async function GET() { return reply({ enabled: enabled() }); }

// phoneOwner: a lookup failure, a tombstone or an unverified alias is never a free phone. A guest («دخول سريع») that
// proved the number doesn't own it: the person makes the account and the guest's bookings move to it (mergeGuests).
// No account existence is returned before OTP verification.
async function eligibleRole(id: string, phone: string): Promise<'customer' | 'barber' | null> {
  const db = admin();
  const { data: p, error } = await db.from('profiles').select('role,phone,phone_verified,deleted_at,suspended_at').eq('id', id).maybeSingle();
  if (error) throw new Error('profile lookup failed');
  return canPhoneLogin(p, profilePhone(phone)) ? p!.role as 'customer' | 'barber' : null;
}

export async function POST(req: Request) {
  if (!enabled()) return unavailable();
  const body = await req.json().catch(() => null) as Body | null;
  if (!body || typeof body !== 'object') return reply({ error: 'طلب مش مظبوط.' }, 400);
  const ip = clientIp(req.headers);
  if (!(await allow('unified-phone-ip:' + ip, 900, 20))) return reply({ error: 'محاولات كتير. استنى شوية وجرّب تاني.' }, 429);
  try {
    const db = admin();
    const secret = process.env.OTP_SECRET!;
    if (body.action === 'verify') {
      const phone = String(body.phone ?? '');
      if (!isE164(phone)) return reply({ error: 'رقم الموبايل مش مظبوط.' }, 400);
      // Same existing signup phone-ownership code, same expiry, CAS, replay and paid-message limits.
      const bad = await checkCode(phone, 'signup', String(body.code ?? ''), ip);
      if (bad) return reply({ error: bad }, 400);
      const id = await phoneOwner(phone);
      if (!id) return reply({ step: 'name', proof: makeRegistrationProof(phone, secret) });
      // Existing accounts must use their password, even from an older cached OTP client.
      return legacy();
    }
    if (body.action === 'register') {
      const proof = readRegistrationProof(String(body.proof ?? ''), secret);
      const name = String(body.name ?? '').trim().slice(0, 60);
      // Preserve customer-only compatibility for older deployed clients. Never accept an admin role.
      const role = body.role === undefined ? 'customer' : body.role;
      if (role !== 'customer' && role !== 'barber') return reply({ error: 'اختار نوع الحساب.' }, 400);
      if (!proof) return reply({ error: 'الكود خلص. اطلب كود جديد.' }, 400);
      if (name.length < 2) return reply({ error: 'اكتب اسمك.' }, 400);
      // Older open pages send no password: they keep the random one and can set theirs with «نسيت كلمة السر».
      const password = body.password === undefined ? randomBytes(32).toString('base64url') : String(body.password);
      if (password.length < PW_MIN || password.length > PW_MAX) return reply({ error: 'كلمة السر لازم تكون 6 حروف أو أرقام على الأقل.' }, 400);
      if (!acceptedTerms(body)) return reply({ error: NEED_TERMS }, 400);
      if (!(await allow('unified-register:' + proof.nonce, 600, 1))) return reply({ error: 'اطلب كود جديد.' }, 429);
      if (await phoneOwner(proof.phone)) return legacy();
      const email = phoneLogin(proof.phone);
      const { data: created, error: createError } = await db.auth.admin.createUser({
        email, password, email_confirm: true,
        user_metadata: { name, phone: proof.phone, role },
        app_metadata: { made_by: 'ehlaqly-server' },
      });
      if (createError || !created.user) return unavailable();
      // Never upsert an existing profile or transfer data from another identity. Unique verified phone
      // constraint protects against simultaneous linking; no session is returned if creation fails.
      const { error: profileError } = await db.from('profiles').insert({
        id: created.user.id, role, full_name: name, phone: profilePhone(proof.phone),
        phone_verified: false, terms_version: TERMS_VERSION, terms_accepted_at: new Date().toISOString(),
      });
      if (profileError) return unavailable();
      // one verified holder per number: a guest's mark goes first, then the account gets its own
      await mergeGuests(profilePhone(proof.phone), created.user.id);
      const { error: markError } = await db.from('profiles').update({ phone_verified: true }).eq('id', created.user.id);
      if (markError) return unavailable();
      if ((await phoneOwner(proof.phone)) !== created.user.id || (await eligibleRole(created.user.id, proof.phone)) !== role) return unavailable();
      const session = await passwordGrant(email, password, ip);
      if (typeof session === 'string') return unavailable();
      return reply({ step: 'signed-in', role, ...session });
    }
    return reply({ error: 'طلب مش مظبوط.' }, 400);
  } catch { return unavailable(); }
}
