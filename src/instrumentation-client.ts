import * as Sentry from '@sentry/nextjs';
import { sentryPrivacy } from '@/lib/sentry-scrub';

// Browser errors to Sentry: off until NEXT_PUBLIC_SENTRY_DSN is set. Errors only (no tracing, no session replay).
Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN || undefined,
  ...sentryPrivacy,
});
