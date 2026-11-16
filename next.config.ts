import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  eslint: { ignoreDuringBuilds: true },
  // The Android app file downloads as an app (not as a zip or text) from /app.
  async headers() {
    return [{
      source: '/ehlaqly.apk',
      headers: [
        { key: 'Content-Type', value: 'application/vnd.android.package-archive' },
        { key: 'Content-Disposition', value: 'attachment; filename="ehlaqly.apk"' },
        { key: 'Cache-Control', value: 'public, max-age=3600' },
      ],
    }];
  },
};

export default nextConfig;
