/**
 * Hide amounts (Ehlaqly 2.0 decision 41): one tap on the desk hides the money totals (home, reports, accounts,
 * debts, customer files, pay slips) so a customer standing at the counter can't read them. Display only, on this
 * device; the POS, the catalogue prices and printed invoices always show their amounts, because selling needs them.
 * The desk sets the flag and re-renders; money() (pos-lib) and fmt() (acc-lib) read it.
 */
const KEY = 'ehlaqly:hide-money';
export const MONEY_MASK = '••••';
let masked = false;

export const moneyMasked = () => masked;
export function setMoneyMasked(v: boolean) { masked = v; }

/** The saved choice on this device (false when storage is off). */
export function loadMoneyMasked(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}
export function saveMoneyMasked(v: boolean) {
  try { if (v) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* storage off: this visit only */ }
}
