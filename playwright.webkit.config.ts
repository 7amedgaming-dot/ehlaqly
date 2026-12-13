import { defineConfig } from '@playwright/test';
import baseConfig from './playwright.config';

export default defineConfig({
  ...baseConfig,
  testMatch: '**/landing-booking-journey.spec.ts',
  use: { ...(baseConfig.use ?? {}), browserName: 'webkit' },
});
