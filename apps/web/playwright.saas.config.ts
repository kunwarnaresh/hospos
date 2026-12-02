// Browser tests of business accounts, against the real API and a throwaway database.
import { defineConfig } from '@playwright/test';

const PORT = 4319;
/** The web server with its /api proxy, as used in development. */
export const PROXY_PORT = 4320;

export default defineConfig({
  testDir: './e2e-saas',
  workers: 2,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list']],
  outputDir: 'test-results/saas',
  globalTeardown: './e2e-saas/teardown.ts',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    channel: process.env.E2E_CHANNEL ?? 'msedge',
    viewport: { width: 1366, height: 768 },
    trace: 'retain-on-failure',
  },
  webServer: [
    {
      command: 'npm run build && npx tsx ../api/scripts/e2e-server.ts',
      url: `http://127.0.0.1:${PORT}/api/health`,
      reuseExistingServer: false,
      timeout: 180_000,
      env: { PORT: String(PORT) },
    },
    {
      command: `npm run preview -- --host 127.0.0.1 --port ${PROXY_PORT} --strictPort`,
      url: `http://127.0.0.1:${PROXY_PORT}`,
      reuseExistingServer: false,
      timeout: 60_000,
      env: { API_PORT: String(PORT) },
    },
  ],
});
