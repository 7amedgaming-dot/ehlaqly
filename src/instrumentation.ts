import { PHASE_PRODUCTION_BUILD } from 'next/constants';
import * as Sentry from '@sentry/nextjs';
import { sentryPrivacy } from '@/lib/sentry-scrub';

export function register() {
  const hosted = process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_ENVIRONMENT_NAME || process.env.VERCEL;
  if (hosted && process.env.NEXT_PHASE !== PHASE_PRODUCTION_BUILD && !process.env.OTP_SECRET?.trim()) {
    throw new Error('OTP_SECRET is required for this deployment.');
  }
  // Error monitoring: off until NEXT_PUBLIC_SENTRY_DSN is set. Errors only, no performance tracing.
  Sentry.init({
    dsn: process.env.NEXT_PUBLIC_SENTRY_DSN || undefined,
    environment: process.env.RAILWAY_ENVIRONMENT_NAME || process.env.NODE_ENV,
    release: process.env.RAILWAY_GIT_COMMIT_SHA,
    ...sentryPrivacy,
    // the API routes log handled failures with console.error (already written without personal data): send those too
    integrations: process.env.NEXT_RUNTIME === 'nodejs' ? [Sentry.captureConsoleIntegration({ levels: ['error'] })] : [],
  });
}

// Uncaught errors in pages, API routes and the proxy.
export const onRequestError = Sentry.captureRequestError;
