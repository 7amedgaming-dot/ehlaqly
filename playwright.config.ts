import { defineConfig } from '@playwright/test';

const baseURL = 'http://localhost:3179';

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  forbidOnly: !!process.env.CI,
  expect: { timeout: 12_000 },
  use: { baseURL, serviceWorkers: 'block', channel: process.env.PLAYWRIGHT_CHANNEL },
  webServer: [{
    command: 'node e2e/fixture-gateway.cjs',
    url: 'http://127.0.0.1:3199/health',
  }, {
    command: 'npm run build && npm run start -- --port 3179',
    url: `${baseURL}/api/health`,
    timeout: 180_000,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: 'http://127.0.0.1:3199',
      NEXT_PUBLIC_SUPABASE_ANON_KEY: 'browser-fixture',
      NEXT_TELEMETRY_DISABLED: '1',
    },
  }],
});
