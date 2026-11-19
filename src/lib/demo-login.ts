/**
 * The owner's demo account: typing 0000 as the phone and 0000 as the password opens «تيست»
 * (a barber whose shop is shown with the test badge; it can also browse and book as a customer).
 * The account's real password is long and random; only the server signs it in, and only for this
 * exact pair. Turn it off on the host with DEMO_LOGIN=0. Made by scripts/seed-demo.cjs.
 */
export const DEMO_LOGIN = '0000';
export const DEMO_PASSWORD = '0000';
export const DEMO_EMAIL = '0000@demo.ehlaqly.app';

/** Is this what the person typed for the demo account? (digits only, Arabic digits allowed) */
export function isDemoLogin(phone: string, password: string): boolean {
  const latin = (s: string) => String(s ?? '').replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))).trim();
  return latin(phone).replace(/[\s-]/g, '') === DEMO_LOGIN && latin(password) === DEMO_PASSWORD;
}

export const demoOn = (env: Record<string, string | undefined> = process.env) => env.DEMO_LOGIN !== '0';
