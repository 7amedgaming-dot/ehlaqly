import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const sent = vi.fn();
let loads = 0;
vi.mock('./sentry-client', () => { loads += 1; return { captureException: sent }; });

/** Only what startErrorReports touches: events, the load state and the idle callback. */
let page: EventTarget & { requestIdleCallback?: (fn: () => void) => void };
let idle: (() => void) | undefined;
const fire = (type: string, extra: object = {}) => page.dispatchEvent(Object.assign(new Event(type), extra));

beforeEach(() => {
  vi.resetModules(); sent.mockClear(); loads = 0; idle = undefined;
  page = new EventTarget(); page.requestIdleCallback = (fn) => { idle = fn; };
  vi.stubGlobal('window', page); vi.stubGlobal('document', { readyState: 'loading' });
  vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', 'https://key@sentry.invalid/1');
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it('waits for the page to load and be idle, then hands over to Sentry', async () => {
  (await import('./report-error')).startErrorReports();
  expect(idle).toBeUndefined();
  fire('load');
  expect(loads).toBe(0);
  idle!();
  await vi.waitFor(() => expect(loads).toBe(1));
  await new Promise((r) => setTimeout(r));
  fire('error', { error: new Error('late') });   // Sentry's own listener takes it from here
  await new Promise((r) => setTimeout(r));
  expect(sent).not.toHaveBeenCalled();
});

it('sends what breaks before Sentry is there, marked as unhandled', async () => {
  (await import('./report-error')).startErrorReports();
  const a = new Error('a'), b = new Error('b');
  fire('error', { error: a });
  fire('unhandledrejection', { reason: b });
  await vi.waitFor(() => expect(sent).toHaveBeenCalledTimes(2));
  expect(sent).toHaveBeenCalledWith(a, { mechanism: { type: 'onerror', handled: false } });
  expect(sent).toHaveBeenCalledWith(b, { mechanism: { type: 'onunhandledrejection', handled: false } });
});

it('does nothing without a DSN', async () => {
  vi.stubEnv('NEXT_PUBLIC_SENTRY_DSN', '');
  const { reportError, startErrorReports } = await import('./report-error');
  startErrorReports(); fire('load'); fire('error', { error: new Error('x') }); reportError(new Error('y'));
  await new Promise((r) => setTimeout(r));
  expect(idle).toBeUndefined();
  expect(loads).toBe(0);
});
