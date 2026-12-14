import { defineConfig, devices } from '@playwright/test';

const API_PORT = Number(process.env.API_PORT ?? 3100);

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: true, // test.only fails the run everywhere, not just in CI
  retries: process.env.CI ? 2 : 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    testIdAttribute: 'data-test', // getByTestId() reads data-test="..."
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'ui',
      testDir: './tests/ui',
      use: { ...devices['Desktop Chrome'], baseURL: 'https://www.saucedemo.com' },
    },
    {
      name: 'api',
      testDir: './tests/api',
      use: { baseURL: `http://localhost:${API_PORT}` },
    },
  ],
  webServer: {
    command: 'node mock-api/server.js',
    url: `http://localhost:${API_PORT}/health`,
    reuseExistingServer: !process.env.CI,
    env: { PORT: String(API_PORT) },
  },
});
