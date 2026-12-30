import { lstatSync, readdirSync, realpathSync, unlinkSync } from "node:fs";
import { join, resolve } from "node:path";

// Only stable, locally built installers in this project's ignored output directory.
export function watchInstallers(root, version) {
  const dir = resolve(root, "src-tauri/target/release/bundle/nsis");
  const pattern = /^Genyxo_(\d+\.\d+\.\d+)_(x64|arm64|x86)-setup\.exe$/;
  function snapshot() {
    const folder = lstatSync(dir, { throwIfNoEntry: false });
    if (!folder) return [];
    if (!folder.isDirectory() || realpathSync.native(dir) !== dir) {
      throw new Error("Refusing redirected installer directory");
    }
    return readdirSync(dir).flatMap((name) => {
      const match = pattern.exec(name);
      if (!match) return [];
      const path = join(dir, name);
      const info = lstatSync(path, { bigint: true });
      if (!info.isFile() || !info.size || info.nlink !== 1n) return [];
      return [
        {
          name,
          path,
          version: match[1],
          kind: match[2],
          stamp: [info.ino, info.mtimeNs, info.ctimeNs, info.size].join(":"),
        },
      ];
    });
  }
  const before = snapshot();
  return () => {
    const after = snapshot();
    const changed = after.filter(
      (f) =>
        !before.some((old) => old.name === f.name && old.stamp === f.stamp),
    );
    if (changed.length !== 1) return;
    const current = changed[0];
    if (current.version !== version) return;
    for (const old of before) {
      if (
        old.kind !== current.kind ||
        old.version.localeCompare(current.version, "en", { numeric: true }) >= 0
      )
        continue;
      if (!after.some((f) => f.name === old.name && f.stamp === old.stamp))
        continue;
      if (
        lstatSync(old.path + ".sig", { throwIfNoEntry: false }) ||
        lstatSync(old.path + ".blockmap", { throwIfNoEntry: false })
      )
        continue;
      unlinkSync(old.path);
      console.log("Removed previous local installer:", old.name);
    }
  };
}
