# Sign-up, sign-in and account recovery (branch feat/auth-methods)

Built on the existing Supabase Auth: phone accounts keep signing in as before
(`<e164 digits>@phone.ehlaqly.app` + password). No existing account or data is changed.

## Flows
- **Sign-up:** full name, phone (country picker), password, confirm password → `/auth/connect`:
  optional «اربط Google / Facebook», or «تخطي الآن».
- **Sign-in:** phone + password (`/api/signin`), Continue with Google / Facebook (shown only when
  switched on in Supabase). A phone linked and verified on another account signs in to that account.
- **First Google / Facebook sign-in:** asks «عندي حساب برقم موبايل؟». Yes → the empty account the
  provider made is removed (`/api/account/discard-social`: only the caller's own, brand-new,
  social-only, no profile) → sign in by phone → link. No → a new account.
- **Forgot password:** phone → 6-digit code to the account's proven e-mail (linked Google e-mail
  verified by Google, else a recovery e-mail confirmed with a code) → check code → new password twice
  → all other sessions end. Same answer whether or not the number has an account or an e-mail. No
  e-mail → «كلّم الدعم» (WhatsApp).
- **Codes:** random 6 digits (`crypto.randomInt`), HMAC hash stored, 5 minutes, one use, 5 wrong
  tries, 1 per minute, 4 per 15 minutes per account, per-IP and per-phone limits.
- **Linked accounts (settings):** link / unlink Google and Facebook; unlink only while another way in
  stays. Never merged by matching e-mails.
- **Password change / reset:** ends every other session (`logout?scope=others`).

## Files
Server: `src/lib/server/accounts.ts`, `phone-check.ts`, `sms.ts`, `otp.ts`, `mail.ts`, `wa-verify.ts`;
routes `api/signin`, `api/account`, `api/account/discard-social`, `api/password/email`,
`api/password/reset`, `api/password/email-account`, `api/phone/link`, `api/email-account(/confirm)`,
`api/otp/send`, `api/demo`.
UI: `src/app/login/page.tsx`, `src/app/auth/callback/page.tsx`, `src/app/auth/connect/page.tsx`,
`src/components/EmailReset.tsx`, `LinkedAccounts.tsx`, `SocialMarks.tsx`, `ChangePassword.tsx`,
account page and barber «أنا» section. Client helpers: `src/lib/sb.ts`.
DB: `supabase/migrations/20261210000000_auth_methods.sql`, `20261210000100_block_alias_signups.sql`.
Tests: `src/lib/auth-methods.test.ts`, `src/lib/accounts.test.ts`, `src/lib/db.billing.test.ts`.

## Settings (host = Railway; nothing new is required)
Already set: `RESEND_API_KEY` (e-mail), `OTP_SECRET`, Supabase keys.
Optional: `PHONE_CHECK` (`off` default | `sms` | `whatsapp` | `beon` | `wa-reverse`), `SMS_PROVIDER` + its keys,
`DEMO_LOGIN=0` to switch the 0000 demo off.

### WhatsApp copy-code by BeOn (`PHONE_CHECK=beon`)
- Railway: `BEON_API_KEY` (the account's beon-token), `BEON_CHANNEL_ID` (WhatsApp channel id in BeOn),
  optional `BEON_LANG` (`ar` default). Server only; never `NEXT_PUBLIC_`; never logged.
- We make the 6-digit code and keep expiry, limits and lockout in `otp_codes`; BeOn only delivers it
  (`POST https://v3.api.beon.chat/api/v4/messages/otp`, `custom_code`, `type: whatsapp`).
- BeOn needs: the account, احلقلي's WhatsApp number linked as a channel, an approved Arabic
  authentication (copy-code) template for OTP, and OTP balance.

## Owner steps (outside the code)
1. Apply the two migrations (`node scripts/db-migrate.cjs`).
2. Supabase → Authentication → Sign In / Providers: turn on **Manual linking** (needed to link and unlink).
3. Facebook: in Meta app 3760051377484822 add the «Facebook Login» use case (permissions `email`,
   `public_profile`), redirect URI `https://gpqklmywdycqwcrxexgv.supabase.co/auth/v1/callback`,
   then paste App ID + App Secret in Supabase → Providers → Facebook and turn it on.
4. Google: already on. Keep the same redirect URI in Google Cloud.

## Known limits
- Supabase links a Google and a Facebook identity automatically when both carry the same verified
  e-mail. Phone accounts are never affected (their sign-in address is not a real e-mail).
