import test from "node:test";
import assert from "node:assert/strict";
import { checkLinks, coverage } from "../docs.mjs";

test("checks exact paths, nested links, anchors and images while ignoring example code", () => {
  const pages = {
    "README.md":
      "[ok](docs/Guide.md#пример) [dir](docs/) [wrong](docs/guide.md) [missing](docs/Guide.md#empty) ![icon](lost.png)\n\n`[sample](none)`\n\n[remote](https://example.org)",
    "docs/Guide.md": "# Пример\n\n[home](../README.md)",
  };
  const result = checkLinks(Object.keys(pages), (f) => pages[f]);
  assert.equal(result.count, 6);
  assert.equal(result.errors.length, 3);
  assert.match(result.errors.join(" "), /guide.md.*empty.*lost.png/);
});
test("new processes and domains require local rules and index entries", () => {
  const files = [
    "apps/backend/src/new-domain/service.ts",
    "docs/architecture/services.md",
    "docs/domains/README.md",
    "CLAUDE.md",
  ];
  const problems = coverage(files, () => "manual copy");
  for (const key of [
    "apps/backend/AGENTS.md",
    "missing apps/backend",
    "new-domain",
    "must import",
  ])
    assert.ok(problems.some((e) => e.includes(key)));
});
