import { defineConfig, devices } from "@playwright/test";
// Runs the suites against an already running production server on another port
// (e.g. `next start --port 3006`), for when 3001 is taken by the Docker stack.
const baseURL = process.env.GENYXO_BASE_URL ?? "http://127.0.0.1:3006";
export default defineConfig({
  testDir: "./tests",
  fullyParallel: true,
  workers: 3,
  use: { baseURL, ...devices["Desktop Chrome"], launchOptions: { args: ["--autoplay-policy=no-user-gesture-required"] }, trace: "retain-on-failure" },
});
