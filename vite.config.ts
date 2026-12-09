import { cloudflare } from '@cloudflare/vite-plugin';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// DAYBOOK_E2E=1: separate local D1 and a fixed dev user for Playwright.
const e2e = process.env.DAYBOOK_E2E === '1';

export default defineConfig({
  plugins: [
    react(),
    cloudflare(
      e2e
        ? {
            persistState: { path: '.wrangler/e2e' },
            inspectorPort: false,
            config: (c) => ({
              vars: {
                ...c.vars,
                ENVIRONMENT: 'development',
                DEV_USER_EMAIL: 'e2e@example.com',
                // tests/e2e/fake-open-meteo.mjs instead of the real service.
                OPEN_METEO_URL: 'http://localhost:5175',
                OPEN_METEO_GEOCODING_URL: 'http://localhost:5175',
              },
            }),
          }
        : {},
    ),
  ],
});
