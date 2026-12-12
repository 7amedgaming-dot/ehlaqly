import { isE164, phoneLogin, profilePhone } from '@/lib/phone';
import { admin, allow, checkCode, clientIp, issueCode, otpOn } from '@/lib/server/otp';
import { mergeGuests, phoneOwner, requestUser, verifiedHolder } from '@/lib/server/accounts';
import { privateCodeStarted } from '@/lib/server/recovery';
import { dbDown } from '@/lib/server/db-down';

/**
 * Signed in (Google / Apple / Facebook / e-mail): add a phone to the account, proven by a code.
 *   { phone }        → request a code with the same reply for any syntactically valid number
 *   { phone, code }  → the number is saved on the account as verified; it can then sign in with
 *                      phone + the account's password, and «نسيت كلمة السر» works by phone
 * Codes off (no PHONE_CHECK sender yet): { phone } saves the number as NOT confirmed — it shows in
 * «حسابي» but can't sign in until it is confirmed with a code. Accounts are never merged: a number
 * that already has its own account (or is on another profile) stays there.
 */
export const dynamic = 'force-dynamic';
const TAKEN = 'الرقم ده مربوط بحساب تاني.';
const HAS_ACCOUNT = 'الرقم ده عليه حساب. ادخل بحسابك وكمّل الحجز.';
const INVALID_CODE = 'الكود مش صالح. اطلب كود جديد لو محتاج.';

export async function POST(req: Request) {
  const me = await requestUser(req);
  if (!me) return Response.json({ error: 'لازم تسجل دخول الأول.' }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { phone?: string; code?: string };
  const phone = String(body.phone ?? '');
  if (!isE164(phone)) return Response.json({ error: 'رقم الموبايل مش مظبوط.' }, { status: 400 });
  if (body.code && !(await allow('otp-check-ip:' + clientIp(req.headers), 900, 30))) {
    return Response.json({ error: 'محاولات كتير. استنى ربع ساعة وجرّب تاني.' }, { status: 429 });
  }

  if (/@(phone|demo)\.ehlaqly\.app$/i.test(me.email ?? '')) {
    // a phone account confirms its OWN number (made while codes were off); it can't add another one
    if ((me.email ?? '').toLowerCase() !== phoneLogin(phone)) return Response.json({ error: 'حسابك داخل برقم موبايل بالفعل.' }, { status: 409 });
    if (!otpOn()) return Response.json({ error: 'تأكيد الرقم مش متاح دلوقتي. جرّب بعدين.' }, { status: 503 });
    if (!body.code) {
      const r = await issueCode(phone, 'link', clientIp(req.headers));
      if (r.error) return Response.json({ error: r.error }, { status: r.status });
      return Response.json({ sent: true, ...(r.devCode ? { devCode: r.devCode } : {}) }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const wrong = await checkCode(phone, 'link', String(body.code), clientIp(req.headers));
    if (wrong) return Response.json({ error: wrong, code: true }, { status: 400 });
    await mergeGuests(profilePhone(phone), me.id);
    const { error } = await admin().from('profiles').update({ phone: profilePhone(phone), phone_verified: true }).eq('id', me.id);
    if (error) { console.error('phone confirm: save failed'); return Response.json({ error: 'حصلت مشكلة. جرّب تاني.' }, { status: 500 }); }
    return Response.json({ linked: true, verified: true, phone: profilePhone(phone) });
  }
  if (me.anonymous) {
    // «دخول سريع»: confirm the number this device entered (only that one). A guest never owns a number
    // (phoneOwner ignores guests), so a real account can still sign up with it and takes the mark.
    const { data: prof } = await admin().from('profiles').select('phone').eq('id', me.id).maybeSingle();
    if (!prof?.phone || prof.phone !== profilePhone(phone)) return Response.json({ error: 'ده مش الرقم اللي دخلت بيه.' }, { status: 409 });
    if (!otpOn()) return Response.json({ error: 'تأكيد الرقم مش متاح دلوقتي. جرّب بعدين.' }, { status: 503 });
    if (!body.code) {
      const r = await issueCode(phone, 'link', clientIp(req.headers));
      if (r.error) return Response.json({ error: r.error }, { status: r.status });
      return Response.json({ sent: true, ...(r.devCode ? { devCode: r.devCode } : {}) }, { headers: { 'Cache-Control': 'no-store' } });
    }
    const wrong = await checkCode(phone, 'link', String(body.code), clientIp(req.headers));
    if (wrong) return Response.json({ error: wrong, code: true }, { status: 400 });
    // Only after the code (R9.2: no probing numbers). The number has a real account: sign in to it instead.
    const owner = await phoneOwner(phone).catch(() => undefined);
    if (owner === undefined) return dbDown('phone link');
    if (owner) return Response.json({ error: HAS_ACCOUNT, exists: true }, { status: 409 });
    // the same number proven on another device as a guest: the same person, one guest from now on
    const holder = await verifiedHolder(profilePhone(phone), me.id).catch(() => undefined);
    if (holder === undefined) return dbDown('phone link');
    if (holder && !holder.guest) return Response.json({ error: HAS_ACCOUNT, exists: true }, { status: 409 });
    if (holder) await mergeGuests(profilePhone(phone), me.id);
    const { error } = await admin().from('profiles').update({ phone_verified: true }).eq('id', me.id);
    if (error) return Response.json({ error: error.code === '23505' ? TAKEN : 'حصلت مشكلة. جرّب تاني.' }, { status: error.code === '23505' ? 409 : 500 });
    return Response.json({ linked: true, verified: true, phone: profilePhone(phone) });
  }
  const db = admin();
  if (!otpOn()) {   // no code sender yet: keep the number, not confirmed
    const owner = await phoneOwner(phone).catch(() => undefined);
    if (owner === undefined) return dbDown('phone link');
    if (owner && owner !== me.id) return Response.json({ error: TAKEN, exists: true }, { status: 409 });
    const { data: mine } = await db.from('profiles').select('id').eq('id', me.id).maybeSingle();
    if (!mine) return Response.json({ error: 'كمّل بياناتك الأول.' }, { status: 409 });
    const { error } = await db.from('profiles').update({ phone: profilePhone(phone), phone_verified: false }).eq('id', me.id);
    if (error) return Response.json({ error: TAKEN, exists: true }, { status: 409 });   // on another profile (unique)
    return Response.json({ linked: true, verified: false, phone: profilePhone(phone) });
  }

  if (!body.code) {
    const ip = clientIp(req.headers);
    if (!(await allow(`phone-link-ip:${ip}`, 900, 12)) || !(await allow(`phone-link-user:${me.id}`, 900, 6))
      || !(await allow(`phone-link-number:${phone}`, 900, 6))) {
      return Response.json({ error: 'محاولات كتير. استنى شوية وجرّب تاني.' }, { status: 429 });
    }
    return privateCodeStarted({ sent: true }, async () => {
      const owner = await phoneOwner(phone);
      return owner && owner !== me.id ? null : issueCode(phone, 'link', ip);
    });
  }

  const bad = await checkCode(phone, 'link', String(body.code), clientIp(req.headers));
  if (bad) return Response.json({ error: INVALID_CODE, code: true }, { status: 400 });
  const owner = await phoneOwner(phone).catch(() => undefined);
  if (owner === undefined) return dbDown('phone link');
  if (owner && owner !== me.id) return Response.json({ error: TAKEN, exists: true }, { status: 409 });
  const { data: mine } = await db.from('profiles').select('id').eq('id', me.id).maybeSingle();
  if (!mine) return Response.json({ error: 'كمّل بياناتك الأول.' }, { status: 409 });
  await mergeGuests(profilePhone(phone), me.id);
  const { error } = await db.from('profiles').update({ phone: profilePhone(phone), phone_verified: true }).eq('id', me.id);
  if (error) {
    // unique phone: someone else holds it unverified — the verified owner wins, never a merge
    if (error.code === '23505') {
      await db.from('profiles').update({ phone: null }).eq('phone', profilePhone(phone)).eq('phone_verified', false).neq('id', me.id);
      const again = await db.from('profiles').update({ phone: profilePhone(phone), phone_verified: true }).eq('id', me.id);
      if (!again.error) return Response.json({ linked: true, verified: true, phone: profilePhone(phone) });
    }
    console.error('phone link: save failed');
    return Response.json({ error: TAKEN }, { status: 409 });
  }
  return Response.json({ linked: true, verified: true, phone: profilePhone(phone) });
}
