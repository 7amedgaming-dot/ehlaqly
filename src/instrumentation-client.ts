import * as Sentry from '@sentry/nextjs';
import { sentryPrivacy } from '@/lib/sentry-scrub';

// Browser errors to Sentry: off until NEXT_PUBLIC_SENTRY_DSN is set. Errors only (no tracing, no session replay).
Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN || undefined,
  // same names as the server side (RAILWAY_ENVIRONMENT_NAME), so one project holds both sites apart
  environment: location.hostname === 'ehlaqly.com' ? 'production' : location.hostname.includes('staging') ? 'staging' : 'development',
  ...sentryPrivacy,
});
