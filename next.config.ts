import type { NextConfig } from 'next';
import { withSentryConfig } from '@sentry/nextjs/config';
import { CSP_ENFORCED, cspReportOnly } from './src/lib/csp';

// Full source allowlist, reported only (L03-17): see src/lib/csp.ts. Built from the same public settings the
// browser bundle uses, so each environment lists its own database and Sentry host.
const cspReport = cspReportOnly({
  supabaseUrl: process.env.NEXT_PUBLIC_SUPABASE_URL,
  sentryDsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  metaPixel: /^\d+$/.test(process.env.NEXT_PUBLIC_META_PIXEL_ID?.trim() ?? ''),
});

const supabase = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // the shop page's photos (LiveShop.tsx): only our public bucket. A photo's name is never reused, so a day is safe.
  images: {
    remotePatterns: supabase ? [new URL('/storage/v1/object/public/shop-photos/**', supabase)] : [],
    minimumCacheTTL: 86400,
  },
  experimental: { globalNotFound: true },
  // Old demo pages (removed): send any saved or printed link to the real page.
  async redirects() {
    return [
      { source: '/shop', destination: '/barber', permanent: false },
      { source: '/q/:slug', destination: '/s/:slug?r=1', permanent: false },   // printed QR posters count as referrals
      // the shop's TV / tablet queue screen was removed (master plan: no external screen): old links open the shop page
      { source: '/tv/:slug', destination: '/s/:slug', permanent: false },
      { source: '/screen/:slug', destination: '/s/:slug', permanent: false },
      // home visits were removed (2026-11-30): old links and notifications land on «حجوزاتي»
      { source: '/visit', destination: '/bookings', permanent: false },
      // short internal link to the Google Play listing (notifications may only carry internal paths)
      { source: '/play', destination: 'https://play.google.com/store/apps/details?id=com.ehlaqly.app', permanent: false },
    ];
  },
  // The Android app file downloads as an app (not as a zip or text) from /app.
  async headers() {
    return [{
      // Browser security for every page: no framing by other sites (same-origin only, for the «موبايل» view
      // frame at /phone), no MIME sniffing, a strict referrer,
      // and only the device features the app uses (location for nearby barbers).
      source: '/:path*',
      headers: [
        { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
        { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
        { key: 'Permissions-Policy', value: 'geolocation=(self), camera=(), microphone=(), payment=(), usb=(), interest-cohort=()' },
        { key: 'Content-Security-Policy', value: CSP_ENFORCED },
        // production only: the dev server needs eval and would report it on every page
        ...(process.env.NODE_ENV === 'production' ? [{ key: 'Content-Security-Policy-Report-Only', value: cspReport }] : []),
        { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
      ],
    }, {
      // the service worker always fresh, allowed for the whole site (was in vercel.json)
      source: '/sw.js',
      headers: [
        { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
        { key: 'Service-Worker-Allowed', value: '/' },
      ],
    }, {
      // Android checks this file to open site links in the app
      source: '/.well-known/assetlinks.json',
      headers: [
        { key: 'Content-Type', value: 'application/json' },
        { key: 'Access-Control-Allow-Origin', value: '*' },
      ],
    }, {
      source: '/ehlaqly.apk',
      headers: [
        { key: 'Content-Type', value: 'application/vnd.android.package-archive' },
        { key: 'Content-Disposition', value: 'attachment; filename="ehlaqly.apk"' },
        { key: 'Cache-Control', value: 'public, max-age=3600' },
      ],
    }];
  },
};

// Source maps go to Sentry (readable stack traces) only when SENTRY_AUTH_TOKEN is set on the build host;
// they are deleted after the upload, so the site never serves them.
export default withSentryConfig(nextConfig, {
  org: 'ehlaqly',
  project: 'ehlaqly-web',
  authToken: process.env.SENTRY_AUTH_TOKEN,
  release: { name: process.env.RAILWAY_GIT_COMMIT_SHA },
  sourcemaps: { disable: !process.env.SENTRY_AUTH_TOKEN, deleteSourcemapsAfterUpload: true },
  silent: true,
  telemetry: false,
});
