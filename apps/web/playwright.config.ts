import { defineConfig, devices } from "@playwright/test";

const apiOrigin = "http://127.0.0.1:8080";
const webOrigin = "http://127.0.0.1:5173";
const databaseUrl =
  process.env.DATABASE_URL ?? "postgres://cs2analyzer:cs2analyzer@127.0.0.1:5432/cs2analyzer";

export default defineConfig({
  testDir: "./e2e",
  timeout: 120_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  use: {
    baseURL: webOrigin,
    trace: "on-first-retry",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "cargo run --quiet --manifest-path ../server/Cargo.toml",
      url: `${apiOrigin}/healthz`,
      timeout: 600_000,
      reuseExistingServer: !process.env.CI,
      env: {
        DATABASE_URL: databaseUrl,
        SESSION_SECRET: "cs2analyzer-e2e-session-secret-32b",
        PUBLIC_BASE_URL: apiOrigin,
        FRONTEND_ORIGIN: webOrigin,
        DEV_AUTH_BYPASS: "true",
        BIND_ADDR: "127.0.0.1:8080",
        RUST_LOG: "info",
      },
    },
    {
      command: "npm run dev -- --host 127.0.0.1 --port 5173 --strictPort",
      url: webOrigin,
      timeout: 120_000,
      reuseExistingServer: !process.env.CI,
      env: {
        VITE_API_URL: apiOrigin,
        VITE_DEV_AUTH: "true",
      },
    },
  ],
});
