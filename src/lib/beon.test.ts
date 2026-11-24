/** BeOn WhatsApp copy-code sender: the request it builds and how it reads BeOn's answers (BeOn mocked). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BEON_URL, beonReady, beonRequest, sendBeon } from './server/beon';
import { phoneCheck } from './server/phone-check';

const ENV = { BEON_API_KEY: 'test-token', BEON_CHANNEL_ID: '7' };
afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe('BeOn settings', () => {
  it('needs the key and a numeric channel id; PHONE_CHECK=beon picks it', () => {
    expect(beonReady({})).toBe(false);
    expect(beonReady({ BEON_API_KEY: 'k' })).toBe(false);
    expect(beonReady({ BEON_API_KEY: 'k', BEON_CHANNEL_ID: 'abc' })).toBe(false);
    expect(beonReady(ENV)).toBe(true);
    expect(phoneCheck({ PHONE_CHECK: 'beon' })).toBe('beon');
  });
});

describe('BeOn request', () => {
  it('sends our own code (leading zero kept) as a WhatsApp OTP with the beon-token header', () => {
    const r = beonRequest('+201012345678', '012345', 'سيد', ENV)!;
    expect(r.url).toBe(BEON_URL);
    expect(r.init.method).toBe('POST');
    expect((r.init.headers as Record<string, string>)['beon-token']).toBe('test-token');
    expect(JSON.parse(String(r.init.body))).toEqual({
      phoneNumber: '+201012345678', name: 'سيد', type: 'whatsapp', channel_id: 7, custom_code: '012345', lang: 'ar',
    });
    expect(beonRequest('+201012345678', '012345', 'x', {})).toBeNull();
  });
});

describe('sendBeon (mocked BeOn)', () => {
  const stub = () => { for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v); };

  it('true on BeOn 200 «otp send»', async () => {
    stub();
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({ status: 200, message: 'otp send', data: { otp: '012345', message_id: 1 } }), { status: 200 }));
    expect(await sendBeon('+201012345678', '012345')).toBe(true);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it('false on no balance, a bad token, or no network; never logs the key or the code', async () => {
    stub();
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify({ status: 400, message: 'kindly charge your OTP balance' }), { status: 400 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ status: 401, message: 'token error' }), { status: 401 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ status: 400, message: 'whatsapp app error' }), { status: 200 }))
      .mockRejectedValueOnce(new Error('offline'));
    expect(await sendBeon('+201012345678', '012345')).toBe(false);
    expect(await sendBeon('+201012345678', '012345')).toBe(false);
    expect(await sendBeon('+201012345678', '012345')).toBe(false);
    expect(await sendBeon('+201012345678', '012345')).toBe(false);
    const logged = log.mock.calls.flat().join(' ');
    expect(logged).not.toContain('test-token');
    expect(logged).not.toContain('012345');
    expect(logged).toContain('kindly charge your OTP balance');
  });
});
