import { defineConfig, devices } from '@playwright/test';

const PORT = 3104;
// Set E2E_BASE_URL to test a deployed site instead of the local runner.
const remote = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: './e2e',
  timeout: 30_000,
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: remote ?? `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1366, height: 900 } } },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
    // Engine checks: tests tagged @engines also run in WebKit (iPhone) and Firefox, locally
    // (CI installs Chromium only).
    ...(process.env.CI
      ? []
      : [
          { name: 'iphone-webkit', use: { ...devices['iPhone 13'] }, grep: /@engines/ },
          { name: 'firefox', use: { ...devices['Desktop Firefox'], viewport: { width: 1366, height: 800 } }, grep: /@engines/ },
        ]),
  ],
  webServer: remote
    ? undefined
    : {
        command: 'npx tsx src/dev.ts',
        port: PORT,
        reuseExistingServer: !process.env.CI,
        timeout: 60_000,
      },
});
