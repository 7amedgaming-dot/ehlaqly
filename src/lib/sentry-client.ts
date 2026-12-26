import { captureException, init } from '@sentry/nextjs';
import { sentryPrivacy } from './sentry-scrub';

// Loaded only through report-error.ts, after the page: imported directly it adds its size to every page.
// Errors only (no tracing, no session replay).
init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN || undefined,
  // same names as the server side (RAILWAY_ENVIRONMENT_NAME), so one project holds both sites apart
  environment: location.hostname === 'ehlaqly.com' ? 'production' : location.hostname.includes('staging') ? 'staging' : 'development',
  // scripts that in-app browsers and extensions put in the page: not ours, and they hide the real errors
  denyUrls: [/browser_declutter/, /\/executors\/\d+\.js/],
  ...sentryPrivacy,
});

export { captureException };
