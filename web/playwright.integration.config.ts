import { defineConfig, devices } from "@playwright/test";

const portFromEnv = process.env.PLAYWRIGHT_PORT;
if (typeof portFromEnv !== "string" || portFromEnv.length === 0) {
  throw new Error("PLAYWRIGHT_PORT is not set");
}
const port = portFromEnv;
const backendPort = "8711";
const origin = `https://127.0.0.1:${port}`;
const serverBin = process.env.WHORLYTAIL_SERVER;
if (typeof serverBin !== "string" || serverBin.length === 0) {
  throw new Error(
    "WHORLYTAIL_SERVER must point at the whorlytail-server binary",
  );
}
const clientAlreadyBuilt = process.env.PLAYWRIGHT_CLIENT_BUILT === "1";

export default defineConfig({
  testDir: "tests/integration",
  testMatch: "*.spec.ts",
  fullyParallel: false,
  workers: 1,
  forbidOnly: process.env.CI !== undefined,
  // Argon2id sign-up on the real server plus TipTap/Pixi setup needs headroom.
  timeout: 120_000,
  expect: { timeout: 20_000 },
  retries: process.env.CI !== undefined ? 1 : 0,
  use: {
    baseURL: origin,
    ignoreHTTPSErrors: true,
  },
  webServer: {
    command: clientAlreadyBuilt
      ? "node ../harness/web/integration-front.mjs"
      : "npm run certificate && npm run build:e2e && node ../harness/web/integration-front.mjs",
    url: `${origin}/__test/health`,
    ignoreHTTPSErrors: true,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      PORT: port,
      BACKEND_PORT: backendPort,
      ALLOWED_ORIGIN: origin,
      SERVER_NAME: "whorlytail.test",
      CERT: "tests/cert.pem",
      KEY: "tests/key.pem",
      STATIC_DIR: "dist",
      WHORLYTAIL_SERVER: serverBin,
      WHORLYTAIL_CONFIG_TEMPLATE: "../harness/web/integration-config.yaml",
    },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
