import { describe, expect, it } from 'vitest';
import { scrub, sentryPrivacy } from './sentry-scrub';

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

  it('hides share links, reset links, RPC arguments and phones written other ways (L03-30)', () => {
    const out = scrub({
      request: { url: 'https://ehlaqly.com/share/s3cr3t-T0ken_x?x=1' },
      breadcrumbs: [{ category: 'navigation', data: { from: '/share/abcDEF123', to: '/auth/reset?token_hash=pkce_abc123&type=recovery' } }],
      extra: { args: { p_name: 'Sample Customer', p_phone: '0100 000 0000', p_shop: 'shop-uuid', p_address: '12 Sample St', recovery_email: 'x' } },
      message: 'ok for ٠١٠١٢٣٤٥٦٧٨ and 010 1234 5678 and 010-1234-5678 and +20 not-a-phone',
    });
    const text = JSON.stringify(out);
    for (const secret of ['s3cr3t-T0ken_x', 'abcDEF123', 'pkce_abc123', 'Sample Customer', '0100 000 0000', '12 Sample St', '٠١٠١٢٣٤٥٦٧٨', '1234 5678', '1234-5678']) {
      expect(text).not.toContain(secret);
    }
    expect(out.request.url).toBe('https://ehlaqly.com/share/[hidden]?x=1');
    expect(out.breadcrumbs[0].data.to).toBe('/auth/reset?token_hash=[hidden]&type=recovery');
    expect(out.extra.args.p_shop).toBe('shop-uuid');
    expect(out.message).toBe('ok for [phone] and [phone] and [phone] and +20 not-a-phone');
  });

  it('keeps public shop paths and error codes', () => {
    const event = { url: '/s/maadi-barber', data: { code: '23505', shop_name: 'Example Shop', status: 502 }, message: 'shares 3 /shared-x' };
    expect(scrub(event)).toEqual(event);
  });
});

it('removes structured identity and credential values in events and breadcrumbs without mutating their source', () => {
  const event = {
    user: { name: 'Test Person', username: 'sample-user', id: 'opaque-id' },
    extra: { full_name: 'اسم تجريبي', customerName: 'Example Client', phone_number: '012 345' },
    data: [{ access_token: 'sample-token', refreshToken: 'another-token', 'X-Trace': 'keep' }],
    headers: { authorization: 'private-auth', cookie: 'private-cookie' },
    message: 'bearer sample-credential',
  };
  for (const clean of [sentryPrivacy.beforeSend(event), sentryPrivacy.beforeBreadcrumb(event)]) {
    expect(clean.user).toEqual({ name: '[hidden]', username: '[hidden]', id: 'opaque-id' });
    expect(Object.values(clean.extra)).toEqual(Array(3).fill('[hidden]'));
    expect(clean.data[0]).toEqual({ access_token: '[hidden]', refreshToken: '[hidden]', 'X-Trace': 'keep' });
    expect(clean.headers).toEqual({ authorization: '[hidden]', cookie: '[hidden]' });
    expect(clean.message).toBe('Bearer [hidden]');
  }
  expect(event.user.name).toBe('Test Person');
});

it('hides +20 or 0020 numbers written with spaces, and a bare session token (L03-30)', () => {
  expect(['+20 10 1234 5678', '0020 10 1234 5678', '00201012345678', 'tok eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.abc-123_def'].map(scrub))
    .toEqual(['[phone]', '[phone]', '[phone]', 'tok [jwt]']);
  expect(scrub('order 2026-12-23 total 1250 EGP')).toBe('order 2026-12-23 total 1250 EGP');
});
