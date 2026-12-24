import { isE164, phoneLogin } from '@/lib/phone';
import { emailOk, normEmail } from '@/lib/server/mail';
import { allow, clientIp } from '@/lib/server/otp';
import { loginOwner, passwordGrant, phoneOwner, signInEmailOf, tokenHeaders } from '@/lib/server/accounts';
import { dbDown } from '@/lib/server/db-down';

/**
 * Sign in with a password.
 *   { phone, password }  phone account, or any account where that phone was linked and verified
 *   { email, password }  e-mail account (answers { unconfirmed: true } until the address is confirmed)
 * Same answer for a wrong number and a wrong password, so numbers can't be probed.
 */
export const dynamic = 'force-dynamic';
const WRONG = 'الرقم أو كلمة السر مش مظبوطين. لو أول مرة تدخل، اعمل حساب جديد الأول.';

export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { phone?: string; email?: string; password?: string };
  const password = String(body.password ?? '');
  const ip = clientIp(req.headers);
  if (!(await allow('signin-ip:' + ip, 900, 30))) return Response.json({ error: 'محاولات كتير. استنى ربع ساعة وجرّب تاني.' }, { status: 429 });
  if (!password || password.length > 72) return Response.json({ error: 'اكتب كلمة السر.' }, { status: 400 });

  let login: string | null = null;
  if (body.email !== undefined) {
    const email = normEmail(String(body.email));
    if (!emailOk(email) || email.endsWith('@phone.ehlaqly.app')) return Response.json({ error: 'الإيميل أو كلمة السر مش مظبوطين.' }, { status: 400 });
    if (!(await allow('signin-id:' + email, 900, 10))) return Response.json({ error: 'محاولات كتير. استنى ربع ساعة وجرّب تاني.' }, { status: 429 });
    login = email;
    // an e-mail linked to a phone account in «حسابي» signs in to that account with its password
    let owner: string | null;
    try { owner = await loginOwner(email); } catch { return dbDown('signin'); }
    if (owner) login = (await signInEmailOf(owner)) ?? login;
  } else {
    const phone = String(body.phone ?? '');
    if (!isE164(phone)) return Response.json({ error: 'رقم الموبايل مش مظبوط.' }, { status: 400 });
    if (!(await allow('signin-id:' + phone, 900, 10))) return Response.json({ error: 'محاولات كتير. استنى ربع ساعة وجرّب تاني.' }, { status: 429 });
    login = phoneLogin(phone);
    // not a phone account: maybe the phone was linked to a Google / e-mail account
    let owner: string | null;
    try { owner = await phoneOwner(phone); } catch { return dbDown('signin'); }
    if (owner) login = (await signInEmailOf(owner)) ?? login;
  }

  const r = await passwordGrant(login, password, ip);
  if (r === 'unconfirmed') return Response.json({ error: 'لازم تأكد إيميلك الأول بالكود اللي اتبعتلك.', unconfirmed: true }, { status: 403 });
  if (r === 'wrong') return Response.json({ error: body.email !== undefined ? 'الإيميل أو كلمة السر مش مظبوطين.' : WRONG }, { status: 400 });
  if (r === 'down') return Response.json({ error: 'مقدرناش ندخلك دلوقتي. جرّب تاني.' }, { status: 502 });
  return Response.json(r, { headers: tokenHeaders });
}
