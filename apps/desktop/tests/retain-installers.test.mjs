import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  existsSync,
  realpathSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { watchInstallers } from "../retain-installers.mjs";

test("only replace a previous stable installer after a successful matching build", () => {
  const root = mkdtempSync(
    join(realpathSync.native(tmpdir()), "installer-test-"),
  );
  try {
    const dir = join(root, "src-tauri/target/release/bundle/nsis");
    mkdirSync(dir, { recursive: true });
    const old = join(dir, "Genyxo_1.9.0_x64-setup.exe");
    const newer = join(dir, "Genyxo_1.11.0_x64-setup.exe");
    const other = join(dir, "Genyxo_1.8.0_arm64-setup.exe");
    const signed = join(dir, "Genyxo_1.7.0_x64-setup.exe");
    const next = join(dir, "Genyxo_1.10.0_x64-setup.exe");
    const keep = [
      other,
      newer,
      signed,
      signed + ".sig",
      join(dir, "personal.txt"),
    ];
    for (const file of [old, ...keep]) writeFileSync(file, "fixture");
    const finish = watchInstallers(root, "1.10.0");
    finish();
    assert.ok(existsSync(old));
    writeFileSync(next, "");
    finish();
    assert.ok(existsSync(old));
    writeFileSync(next, "new installer");
    assert.ok(existsSync(old));
    finish();
    assert.ok(!existsSync(old));
    for (const file of [...keep, next]) assert.ok(existsSync(file));
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
