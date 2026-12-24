import { defineConfig } from '@playwright/test';
import baseConfig from './playwright.config';

export default defineConfig({
  ...baseConfig,
  testMatch: ['**/landing-booking-journey.spec.ts', '**/glass-motion.spec.ts', '**/glass-live-review.spec.ts', '**/landing-signature.spec.ts', '**/location-gate.spec.ts'],
  use: { ...(baseConfig.use ?? {}), browserName: 'webkit' },
});
