import { defineConfig, devices } from '@playwright/test';

import { appUrl } from './e2e/env';

const ci = !!process.env.CI;

// The browser tests: the real web build, against made-up people and places.
// Nothing here reaches the live project; see e2e/fixtures.ts.
export default defineConfig({
  testDir: './e2e/tests',
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  workers: ci ? 2 : undefined,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: ci ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: appUrl,
    locale: 'en-PH',
    timezoneId: 'Asia/Manila',
    serviceWorkers: 'block',
    contextOptions: { reducedMotion: 'reduce' },
    launchOptions: {
      // The second lock on the door: this browser cannot look up any host.
      args: ['--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1'],
    },
    trace: 'retain-on-failure',
  },
  webServer: { command: 'node e2e/serve.mjs', url: appUrl, reuseExistingServer: false },
});
