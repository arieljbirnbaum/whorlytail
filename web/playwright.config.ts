import { defineConfig, devices } from "@playwright/test";

const portFromEnv = process.env.PLAYWRIGHT_PORT;
if (typeof portFromEnv !== "string" || portFromEnv.length === 0) {
  throw new Error("PLAYWRIGHT_PORT is not set");
}
const port = portFromEnv;
const origin = `https://127.0.0.1:${port}`;
const clientAlreadyBuilt = process.env.PLAYWRIGHT_CLIENT_BUILT === "1";

export default defineConfig({
  testDir: "tests/fault",
  testMatch: "*.spec.ts",
  fullyParallel: false,
  workers: 1,
  forbidOnly: process.env.CI !== undefined,
  // TipTap + Pixi setup is heavy; CI runners need headroom past the local 30s default.
  // Chromium shares the CI runner with Firefox and WebKit, so Plan and Focus
  // schedule flows need a longer budget than a local Chromium-only run.
  timeout: process.env.CI !== undefined ? 120_000 : 60_000,
  expect: { timeout: 10_000 },
  retries: process.env.CI !== undefined ? 1 : 0,
  use: {
    baseURL: origin,
    ignoreHTTPSErrors: true,
  },
  webServer: {
    command: clientAlreadyBuilt
      ? "node ../harness/web/stub.mjs"
      : "npm run certificate && npm run build:e2e && node ../harness/web/stub.mjs",
    url: `${origin}/__test/health`,
    ignoreHTTPSErrors: true,
    reuseExistingServer: false,
    timeout: 120_000,
    env: {
      PORT: port,
      ALLOWED_ORIGIN: origin,
      SERVER_NAME: "whorlytail.test",
      CERT: "tests/cert.pem",
      KEY: "tests/key.pem",
      STATIC_DIR: "dist",
      CONFIG_JSON: JSON.stringify({
        apiOrigin: "",
        serverName: "whorlytail.test",
      }),
    },
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    { name: "firefox", use: { ...devices["Desktop Firefox"] } },
    { name: "webkit", use: { ...devices["Desktop Safari"] } },
  ],
});
