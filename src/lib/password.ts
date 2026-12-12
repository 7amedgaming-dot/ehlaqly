/** Password rules shared by every password screen (same limits as the server: 8 to 72 characters). */
export const PW_MIN = 8;   // refactor PR 6 (owner to confirm); sign-in still accepts older shorter passwords
export const PW_MAX = 72;

/** Checks a new password (and its repeat). Returns an Arabic error, or null when it's fine. */
export function newPasswordError(next: string, again: string, current?: string): string | null {
  if (next.length < PW_MIN) return `كلمة السر الجديدة لازم تكون ${PW_MIN} حروف أو أرقام على الأقل.`;
  if (next.length > PW_MAX) return `كلمة السر طويلة قوي (أقصى حد ${PW_MAX}).`;
  if (current !== undefined && next === current) return 'كلمة السر الجديدة لازم تكون غير الحالية.';
  if (next !== again) return 'كلمتين السر الجداد مش زي بعض.';
  return null;
}

/** A rough strength hint for the person (not a rule). 0 weak · 1 ok · 2 strong. */
export function passwordStrength(p: string): 0 | 1 | 2 {
  if (p.length < 8) return 0;
  const kinds = [/[a-z]/i, /\d/, /[^a-z\d]/i].filter((r) => r.test(p)).length;
  return p.length >= 10 && kinds >= 2 ? 2 : 1;
}
