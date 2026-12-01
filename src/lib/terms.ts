/**
 * The version of the terms and privacy policy a new account accepts (R9.8). Change it when
 * /terms or /privacy change in a way people must accept again; the format is YYYY-MM.
 */
export const TERMS_VERSION = '2026-11';

/** Server routes: a sign-up body must carry `accept: true`. */
export const NEED_TERMS = 'لازم توافق على الشروط وسياسة الخصوصية الأول.';
export const acceptedTerms = (body: unknown) => (body as { accept?: unknown } | null)?.accept === true;
