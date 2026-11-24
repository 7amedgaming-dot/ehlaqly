import { describe, expect, it } from 'vitest';
import { allow, clientIp } from './otp';

describe('client IP for rate limits', () => {
  it('prefers the edge proxy\'s X-Real-IP over a client-written X-Forwarded-For', () => {
    expect(clientIp(new Headers({ 'x-real-ip': '41.33.1.2', 'x-forwarded-for': '1.1.1.1, 41.33.1.2' }))).toBe('41.33.1.2');
  });
  it('without X-Real-IP keeps the first X-Forwarded-For entry (old behaviour), else «local»', () => {
    expect(clientIp(new Headers({ 'x-forwarded-for': '1.1.1.1, 10.0.0.1' }))).toBe('1.1.1.1');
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
