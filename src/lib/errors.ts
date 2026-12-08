/**
 * Stable error codes from the database. A database rule that the app reacts to raises
 * `using errcode = 'P0001', hint = '<code>'` (see supabase/migrations/20261208000200_error_codes.sql);
 * the screen shows the Arabic message and branches on the code, never on the Arabic text.
 */

/** Codes the database raises and the app branches on. Add a code here when a migration adds one. */
export type ErrorCode = 'booking_active' | 'slot_full' | 'not_allowed' | 'plan_not_found' | 'bad_price' | 'bad_limit' | 'bad_discount' | 'own_account'
  | 'admin_account' | 'account_not_found' | 'shop_deleted' | 'booking_rate' | 'duplicate_shop' | 'plan_limit' | 'shop_blocked' | 'shop_busy'
  | 'push_endpoint' | 'role_denied' | 'receipt_used'
  | 'mfa_required' | 'mfa_recent' | 'bad_role' | 'last_super_admin' | 'staff_is_barber' | 'audit_locked' | 'maintenance' | 'bad_flag'
  | 'bookings_paused' | 'bad_amount' | 'late_limit' | 'session_ended' | 'shop_not_found' | 'confirm_needed' | 'has_branches';

export class AppError extends Error {
  constructor(message: string, readonly code: string | null = null) {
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

export function toAppError(e: { message?: string | null; hint?: string | null } | null | undefined): AppError {
  const hint = e?.hint?.trim() ?? '';
  return new AppError(arabicDigits(e?.message || 'حصلت مشكلة. جرّب تاني.'), CODE.test(hint) ? hint : null);
}

/** The stable code of an error thrown by call(), or null. */
export function errorCode(e: unknown): string | null {
  return e instanceof AppError ? e.code : null;
}
