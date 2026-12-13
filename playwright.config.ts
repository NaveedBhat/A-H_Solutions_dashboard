import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  globalSetup: './tests/local-setup.ts',
  testDir: 'tests',
  testMatch: /.*\.spec\.ts/,
  use: { ...devices['Desktop Chrome'], baseURL: process.env.ATTENDANCE_TEST_BASE_URL ?? 'http://127.0.0.1:3001', channel: 'chrome' },
  workers: 1,
});
