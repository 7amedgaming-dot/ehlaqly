# Manual plan payments (Vodafone Cash / InstaPay)

The 2.0 release takes plan payments by transfer only. Paymob (cards, wallets, Apple Pay) is built (#231) but stays off:
the option shows only when `/api/paymob/checkout` reports the Paymob keys are set, and they are not.

## Where the numbers come from

- `app_settings.pay_targets.accounts` (migration 327): 1 to 6 receiving accounts, each a number or InstaPay address
  with Vodafone Cash, InstaPay or both, an optional name and an optional `https://ipn.eg/` link. Edited in the admin
  «مراجعة المدفوعات» screen through `admin_set_pay_accounts` (permission `plans.edit`, re-checked MFA). Every change
  is in `platform_audit_log`. The old keys (`vodafone`, `instapay`, `instapay_link`, `name`) hold the first account
  of each method for older code; `admin_set_pay_targets` still works and drops the list.
- The barber chooses which account they send to (`submit_subscription_transfer_to`); the order keeps that account.
- A method with no number is shown as «قريبًا» and `plan_order` refuses it. No number is written in code.
- When the owner sends the transfer, the receiving number and name are copied to `invoices.pay_to` (migration 326),
  so a later change of numbers never changes what an old order says.

## The owner's side (`src/components/barber/Subscribe.tsx`)

1. Pick a plan and cycle, then a method: one pending invoice with the amount in EGP (`plan_order`).
2. The screen shows the amount (copy button), the receiving number (copy button), the receiver's name, and for
   InstaPay the payment link. Opening the link is not proof of payment.
3. The owner types the phone they sent from and uploads a JPG/PNG of the transfer (owner decision 2026-12-15; no separate reference field). They submit the image
   (`submit_subscription_transfer`: Egyptian mobile, picture header check, ≤ 1 MB, the same picture can't pay two orders; historical references remain protected, migration 150). No PIN, OTP or wallet login is ever asked for.
4. A shop that is locked gets 7 temporary days once per shop (`subscriptions.temp_*`, migration 212). The status card
   shows the days and hours left, from the server's date. The temporary days are not paid time and not revenue.

## The team's side (`src/components/AdminPayments.tsx`, permission `payments`)

- Counters (`admin_payment_summary`): waiting, new in 24 h, sent back, temporarily open, ending within 48 h,
  confirmed this month (count and EGP), refused this month.
- Each order (`admin_pending_payments`): shop, owner, plan, amount, method, sender, reference, receiving number
  at the time, transfer picture (`admin_subscription_receipt`), earlier confirmed / refused payments, temporary
  days left, and warnings: the same picture on another order, the same sender paying for other shops.
- Actions: confirm (`admin_confirm_payment` → `settle_invoice`, once only), refuse with a reason (ends the temporary
  days), ask for a clearer picture (`admin_payment_resubmit`: the order stays open, no new temporary days), an
  internal note (`admin_payment_note`, never sent to the shop: the browser roles can't read `invoices.admin_note`),
  end the temporary days early with a reason (`admin_end_temp`).
- Check that the money reached the receiving account before confirming. The picture alone is not proof.

## Settings the team edits (migration 328)

`app_settings.manual_pay`, edited in «مراجعة المدفوعات» → «إعدادات الدفع اليدوي» (`admin_set_manual_pay`, permission
`plans.edit`, re-checked MFA; read with `admin_manual_pay`, permission `payments`; every change in `platform_audit_log`):

- `temp_days` (1–14, default 7): the temporary days a locked shop gets once after sending proof. Still once per shop.
- `instructions` (≤ 1000 characters): shown to the owner on the transfer screen (through `pay_targets()`).
- `msg_confirmed`, `msg_refused` (≤ 300 characters): the notification texts for a confirmed Vodafone Cash / InstaPay
  order and for a refusal with no reason. Empty means the built-in text. A refusal reason the team types still wins.
- `receipt_keep_days` (90–1825, default 365): the nightly `housekeeping()` erases the picture of an order settled
  longer ago than this (`transfer_receipts_purge`, 500 a run). The row and its SHA-256 stay, so the same picture still
  can't pay a second order; an order still waiting is never touched. The team sees «الصورة اتمسحت بعد مدة الاحتفاظ».
