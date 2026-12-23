/**
 * Content-Security-Policy for every page (L03-17).
 *
 * Two headers:
 *  - CSP_ENFORCED: framing, <base>, plugins and form targets. Enforced since before the launch review.
 *  - cspReportOnly(): the full source allowlist, sent as Content-Security-Policy-Report-Only. Browsers
 *    report what it would block to /api/csp-report and block nothing, so it can be checked against real
 *    traffic before it is enforced.
 *
 * Scripts keep 'unsafe-inline' on purpose. Next.js only puts a nonce on pages rendered per request, so a
 * nonce would turn every static page (home, areas, /barbers, terms) dynamic. The owner deferred that
 * (docs/refactor.md). Even with 'unsafe-inline', the policy stops scripts from other sites and keeps
 * fetches, images and workers on the listed hosts.
 */

export type CspEnv = {
  /** NEXT_PUBLIC_SUPABASE_URL: database API, realtime socket and storage images. */
  supabaseUrl?: string;
  /** NEXT_PUBLIC_SENTRY_DSN: browser error reports go to its ingest host. */
  sentryDsn?: string;
  /** NEXT_PUBLIC_META_PIXEL_ID is set: allow Meta's script, beacon and image. */
  metaPixel?: boolean;
};

export const CSP_REPORT_PATH = '/api/csp-report';

export const CSP_ENFORCED = "frame-ancestors 'self'; base-uri 'self'; object-src 'none'; form-action 'self'";

const MAP_TILES = 'https://tiles.openfreemap.org';
const META_SCRIPT = 'https://connect.facebook.net';
const META_BEACON = 'https://www.facebook.com';
// the pixel's Conversions API gateway and its fallback («openbridge» in signals/config/<pixel id>). Exact hosts:
// anyone can get a name under on.aws or cloud.run. They change if the gateway is set up again in Events Manager.
const META_GATEWAY = ['https://8b-ffbbe167ddcc42afb5f860276d91024e.ecs.us-west-2.on.aws', 'https://vwdb33u4tj1q.cloud.run'];
// not a web address: inside the Facebook / Instagram app browser the pixel reads the ad's click id from properties://browser/…
const META_IN_APP = 'properties:';

/** The origin of an http(s) URL, without user info, path or key; null when unset or not http(s). */
function originOf(url: string | undefined): string | null {
  if (!url?.trim()) return null;
  try {
    const u = new URL(url.trim());
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.origin : null;
  } catch {
    return null;
  }
}

export function cspReportOnly(env: CspEnv): string {
  const db = originOf(env.supabaseUrl);
  const socket = db ? db.replace(/^http/, 'ws') : null;
  const sentry = originOf(env.sentryDsn);
  const meta = !!env.metaPixel;
  const policy: [string, (string | null | false)[]][] = [
    ['default-src', ["'self'"]],
    // wasm: the map's Arabic text plugin (public/vendor/mapbox-gl-rtl-text); this does not allow eval()
    ['script-src', ["'self'", "'unsafe-inline'", "'wasm-unsafe-eval'", meta && META_SCRIPT]],
    ['style-src', ["'self'", "'unsafe-inline'"]],
    // the pixel script also loads an image from its own host (reported live on 2026-12-22)
    ['img-src', ["'self'", 'data:', 'blob:', db, MAP_TILES, meta && META_SCRIPT, meta && META_BEACON]],
    ['font-src', ["'self'", 'data:']],
    ['connect-src', ["'self'", db, socket, sentry, MAP_TILES, meta && META_SCRIPT, meta && META_BEACON, ...(meta ? [...META_GATEWAY, META_IN_APP] : [])]],
    ['worker-src', ["'self'", 'blob:']],
    ['child-src', ["'self'", 'blob:']],
    ['frame-src', ["'self'"]],
    ['manifest-src', ["'self'"]],
    ['media-src', ["'self'", 'data:', 'blob:']],
    ['object-src', ["'none'"]],
    ['base-uri', ["'self'"]],
    ['form-action', ["'self'"]],
    ['frame-ancestors', ["'self'"]],
    ['report-uri', [CSP_REPORT_PATH]],
  ];
  return policy.map(([name, sources]) => [name, ...new Set(sources.filter((s): s is string => !!s))].join(' ')).join('; ');
}

export type CspViolation = { directive: string; blocked: string; page: string };

/**
 * One browser report, reduced to what is needed to fix the policy: the directive, the blocked origin
 * (or keyword such as inline / eval) and the page's first path segment. No query strings, ids or tokens.
 * Accepts the report-uri body ({"csp-report": {...}}) and the Reporting API body ([{type, body}]).
 */
export function cspViolation(raw: string): CspViolation | null {
  let data: unknown;
  try { data = JSON.parse(raw); } catch { return null; }
  const first = Array.isArray(data) ? data[0] : data;
  if (!first || typeof first !== 'object') return null;
  const r = ((first as Record<string, unknown>)['csp-report'] ?? (first as Record<string, unknown>).body) as Record<string, unknown> | undefined;
  if (!r || typeof r !== 'object') return null;
  const text = (...keys: string[]) => {
    for (const k of keys) if (typeof r[k] === 'string') return r[k] as string;
    return '';
  };
  const directive = text('effective-directive', 'effectiveDirective', 'violated-directive').split(' ')[0];
  if (!/^[a-z-]{3,40}$/.test(directive)) return null;
  const blockedRaw = text('blocked-uri', 'blockedURL');
  const blocked = originOf(blockedRaw) ?? (/^[a-z-]{1,20}:?$/.test(blockedRaw) ? blockedRaw.replace(/:$/, '') : blockedRaw ? 'other' : 'inline');
  let page = '/';
  try { page = '/' + (new URL(text('document-uri', 'documentURL')).pathname.split('/')[1] ?? ''); } catch { /* keep / */ }
  return { directive, blocked, page: page.slice(0, 40) };
}
