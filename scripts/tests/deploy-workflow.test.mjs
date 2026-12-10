import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { parse } from "yaml";

const workflow = parse(
  readFileSync(
    new URL("../../.github/workflows/deploy-production.yml", import.meta.url),
    "utf8",
  ),
);
const headCheck = workflow.jobs.deploy.steps.find(
  ({ id }) => id === "release",
).run;
const bash =
  process.env.BASH_PATH ||
  (process.platform === "win32" ? "C:/Program Files/Git/bin/bash.exe" : "bash");

test("only the current scanned commit is eligible for deployment", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "genyxo-release-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const output = join(cwd, "output");
  const scannedSha = "a".repeat(40);
  const newerSha = "b".repeat(40);
  for (const [remoteStatus, releaseSha, remoteSha, expectedStatus, shouldDeploy] of [
    ["0", scannedSha, scannedSha, 0, true],
    ["0", scannedSha, newerSha, 0, false],
    ["2", scannedSha, "", 2, false],
    ["0", "not-a-valid-sha", scannedSha, 1, false],
  ]) {
    writeFileSync(output, "");
    const result = spawnSync(
      bash,
      [
        "--noprofile",
        "--norc",
        "-eo",
        "pipefail",
        "-c",
        [
          'gh() { [[ "$1" == "api" && "$2" == "repos/subvincdebian/Genyxo/git/ref/heads/master" ]] || return 3; printf "%s\\n" "$REMOTE_SHA"; return "$REMOTE_STATUS"; }',
          headCheck,
        ].join("\n"),
      ],
      {
        cwd,
        encoding: "utf8",
        env: {
          ...process.env,
          GITHUB_REPOSITORY: "subvincdebian/Genyxo",
          RELEASE_SHA: releaseSha,
          RELEASE_BRANCH: "master",
          REMOTE_SHA: remoteSha,
          REMOTE_STATUS: remoteStatus,
          GITHUB_OUTPUT: "output",
        },
      },
    );
    assert.equal(result.status, expectedStatus, result.stderr);
    assert.equal(
      readFileSync(output, "utf8").includes("current=true"),
      shouldDeploy,
    );
  }
});
