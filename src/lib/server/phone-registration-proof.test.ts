import { describe, expect, it } from 'vitest';
import { canPhoneLogin, makeRegistrationProof, readRegistrationProof } from './phone-registration-proof';

describe('unified customer phone registration', () => {
  const phone = '+201001234567', secret = 'test-only-signing-secret', now = 1000000;
  it('binds a short-lived proof to the verified phone and unique nonce', () => {
    const a = makeRegistrationProof(phone, secret, now);
    const b = makeRegistrationProof(phone, secret, now);
    expect(a).not.toBe(b);
    expect(readRegistrationProof(a, secret, now)?.phone).toBe(phone);
    expect(readRegistrationProof(a, secret, now + 300000)).toBeNull();
    expect(readRegistrationProof(a, 'different', now)).toBeNull();
    const [payload, sig] = a.split('.');
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(payload, 'base64url').toString()), phone: '+201111111111' })).toString('base64url');
    expect(readRegistrationProof(forged + '.' + sig, secret, now)).toBeNull();
    expect(readRegistrationProof(a, '', now)).toBeNull();
  });
  it('permits live verified customer or barber accounts owning the same phone', () => {
    const p = { role: 'customer', phone: '01001234567', phone_verified: true, deleted_at: null, suspended_at: null };
    expect(canPhoneLogin(p, p.phone)).toBe(true);
    expect(canPhoneLogin(null, p.phone)).toBe(false);
    expect(canPhoneLogin({ ...p, role: 'barber' }, p.phone)).toBe(true);
    for (const changed of [{ role: 'admin' }, { role: 'unknown' }, { phone_verified: false }, { phone: '01111111111' }, { deleted_at: 'yesterday' }, { suspended_at: 'today' }]) {
      expect(canPhoneLogin({ ...p, ...changed }, p.phone)).toBe(false);
    }
  });
});
