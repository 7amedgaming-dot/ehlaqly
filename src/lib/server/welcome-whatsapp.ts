import 'server-only';
import { BEON_TEMPLATE_URL, beonReady } from './beon';
import { logLine } from './db-down';
import { admin } from './otp';

type Welcome = { id: string; phone: string; name: string; shop: string };

// Meta refuses line breaks and long runs of spaces inside a template value, and an empty one.
const value = (text: string, fallback: string) => text.replace(/\s+/g, ' ').trim().slice(0, 60) || fallback;

/** WhatsApp welcome for new shop owners, with the approved BeOn template: {{1}} = his first name, {{2}} = the shop.
 *  Off until Railway has BEON_WELCOME_TEMPLATE_ID (the template's number in BeOn). Never throws. */
export async function flushShopWelcomes() {
  const template = Number(process.env.BEON_WELCOME_TEMPLATE_ID);
  if (!beonReady() || !Number.isInteger(template) || template <= 0) return;
  try {
    const db = admin();
    const { data, error } = await db.rpc('claim_shop_welcomes');
    if (error) { console.error(logLine(`welcome: claim failed: ${error.message}`)); return; }
    await Promise.all(((data ?? []) as Welcome[]).map(async (w) => {
      const name = value(w.name, 'كابتن');
      const res = await fetch(BEON_TEMPLATE_URL, {
        method: 'POST',
        headers: { 'beon-token': String(process.env.BEON_API_KEY), 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ phoneNumber: w.phone, name, template_id: template, template_vars: [name, value(w.shop, 'محلك')] }),
        signal: AbortSignal.timeout(15_000),
      }).catch(() => null);
      if (res) {
        const j = (await res.json().catch(() => ({}))) as { status?: number; message?: string };
        if (!res.ok || (typeof j.status === 'number' && j.status >= 300)) {   // e.g. no balance: tried again in an hour
          console.error('welcome: BeOn refused:', res.status, String(j.message ?? '').slice(0, 80));
          return;
        }
      } else console.error('welcome: no answer from BeOn, not sent again');   // it may have arrived: never send it twice
      const { error: fe } = await db.rpc('finish_shop_welcome', { p_shop: w.id });
      if (fe) console.error(logLine(`welcome: finish failed: ${fe.message}`));
    }));
  } catch (e) { console.error(`welcome: flush failed: ${(e as Error).message}`); }   // must not interrupt push
}
