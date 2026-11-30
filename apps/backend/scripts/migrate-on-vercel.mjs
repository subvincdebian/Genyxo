// Runs the database migrations during a Vercel production build, after
// `nest build`. A failed migration fails the build, so the previous
// deployment keeps serving traffic. Preview and development builds skip it:
// they must never change the production schema.
import { spawnSync } from "node:child_process";

if (process.env.VERCEL_ENV !== "production") {
  console.log(`[Migration Runner] Skipped for VERCEL_ENV=${process.env.VERCEL_ENV || "unset"}.`);
  process.exit(0);
}

const result = spawnSync(process.execPath, ["dist/database/runner.js"], { stdio: "inherit" });
process.exit(result.status ?? 1);
