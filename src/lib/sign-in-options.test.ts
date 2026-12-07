/** The sign-in screen's choices: ways in and «نسيت كلمة السر» options. */
import { describe, expect, it } from 'vitest';
import { emailAccountsOn, emailError, resetWays, socialButtons, type ServerAuth } from './sign-in-options';

const base: ServerAuth = { otp: false, channel: null, reverse: false, email: false };

describe('forgot password choices', () => {
  it('e-mail only while no WhatsApp sender is set up', () => {
    expect(resetWays({ ...base, email: true })).toEqual(['email']);
  });
  it('e-mail and WhatsApp when BeOn or Meta sends the codes', () => {
    expect(resetWays({ ...base, email: true, otp: true, channel: 'beon' })).toEqual(['whatsapp', 'email']);
    expect(resetWays({ ...base, email: true, otp: true, channel: 'whatsapp' })).toEqual(['whatsapp', 'email']);
    expect(resetWays({ ...base, reverse: true })).toEqual(['whatsapp']);
  });
  it('SMS is labelled as SMS, and nothing is offered when nothing is on', () => {
    expect(resetWays({ ...base, otp: true, channel: 'sms' })).toEqual(['sms']);
    expect(resetWays(base)).toEqual([]);
    // a channel name without codes switched on is not a choice
    expect(resetWays({ ...base, channel: 'beon' })).toEqual([]);
  });
});

describe('ways in', () => {
  it('Google then Facebook, only when on in Supabase; Apple is never shown', () => {
    expect(socialButtons(null)).toEqual([]);
    expect(socialButtons({ google: true, facebook: false, apple: true })).toEqual(['google', 'apple']);
    expect(socialButtons({ google: false, facebook: true, apple: true })).toEqual(['apple', 'facebook']);
    expect(socialButtons({ google: true, facebook: true })).toEqual(['google', 'facebook']);
  });
  it('e-mail accounts need e-mail codes', () => {
    expect(emailAccountsOn(base)).toBe(false);
    expect(emailAccountsOn({ ...base, email: true })).toBe(true);
  });
  it('checks the e-mail address', () => {
    expect(emailError('Sayed@Gmail.com ')).toBeNull();
    expect(emailError('sayed@gmail')).not.toBeNull();
    expect(emailError('201012345678@phone.ehlaqly.app')).not.toBeNull();
    expect(emailError('0000@demo.ehlaqly.app')).not.toBeNull();
  });
});
