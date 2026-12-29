import { spawnSync } from "node:child_process";
import {
  constants,
  copyFileSync,
  existsSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { fileURLToPath } from "node:url";

// Compose now requires every env_file to exist even with --no-env-resolution.
// A clean checkout (CI) has none, so stand in the public example for the
// duration of the check and remove it afterwards; a real .env is never touched.
const envFile = fileURLToPath(new URL("../apps/backend/.env", import.meta.url));
let standIn = false;
if (!existsSync(envFile)) {
  try {
    copyFileSync(
      new URL("../apps/backend/.env.example", import.meta.url),
      envFile,
      constants.COPYFILE_EXCL,
    );
    standIn = true;
  } catch (err) {
    if (err?.code !== "EEXIST") throw err;
  }
}

const cleanup = () => {
  if (standIn) {
    rmSync(envFile, { force: true });
    standIn = false;
  }
};
process.on("exit", cleanup);
for (const sig of ["SIGINT", "SIGTERM"]) {
  process.on(sig, () => {
    cleanup();
    process.exit(130);
  });
}

const configurations = [
  ["docker-compose.yml"],
  ["docker-compose.dev.yml"],
  ["docker-compose.dev.yml", "docker-compose.local.yml"],
  [
    "docker-compose.dev.yml",
    "docker-compose.local.yml",
    "docker-compose.fast.yml",
  ],
  ["docker-compose.yml", "docker-compose.prod.yml"],
];

const root = new URL("../", import.meta.url);
const required = [...new Set(configurations.flat())].flatMap((file) =>
  [...readFileSync(new URL(file, root), "utf8").matchAll(/\$\{(\w+):\?/g)].map(
    ([, name]) => name,
  ),
);
const env = {
  ...process.env,
  ...Object.fromEntries(required.map((name) => [name, "compose-check"])),
};

try {
  for (const files of configurations) {
    const result = spawnSync(
      "docker",
      [
        "compose",
        "--env-file",
        "apps/backend/.env.example",
        ...files.flatMap((file) => ["-f", file]),
        "config",
        "--no-env-resolution",
        "--quiet",
      ],
      { cwd: fileURLToPath(root), encoding: "utf8", env },
    );
    if (result.error || result.status !== 0) {
      console.error(`Compose validation failed: ${files.join(" + ")}`);
      console.error(result.error?.message ?? result.stderr);
      process.exitCode = 1;
    } else {
      console.log(`Compose configuration valid: ${files.join(" + ")}`);
    }
  }
} finally {
  cleanup();
}
