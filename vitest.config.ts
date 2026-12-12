import { defineConfig } from 'vitest/config';
import path from 'node:path';

export default defineConfig({
  // 'server-only' throws outside a React Server build; tests run server modules directly
  resolve: { alias: { '@': path.resolve(__dirname, 'src'), 'server-only': path.resolve(__dirname, 'src/test/server-only.ts') } },
  test: { environment: 'node', include: ['src/**/*.test.ts'] },
});
