import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { watchInstallers } from "./retain-installers.mjs";

const require = createRequire(import.meta.url);
const cli = require.resolve("@tauri-apps/cli/tauri.js");
let cleanup;
if (process.platform === "win32" && !process.env.CI) {
  try {
    cleanup = watchInstallers(
      import.meta.dirname,
      require("./src-tauri/tauri.conf.json").version,
    );
  } catch (error) {
    console.warn("Skipping installer cleanup:", error.message);
  }
}
const result = spawnSync(
  process.execPath,
  [cli, "build", ...process.argv.slice(2)],
  { stdio: "inherit" },
);
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
if (result.status === 0) {
  try {
    cleanup?.();
  } catch (error) {
    console.warn("Installer cleanup incomplete:", error.message);
  }
}
