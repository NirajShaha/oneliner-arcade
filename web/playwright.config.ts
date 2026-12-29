import { defineConfig, devices } from "@playwright/test";

const databaseUrl =
  process.env.DATABASE_URL ?? "postgresql://arcade:arcade@localhost:5432/arcade";
const apiDatabaseUrl =
  process.env.E2E_API_DATABASE_URL ??
  databaseUrl.replace(/^postgresql(?:\+\w+)?:\/\//, "postgresql+asyncpg://");

function definedEnv(overrides: Record<string, string>): Record<string, string> {
  const merged: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined) merged[key] = value;
  }
  return { ...merged, ...overrides };
}

const useExternalServers = Boolean(process.env.E2E_EXTERNAL_SERVERS);

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  timeout: 120_000,
  expect: {
    timeout: 10_000,
  },
  reporter: process.env.CI
    ? [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]]
    : "list",
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://127.0.0.1:3000",
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    video: "off",
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        viewport: { width: 1440, height: 900 },
      },
      testIgnore: /mobile\.spec\.ts/,
    },
    {
      name: "mobile-chromium",
      use: {
        ...devices["Pixel 7"],
        viewport: { width: 375, height: 812 },
        isMobile: true,
        hasTouch: true,
      },
      testMatch: /mobile\.spec\.ts/,
    },
  ],
  webServer: useExternalServers
    ? undefined
    : [
        {
          command:
            "uv --directory ../api run uvicorn tests.mock_app:app --host 127.0.0.1 --port 8000",
          url: "http://127.0.0.1:8000/healthz",
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
          env: definedEnv({
            DATABASE_URL: apiDatabaseUrl,
            BETTER_AUTH_URL: "http://127.0.0.1:3000",
            CONNECTIONS_ENCRYPTION_KEY:
              process.env.CONNECTIONS_ENCRYPTION_KEY ?? "1".repeat(64),
          }),
        },
        {
          command: "node scripts/start-e2e-web.mjs",
          url: "http://127.0.0.1:3000",
          reuseExistingServer: !process.env.CI,
          timeout: 120_000,
          env: definedEnv({
            DATABASE_URL: databaseUrl,
            BETTER_AUTH_URL: "http://127.0.0.1:3000",
            BETTER_AUTH_SECRET:
              process.env.BETTER_AUTH_SECRET ??
              "e2e-only-better-auth-secret-not-for-production-0123456789",
            API_URL: "http://127.0.0.1:8000",
            PORT: "3000",
            HOSTNAME: "127.0.0.1",
          }),
        },
      ],
});
