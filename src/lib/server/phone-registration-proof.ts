import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

// A short-lived registration capability, only issued after the existing one-use phone OTP check.
// A different HMAC domain prevents a registration proof from being used as an OTP.
const TTL = 5 * 60_000;
type Proof = { phone: string; exp: number; nonce: string };

const mac = (payload: string, secret: string) => createHmac('sha256', secret).update('unified-phone-registration:v1:' + payload).digest('base64url');

export function makeRegistrationProof(phone: string, secret: string, now = Date.now()): string {
  if (!secret) throw new Error('Registration proof secret unavailable');
  const payload = Buffer.from(JSON.stringify({ phone, exp: now + TTL, nonce: randomBytes(24).toString('hex') })).toString('base64url');
  return payload + '.' + mac(payload, secret);
}

export function readRegistrationProof(token: string, secret: string, now = Date.now()): Proof | null {
  if (!secret || token.length > 1024) return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts.every(p => /^[A-Za-z0-9_-]+$/.test(p))) return null;
  const [payload, sig] = parts;
  const a = Buffer.from(sig), b = Buffer.from(mac(payload, secret));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const p = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Proof;
    if (!/^\+[1-9]\d{7,14}$/.test(p.phone) || !Number.isSafeInteger(p.exp) || p.exp <= now || p.exp > now + TTL || !/^[a-f0-9]{48}$/.test(p.nonce)) return null;
    return p;
  } catch { return null; }
}

export function canPhoneLogin(p: { role?: string | null; phone?: string | null; phone_verified?: boolean | null; deleted_at?: string | null; suspended_at?: string | null } | null, phone: string): boolean {
  return !!p && (p.role === 'customer' || p.role === 'barber') && p.phone === phone && p.phone_verified === true && !p.deleted_at && !p.suspended_at;
}
