# Sign-up, sign-in and account recovery

Built on the existing Supabase Auth: phone accounts keep signing in as before
(`<e164 digits>@phone.ehlaqly.app` + password). No existing account or data is changed.

## Flows
- **Current model (Nov 2026):** «دخول سريع» (name + phone, no password, this device only), or a full
  account: **Google**, or **phone + password** confirmed by a 6-digit WhatsApp code (BeOn,
  `PHONE_CHECK=beon`). Signing in: Google, or phone / Gmail + password. Right after a new account,
  `/auth/connect` offers the other way in: a phone account links Google; a Google account links a
  phone (WhatsApp code). Customers may skip. **A barber needs both**: `/barber` asks for a Gmail
  (`GmailGate`) and then a phone (`PhoneGate`) before a shop can be opened or joined.
  «نسيت كلمة السر»: phone or Gmail, code on WhatsApp or e-mail. The items below are the older detail.
- **Ways in (sign-in and sign-up, same screen):** «كمّل بحساب Google», «كمّل بحساب Facebook», then a
  switch «رقم الموبايل» / «الإيميل». Google and Facebook show only when switched on in Supabase
  (read from `/auth/v1/settings`, so Facebook appears by itself once the owner turns it on). The
  e-mail switch shows only when e-mail codes work (`RESEND_API_KEY`). Choices: `src/lib/sign-in-options.ts`.
- **Sign-up by phone:** full name, phone (country picker), password, confirm password → `/auth/connect`:
  optional «اربط Google / Facebook», or «تخطي الآن».
- **Sign-up by e-mail:** full name, e-mail, password twice → a 6-digit code to the address (Resend,
  `/api/email-account`) → the code confirms it and signs in (`/api/email-account/confirm`). Never
  merged with a phone account; a phone can be linked later from the account page.
- **Sign-in:** phone + password or e-mail + password (`/api/signin`). An e-mail account that was never
  confirmed gets a new code and goes to the confirm step. A phone linked and verified on another
  account signs in to that account.
- **Forgot password, two choices on one screen («عايز الكود يوصلك فين؟»):**
  «الإيميل» (always, while e-mail codes work) and «واتساب» (only when a WhatsApp sender is set:
  `PHONE_CHECK=beon` or `whatsapp`; SMS shows as «رسالة SMS»). By e-mail: «حسابي برقم موبايل» (code
  to the account's proven e-mail, below) or «حسابي بإيميل» (code to the sign-in address,
  `/api/password/email-account`). By WhatsApp: code to the number (`/api/password/reset`). Same code
  limits everywhere.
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
`api/otp/send`.
UI: `src/app/login/page.tsx`, `src/app/auth/callback/page.tsx`, `src/app/auth/connect/page.tsx`,
`src/components/EmailReset.tsx`, `LinkedAccounts.tsx`, `SocialMarks.tsx`, `ChangePassword.tsx`,
account page and barber «أنا» section. Client helpers: `src/lib/sb.ts`.
DB: `supabase/migrations/20261210000000_auth_methods.sql`, `20261210000100_block_alias_signups.sql`.
Tests: `src/lib/auth-methods.test.ts`, `src/lib/accounts.test.ts`, `src/lib/db.billing.test.ts`.

## Settings (host = Railway; nothing new is required)
Already set: `RESEND_API_KEY` (e-mail), `OTP_SECRET`, Supabase keys.
Optional: `PHONE_CHECK` (`off` default | `sms` | `whatsapp` | `beon` | `wa-reverse`), `SMS_PROVIDER` + its keys.

### WhatsApp copy-code by BeOn (`PHONE_CHECK=beon`)
- Railway: `BEON_API_KEY` (the account's beon-token), `BEON_CHANNEL_ID` (WhatsApp channel id in BeOn),
  optional `BEON_LANG` (`ar` default), `BEON_WELCOME_TEMPLATE_ID` (welcome message to new shop owners, off when empty). Server only; never `NEXT_PUBLIC_`; never logged.
- We make the 6-digit code and keep expiry, limits and lockout in `otp_codes`; BeOn only delivers it
  (`POST https://v3.api.beon.chat/api/v4/messages/otp`, `custom_code`, `type: whatsapp`).
- BeOn needs: the account, احلقلي's WhatsApp number linked as a channel, an approved Arabic
  authentication (copy-code) template for OTP, and OTP balance.

## Owner steps (outside the code)
1. Apply the two migrations (`node scripts/db-migrate.cjs`).
2. Supabase → Authentication → Sign In / Providers: turn on **Manual linking** (needed to link and unlink).
3. Facebook (the button appears by itself once this is done; no code change, no redeploy):
   1. developers.facebook.com → My Apps → app 3760051377484822 → Use cases → Add → «Authenticate and
      request data from users with Facebook Login». Permissions: `email`, `public_profile`.
   2. Facebook Login → Settings → Valid OAuth Redirect URIs:
      `https://gpqklmywdycqwcrxexgv.supabase.co/auth/v1/callback`.
   3. App settings → Basic: Privacy Policy URL `https://ehlaqly.com/privacy`, Terms URL
      `https://ehlaqly.com/terms`, App domain `ehlaqly.com`, category, icon. Then switch the app to
      **Live** (needs Business verification for some permissions; `email` and `public_profile` don't).
   4. Supabase → Authentication → Sign In / Providers → Facebook → turn on, paste the App ID and App
      Secret (from App settings → Basic) yourself → Save.
   5. Check: ehlaqly.com/login shows «كمّل بحساب Facebook».
4. Google: already on. Keep the same redirect URI in Google Cloud.

## Google sign-in shows «احلقلي» instead of the project address (R9.5)

The owner asked for this on 2026-12-08 (it had been set aside on 2026-12-07). The 20 letters before
`.supabase.co` are the Supabase project ref: Supabase never lets anyone change them. Free route,
done by the owner in Google Cloud with the account that owns the OAuth client:

1. Google Search Console → add the domain `ehlaqly.com` → copy the TXT record → Hostinger DNS → add it
   → Verify. Use the same Google account as Google Cloud.
2. console.cloud.google.com → the project of the OAuth client Supabase uses → Google Auth Platform →
   **Branding**:
   - App name: `احلقلي` (or `Ehlaqly`).
   - Support e-mail: `ehlaqly.eg@gmail.com`.
   - Logo: upload `docs/google-consent-logo-120.png` (120 × 120).
   - Home page `https://ehlaqly.com`, privacy `https://ehlaqly.com/privacy`, terms `https://ehlaqly.com/terms`.
   - Authorized domains: `ehlaqly.com` and `supabase.co`.
   - Developer contact: `ehlaqly.eg@gmail.com`. Save.
3. **Audience** → Publishing status → **In production** (scopes stay `openid`, `email`, `profile`, so no
   security review).
4. **Branding** → **Verify branding** / submit. Google usually answers in a few working days by e-mail.
5. Check: ehlaqly.com/login → «كمّل بحساب Google»: the screen shows the name and logo.

The redirect URI stays the Supabase callback above; nothing changes in the code or in Supabase.
Hiding the address everywhere needs an auth domain of our own (for example `auth.ehlaqly.com`):
Supabase custom domain add-on, which needs the Pro plan plus 10$ a month. The owner chose to stay on
the free plan until the first paying shop, so that part waits.

## Known limits
- Supabase links a Google and a Facebook identity automatically when both carry the same verified
  e-mail. Phone accounts are never affected (their sign-in address is not a real e-mail).
