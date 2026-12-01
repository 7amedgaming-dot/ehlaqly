import { describe, expect, it } from 'vitest';
import { deviceName } from './device-name';

describe('device names for the sessions list (R8.10)', () => {
  it('names common phones and browsers', () => {
    expect(deviceName('Mozilla/5.0 (Linux; Android 14; SM-A515F) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36')).toBe('أندرويد · Chrome');
    expect(deviceName('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1')).toBe('آيفون · Safari');
    expect(deviceName('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0')).toBe('ويندوز · Edge');
  });
  it('falls back to «جهاز»', () => {
    expect(deviceName('')).toBe('جهاز');
    expect(deviceName(null)).toBe('جهاز');
  });
});
