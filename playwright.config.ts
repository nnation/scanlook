import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 90_000,
  reporter: [['list']],
  use: {
    // Uses the system Chrome; set CHROME_PATH to override.
    launchOptions: { executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome' },
    acceptDownloads: true,
    viewport: { width: 1400, height: 1000 },
  },
});
