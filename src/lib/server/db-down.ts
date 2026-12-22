import 'server-only';
/**
 * The answer when a database lookup a route depends on fails. Never answer «wrong code» / «wrong password» /
 * «free number» on a database error: the person would act on something that isn't true. Logged for the team.
 */
export const DB_DOWN = 'مقدرناش نوصل للسيرفر دلوقتي. جرّب تاني بعد شوية.';

/** One log line: when Supabase is unreachable the error text is Cloudflare's whole HTML page, so keep its title only. */
export const logLine = (text: string) =>
  text.replace(/<!doctype[\s\S]*/i, (page) => /<title>([^<]*)/i.exec(page)?.[1].trim() || 'HTML error page').slice(0, 500);

export function dbDown(where: string) {
  console.error(`${where}: database lookup failed`);
  return Response.json({ error: DB_DOWN }, { status: 503, headers: { 'Cache-Control': 'no-store' } });
}

/**
 * The text to show for a database error: our own Arabic message only when a rule raised it (P0001);
 * anything else (a bug, a timeout, a missing grant) is logged and shown as `fallback`, never as raw Postgres text.
 */
export function dbMessage(err: { message: string; code?: string | null } | null | undefined, fallback: string, where = 'db'): string {
  if (err?.code === 'P0001' && err.message) return err.message;
  if (err) console.error(logLine(`${where}: ${err.code ?? 'error'} ${err.message}`));
  return fallback;
}

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
