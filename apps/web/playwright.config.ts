import { defineConfig } from '@playwright/test';

const PORT = 4317;

export default defineConfig({
  testDir: './e2e',
  workers: 2,
  reporter: [['list']],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    // Uses the installed Microsoft Edge; set E2E_CHANNEL=chrome to use Chrome.
    channel: process.env.E2E_CHANNEL ?? 'msedge',
    viewport: { width: 1366, height: 768 },
    trace: 'retain-on-failure',
  },
  webServer: {
    command: `npm run build && npm run preview -- --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
