/**
 * Sign-in setup. Phone + OTP is the main way in. Other providers (Google, Apple, Facebook, email)
 * only show once they are set up in Supabase AND listed in NEXT_PUBLIC_AUTH_PROVIDERS — never a
 * button for something that does not work yet. Secrets stay in Supabase, never in the browser.
 */
import { isLive } from './env';

export type Provider = 'google' | 'apple' | 'facebook';
const KNOWN: Provider[] = ['google', 'apple', 'facebook'];

export const PROVIDERS: Provider[] = isLive
  ? (process.env.NEXT_PUBLIC_AUTH_PROVIDERS ?? '').split(',').map((p) => p.trim()).filter((p): p is Provider => KNOWN.includes(p as Provider))
  : [];

export const PROVIDER_LABEL: Record<Provider, string> = { google: 'Google', apple: 'Apple', facebook: 'Facebook' };

/** Demo only: there is no SMS yet, so the code is shown on screen. Real codes come by SMS once Supabase is connected. */
export const DEMO_OTP = '1234';
export const DEMO_MODE = !isLive;

/** Where each system lives. A signed-in user is always sent to their own. */
export const HOME_OF = { customer: '/', barber: '/barber', admin: '/admin' } as const;
