import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("desktop orb keeps the Web shader without importing Web application code", () => {
  const desktop = readFileSync(new URL("../src/parity/orb-renderer.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const upstream = readFileSync(new URL("../../web/src/fsd/shared/ui/orb-renderer.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const [provenance, boundary, ...shader] = desktop.split("\n");
  assert.match(provenance, /Desktop-local copy of apps\/web\/src\/fsd\/shared\/ui\/orb-renderer\.ts/);
  assert.match(boundary, /Desktop must not import Web internals/);
  assert.equal(shader.join("\n"), upstream, "Update the local shader after reviewing a Web renderer change.");
});

