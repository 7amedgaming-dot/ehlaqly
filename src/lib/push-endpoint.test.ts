import { describe, expect, it } from 'vitest';
import { pushEndpointOk } from './push-endpoint';

describe('push endpoints (SSRF guard)', () => {
  it('accepts the browser push services', () => {
    for (const u of [
      'https://fcm.googleapis.com/fcm/send/abc:def',
      'https://updates.push.services.mozilla.com/wpush/v2/gAAA',
      'https://web.push.apple.com/QOn',
      'https://wns2-par02p.notify.windows.com/w/?token=x',
    ]) expect(pushEndpointOk(u)).toBe(true);
  });
  it('refuses any other host, plain http, look-alikes and over-long addresses', () => {
    for (const u of [
      'http://fcm.googleapis.com/fcm/send/abc',
      'https://169.254.169.254/latest/meta-data/',
      'https://postgres.railway.internal/',
      'https://fcm.googleapis.com.evil.example/x',
      'https://evil.example/https://fcm.googleapis.com/',
      'https://fcm.googleapis.com@evil.example/',
      'https://fcm.googleapis.com/' + 'a'.repeat(800),
    ]) expect(pushEndpointOk(u)).toBe(false);
  });
});
