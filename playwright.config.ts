import { defineConfig, devices } from '@playwright/test';

/** End-to-end tests run against the production build (vite preview). */
export default defineConfig({
  testDir: 'e2e',
  timeout: 180_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  use: {
    baseURL: 'http://localhost:4180/',
    serviceWorkers: 'block',
    trace: 'retain-on-failure',
  },
  // Locally the installed Chrome is used (PW_CHANNEL=chromium for Playwright's own build, as CI does).
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], channel: process.env.PW_CHANNEL ?? (process.env.CI ? 'chromium' : 'chrome') } }],
  webServer: {
    command: 'npx vite build && npx vite preview --port 4180 --strictPort',
    url: 'http://localhost:4180/',
    reuseExistingServer: !process.env.CI,
    timeout: 180_000,
  },
});
