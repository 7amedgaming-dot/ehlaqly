/**
 * Stable error codes from the database. A database rule that the app reacts to raises
 * `using errcode = 'P0001', hint = '<code>'` (see supabase/migrations/20261208000200_error_codes.sql);
 * the screen shows the Arabic message and branches on the code, never on the Arabic text.
 */

/** Codes the database raises and the app branches on. Add a code here when a migration adds one. */
export type ErrorCode = 'booking_active' | 'slot_full' | 'not_allowed' | 'plan_not_found' | 'bad_price' | 'bad_limit' | 'bad_discount'
  | 'service_price_limit' | 'expense_amount_limit' | 'bad_service_details' | 'expense_unavailable'
  | 'own_account' | 'admin_account' | 'account_not_found' | 'shop_deleted';

export class AppError extends Error {
  constructor(message: string, readonly code: string | null = null) {
    super(message);
    this.name = 'AppError';
  }
}

const CODE = /^[a-z][a-z0-9_]{1,40}$/;

/** A PostgREST/Supabase error (message + hint) as an AppError; the hint is a code only when it looks like one. */
export function toAppError(e: { message?: string | null; hint?: string | null } | null | undefined): AppError {
  const hint = e?.hint?.trim() ?? '';
  return new AppError(e?.message || 'حصلت مشكلة. جرّب تاني.', CODE.test(hint) ? hint : null);
}

/** The stable code of an error thrown by call(), or null. */
export function errorCode(e: unknown): string | null {
  return e instanceof AppError ? e.code : null;
}
