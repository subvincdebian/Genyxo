import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const folder = new URL("../src/workspace/", import.meta.url);
const sheet = (name) => readFileSync(new URL(name, folder), "utf8");
const alone = (source) =>
  new Set(
    [...source.matchAll(/^\s*(\.gx-[\w-]+)(?=\s*[,{])/gm)].map(
      ([, name]) => name,
    ),
  );

test("settings do not restyle classes that the rest of the app owns", () => {
  const app = new Set(
    readdirSync(folder)
      .filter((name) => name.endsWith(".css"))
      .flatMap((name) => [...alone(sheet(name))]),
  );
  for (const name of ["settings/records.css", "settings/settings.css"])
    assert.deepEqual(
      [...alone(sheet(name))].filter((item) => app.has(item)),
      [],
      name,
    );
});
