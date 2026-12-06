import { defineConfig, devices } from '@playwright/test'

/**
 * apps/web/playwright.config.ts
 * Playwright E2E configuration for STUVIN Pilot Release Gate.
 */
const runQaSuite =
  process.env.STUVIN_RUN_QA_SUITE === 'true' ||
  process.argv.some((arg) => arg.includes('qa-suite'))

export default defineConfig({
  testDir: './e2e',
  ...(runQaSuite ? {} : { testIgnore: ['**/qa-suite/**'] }),
  fullyParallel: false,
  workers: 1, // Sequential deterministic execution
  retries: 0,
  timeout: 30000,
  expect: {
    timeout: 5000,
  },
  reporter: [
    ['list'],
    ['html', { open: 'never', outputFolder: 'playwright-report' }],
  ],
  use: {
    baseURL: 'http://localhost:4000',
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  ...(process.env.CI
    ? {}
    : {
        webServer: {
          command: 'pnpm dev',
          url: 'http://localhost:4000',
          reuseExistingServer: true,
          timeout: 120000,
        },
      }),
})
