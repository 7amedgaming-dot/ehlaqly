import { describe, expect, it } from 'vitest';
import { scrub } from './sentry-scrub';

describe('scrub (Sentry error reports)', () => {
  it('hides phones, e-mails and tokens', () => {
    const out = scrub({
      message: 'failed for 01012345678 and +201112345678 (201512345678)',
      request: { url: 'https://ehlaqly.com/auth#access_token=abc.def&refresh_token=xyz&type=x', headers: { Authorization: 'Bearer eyJ.a.b' } },
      user: { email: '201012345678@phone.ehlaqly.app' },
      extra: { note: 'mail ali.b+1@gmail.com', url: '/rest/v1/x?apikey=sb_publishable_1&code=123456' },
    });
    const text = JSON.stringify(out);
    for (const secret of ['01012345678', '201112345678', '201512345678', 'abc.def', 'xyz', 'eyJ', 'gmail.com', 'phone.ehlaqly.app', 'sb_publishable_1', '123456']) {
      expect(text).not.toContain(secret);
    }
    expect(out.request.url).toBe('https://ehlaqly.com/auth#access_token=[hidden]&refresh_token=[hidden]&type=x');
  });

  it('keeps timestamps, ids and other numbers', () => {
    const event = { timestamp: 1765800000.123, ms: 1765800000123, event_id: 'a1b2c3', message: 'ticket 42 at shop 7, status 502' };
    expect(scrub(event)).toEqual(event);
  });

  it('passes null through', () => {
    expect(scrub(null)).toBeNull();
  });
});
