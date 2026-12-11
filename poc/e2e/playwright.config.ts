import { defineConfig } from '@playwright/test';

// The sandbox browser lives outside Playwright's default cache: PW_CHROMIUM_PATH points at it.
// Never run `playwright install`. The stack (infra + `npm run start` + `npm run seed`) must be up.
export default defineConfig({
  testDir: './tests',
  timeout: 60_000,
  workers: 1,
  use: {
    headless: true,
    deviceScaleFactor: 1,
    launchOptions: process.env.PW_CHROMIUM_PATH ? { executablePath: process.env.PW_CHROMIUM_PATH } : {},
  },
});
