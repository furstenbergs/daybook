import { defineConfig, devices } from '@playwright/test';

const PORT = 5174;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  // CI runners are slower than a laptop.
  expect: { timeout: process.env.CI ? 10_000 : 5_000 },
  use: {
    baseURL: `http://localhost:${PORT}`,
    // Use the installed Chrome: no browser download (GitHub's Ubuntu runners ship Chrome).
    channel: 'chrome',
    timezoneId: 'Europe/Zurich',
    locale: 'en-GB',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1360, height: 900 } }, testMatch: /desktop/ },
    {
      name: 'phone',
      use: { ...devices['iPhone 13'], channel: 'chrome', defaultBrowserType: 'chromium' },
      testMatch: /phone/,
    },
  ],
  webServer: [
    {
      // Stand-in for Open-Meteo (weather), so tests never call the real service.
      command: 'node tests/e2e/fake-open-meteo.mjs',
      url: 'http://localhost:5175/health',
      reuseExistingServer: false,
    },
    {
      command: `rm -rf .wrangler/e2e && wrangler d1 migrations apply DB --local --persist-to .wrangler/e2e && DAYBOOK_E2E=1 vite dev --port ${PORT} --strictPort --bypass-lock`,
      url: `http://localhost:${PORT}/api/me`,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
