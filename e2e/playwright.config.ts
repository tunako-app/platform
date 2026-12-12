import { defineConfig } from '@playwright/test';

// One worker, files in order: the journey builds an organisation step by step, the axe pass reads it.
export default defineConfig({
  testDir: 'tests',
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 20_000 },
  reporter: 'list',
  outputDir: 'test-results',
  use: {
    headless: true,
    locale: 'fr-FR',
    trace: 'retain-on-failure',
    actionTimeout: 15_000,
    launchOptions: {
      executablePath: process.env.PW_CHROMIUM_PATH ?? '/opt/pw-browsers/chromium',
      // A call needs a camera and a microphone: Chromium makes up both (a test pattern and a beep), and answers the
      // permission prompt by itself.
      args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
    },
  },
});
