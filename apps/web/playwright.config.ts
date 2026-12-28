import { defineConfig, devices } from "@playwright/test";

// PLAYWRIGHT_BASE_URL runs the suite against a server that is already up
// (for example `next start --port 3006` while the Docker stack holds 3001).
const external = process.env.PLAYWRIGHT_BASE_URL;
const baseURL = external || "http://127.0.0.1:3001";

export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  // A stand-in API on port 3000 for what the Next server asks the backend itself.
  globalSetup: "./tests/global-setup.ts",
  fullyParallel: true,
  workers: 3,
  use: {
    baseURL,
    serviceWorkers: "block",
    ...devices["Desktop Chrome"],
    // Voice tests synthesise the microphone with Web Audio after a few awaits
    // following the click; headless Chromium on Linux CI may otherwise keep
    // those AudioContexts suspended (autoplay policy) and hear only silence.
    launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] },
    trace: "retain-on-failure",
  },
  webServer: external
    ? undefined
    : {
        command: "pnpm run start",
        url: baseURL,
        reuseExistingServer: !process.env.CI,
        timeout: 60000,
      },
});
