import { describe, expect, it } from 'vitest';
import { allow, clientIp } from './otp';

describe('client IP for rate limits', () => {
  it('prefers the edge proxy\'s X-Real-IP over a client-written X-Forwarded-For', () => {
    expect(clientIp(new Headers({ 'x-real-ip': '41.33.1.2', 'x-forwarded-for': '1.1.1.1, 41.33.1.2' }))).toBe('41.33.1.2');
  });
  it('uses the last forwarding hop as a fallback when the edge address is missing', () => {
    expect(clientIp(new Headers({ 'x-forwarded-for': '192.0.2.1, 203.0.113.1' }))).toBe('203.0.113.1');
  });
  it('supports IPv6 addresses and groups invalid addresses', () => {
    expect(clientIp(new Headers({ 'x-real-ip': '2001:db8::1' }))).toBe('2001:db8::1');
    expect(clientIp(new Headers({ 'x-real-ip': 'unknown', 'x-forwarded-for': '192.0.2.1, unknown' }))).toBe('local');
    expect(clientIp(new Headers())).toBe('local');
  });
});

describe('rate limit when the database cannot be reached', () => {
  it('refuses by default (sign-up, codes, resets, uploads, Google calls)', async () => {
    const saved = process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;   // admin() throws: no database
    try {
      expect(await allow('test:any', 60, 5)).toBe(false);
      expect(await allow('test:any', 60, 5, true)).toBe(true);   // only where it is harmless (nearby search)
    } finally { if (saved !== undefined) process.env.SUPABASE_SERVICE_ROLE_KEY = saved; }
  });
});
