import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end tests exercise the real dev Supabase project (not a mock), so
 * they need SUPABASE_SERVICE_ROLE_KEY to create/delete a throwaway test
 * user — see tests/e2e/global-setup.ts and docs/TESTING.md. Deliberately
 * not wired into CI: it mutates live dev data and needs a secret no CI
 * pipeline is configured with yet. Run it locally with `npm run test:e2e`.
 *
 * `workers: 1` is required, not just an optimization: every spec file
 * shares the one throwaway test user global-setup.ts creates, and mutates
 * its real account state (organizations, MFA factors) across files, not
 * just within one — two files running concurrently raced against the same
 * account and produced spurious failures.
 */
export default defineConfig({
  testDir: "./tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  globalTeardown: "./tests/e2e/global-teardown.ts",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: "list",
  // Raised from Playwright's 5s default: this sandbox's proxied path to
  // the dev Supabase project has shown some mutations (ones firing
  // several triggers — audit, notifications, reminder recompute) taking
  // longer than 5s under load, intermittently failing assertions that
  // immediately follow a write. Harmless for faster runs; just more
  // patient when the sandbox itself is slow.
  expect: {
    timeout: 15_000,
  },
  use: {
    baseURL: "http://localhost:3000",
    trace: "off",
  },
  webServer: {
    command: "npm run build && npm run start",
    url: "http://localhost:3000",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  },
  projects: [
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        launchOptions: {
          executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
        },
      },
    },
  ],
});
