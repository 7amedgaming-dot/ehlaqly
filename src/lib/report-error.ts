type Sdk = Pick<typeof import('./sentry-client'), 'captureException'>;
let sdk: Promise<Sdk> | null = null;

/** The Sentry browser code, fetched once. A failed fetch is tried again with the next error. */
const load = () => (sdk ??= import('./sentry-client').catch((e) => { sdk = null; throw e; }));

/** Browser errors to Sentry: off until NEXT_PUBLIC_SENTRY_DSN is set. */
const on = () => !!process.env.NEXT_PUBLIC_SENTRY_DSN;

/** Sends one error. `unhandled` names the browser event that caught it, as Sentry's own listener would. */
export function reportError(error: unknown, unhandled?: 'onerror' | 'onunhandledrejection') {
  if (!on()) return;
  void load().then((s) => s.captureException(error, unhandled && { mechanism: { type: unhandled, handled: false } })).catch(() => {});
}

/** Fetches Sentry once the page is loaded and idle; what breaks before that is caught here and sent too. */
export function startErrorReports() {
  if (!on()) return;
  const error = (e: ErrorEvent) => { if (e.error) reportError(e.error, 'onerror'); };
  const rejection = (e: PromiseRejectionEvent) => reportError(e.reason, 'onunhandledrejection');
  window.addEventListener('error', error);
  window.addEventListener('unhandledrejection', rejection);
  const start = () => void load().then(() => {
    // Sentry listens by itself from here
    window.removeEventListener('error', error);
    window.removeEventListener('unhandledrejection', rejection);
  }).catch(() => {});
  const idle = () => (window.requestIdleCallback ? window.requestIdleCallback(start, { timeout: 5000 }) : setTimeout(start, 2000));
  if (document.readyState === 'complete') idle(); else window.addEventListener('load', idle, { once: true });
}
