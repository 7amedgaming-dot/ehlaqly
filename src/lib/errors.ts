/**
 * Stable error codes from the database. A database rule that the app reacts to raises
 * `using errcode = 'P0001', hint = '<code>'` (see supabase/migrations/20261208000200_error_codes.sql);
 * the screen shows the Arabic message and branches on the code, never on the Arabic text.
 */

/** Codes the database raises and the app branches on. Add a code here when a migration adds one. */
export type ErrorCode = 'booking_active' | 'slot_full' | 'not_allowed' | 'plan_not_found' | 'bad_price' | 'bad_limit' | 'bad_discount' | 'own_account'
  | 'admin_account' | 'account_not_found' | 'shop_deleted' | 'booking_rate' | 'duplicate_shop' | 'plan_limit' | 'shop_blocked' | 'shop_busy'
  | 'push_endpoint' | 'role_denied' | 'receipt_used' | 'proof_required'
  | 'mfa_required' | 'mfa_recent' | 'bad_role' | 'last_super_admin' | 'staff_is_barber' | 'audit_locked' | 'maintenance' | 'signup_closed' | 'bad_flag'
  | 'bookings_paused' | 'bad_amount' | 'late_limit' | 'session_ended' | 'shop_not_found' | 'confirm_needed' | 'has_branches' | 'phone_unverified' | 'location_far' | 'location_default'
  | 'offline' | 'session_expired'
  | 'chat_closed' | 'chat_rate' | 'chat_repeat' | 'bad_message' | 'bad_image' | 'no_location' | 'bad_arrival' | 'arrival_closed' | 'bad_late'
  | 'bad_settings' | 'retry_not_allowed'
  | 'amount_too_high' | 'booking_number_full' | 'branch_busy' | 'branch_plan' | 'break_order' | 'coupon_invalid' | 'credit_limit' | 'gmail_required' | 'phone_required'
  | 'last_signup_plan' | 'ledger_unbalanced' | 'location_bad' | 'location_unverified' | 'minutes_range' | 'no_order' | 'payment_sent' | 'period_closed' | 'plan_feature'
  | 'do_not_contact'
  | 'price_range' | 'price_too_high' | 'ref_invalid' | 'ref_used' | 'refund_too_much' | 'request_changed' | 'service_needed' | 'service_unpriced'
  | 'shop_break' | 'stock_short' | 'invoice_version_review' | 'shop_code_fixed' | 'addon_unavailable' | 'addon_cycle_ended';

export class AppError extends Error {
  /** `pg` is the Postgres error code when the database raised it (P0001 = a business rule refused). */
  constructor(
    message: string,
    readonly code: ErrorCode | null = null,
    readonly pg: string | null = null,
    readonly pgHint: string | null = null,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

const CODE = /^[a-z][a-z0-9_]{1,40}$/;

/**
 * Arabic messages from the database show their numbers in Arabic digits («من ٢ لـ ٨٠ حرف»), the way
 * the rest of the Arabic screens do. One place for every function's messages, so none is missed.
 * Codes, phone-like runs and anything inside an English message stay as they are.
 */
export function arabicDigits(msg: string): string {
  if (!/[؀-ۿ]/.test(msg)) return msg;
  return msg.replace(/\d+(?:[.,]\d+)?/g, (n) => (n.length > 7 ? n : n.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]).replace(',', '٬').replace('.', '٫')));
}

/** A PostgREST/Supabase error (message + hint) as an AppError; the hint is a code only when it looks like one. */

export function toAppError(e: { message?: string | null; hint?: string | null; code?: string | null } | null | undefined): AppError {
  const hint = e?.hint?.trim() ?? '';
  const msg = e?.message || '';
  const pg = e?.code && /^[0-9A-Z]{5}$/.test(e.code) ? e.code : null;
  const code = CODE.test(hint) ? hint as ErrorCode : null;
  if (msg && !/[؀-ۿ]/.test(msg)) { const p = plain(msg); return new AppError(p.message, p.code, code ? pg : null, code); }   // our rules speak Arabic: English without a code is not one
  return new AppError(arabicDigits(msg || 'حصلت مشكلة. جرّب تاني.'), code, pg, code);
}

/**
 * Ehlaqly 2.0 decision 55: a technical (English) message from the network, the auth server or Postgres
 * never reaches the screen; the person reads what happened in plain words and what to do next.
 */
const PLAIN: [RegExp, string, ErrorCode | null][] = [
  [/failed to fetch|networkerror|load failed|network request failed|fetch failed/i, 'النت فاصل أو ضعيف. اتأكد من الاتصال وجرّب تاني.', 'offline'],
  [/jwt|token.*expired|not authenticated|invalid claim/i, 'خلصت مدة الدخول. اخرج وادخل تاني.', 'session_expired'],
  [/permission denied|row-level security/i, 'مش مسموح لك بالعملية دي. لو محتاجها، اطلبها من صاحب المحل.', 'not_allowed'],
  [/timeout|canceling statement/i, 'السيرفر اتأخر في الرد. استنى ثانية وجرّب تاني.', null],
  [/duplicate key/i, 'العملية دي متسجلة قبل كده. حدّث الصفحة وشوف.', null],
];
function plain(msg: string): AppError {
  const hit = PLAIN.find(([re]) => re.test(msg));
  return hit ? new AppError(hit[1], hit[2]) : new AppError('حصلت مشكلة. جرّب تاني، ولو فضلت كلّم الدعم.');
}

/** A database business rule refused the sale, with a code or without one. Session failures can clear on the next sign-in. */
export function isRefusal(e: unknown): boolean {
  return e instanceof AppError && e.pg === 'P0001'
    && e.pgHint !== 'session_expired' && e.pgHint !== 'session_ended' && e.code !== 'session_expired';
}

/** The stable code of an error thrown by call(), or null. */
export function errorCode(e: unknown): ErrorCode | null {
  return e instanceof AppError ? e.code : null;
}
