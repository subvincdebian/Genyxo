import assert from "node:assert/strict";
import test from "node:test";
import {
  LIMIT,
  appendFiles,
  clearProjectSession,
  createProject,
  listenSession,
  makeBundle,
  makeSession,
  openBundle,
  readDirectory,
  readDocument,
  searchFiles,
  session,
  sessionEpoch,
} from "../src/local-projects/store.ts";
const id = "bc3b1df1-ac0e-41be-a842-d74eecfbc058",
  id2 = "3299ba7b-d0bb-474d-a8eb-18c994acfa37";
const project = { id, name: "Планы" };
const second = { id: id2, name: "Archive" };
test("fresh storage is empty; only deliberate project labels survive restart", () => {
  assert.deepEqual(readDirectory(null), []);
  const files = makeSession();
  appendFiles(files, id, [{ name: "work.txt", text: "a private note" }]);
  const saved = JSON.stringify({
    version: 1,
    projects: createProject([], project.name, id),
  });
  assert.equal(saved.includes("private"), false);
  assert.deepEqual(readDirectory(saved), [project]);
  assert.equal(
    searchFiles(readDirectory(saved), makeSession(), "", "private").hits.length,
    0,
  );
  for (const bad of [
    "{",
    JSON.stringify({ version: 2, projects: [] }),
    JSON.stringify({ version: 1, projects: [{ id: "unknown", name: "bad" }] }),
    " ".repeat(12001),
  ])
    assert.throws(() => readDirectory(bad), /directory/);
  assert.throws(() => createProject([project], "  ПЛАНЫ ", id2), /duplicate/);
  for (const bad of [
    "..",
    "\u0001",
    ".\\file",
    "a/b",
    "x".repeat(81),
    "\u202Etxt",
    " ",
  ])
    assert.throws(() => createProject([], bad, id));
});
test("checked user-selected documents only; bytes, size, binary control, misleading name and UTF-8 validation", async () => {
  assert.deepEqual(await readDocument(new File(["<b>plain</b>"], "note.md")), {
    name: "note.md",
    text: "<b>plain</b>",
  });
  for (const file of [
    new File(["a"], ".env.json"),
    new File(["a"], "bad.exe"),
    new File(["a"], "a/b.js"),
    new File(["x".repeat(65537)], "big.txt"),
    new File([Uint8Array.of(0xc3, 0x28)], "f.txt"),
    new File(["bad\x00"], "f.txt"),
    new File(["na\x7f"], "f.txt"),
  ])
    await assert.rejects(readDocument(file));
  let read = false;
  await assert.rejects(
    readDocument({
      size: 65537,
      name: "large.txt",
      arrayBuffer: () => {
        read = true;
      },
    }),
    /limit/,
  );
  assert.equal(read, false);
});
test("literal search reports real CR/LF/CRLF lines, all projects vs one, with bounded visible excerpts and match count", () => {
  const cache = makeSession();
  appendFiles(cache, id, [
    { name: "a.csv", text: "header\r\n1,A.*B\r2,none\n3,a.*b" },
    { name: "many.txt", text: Array(64).fill("match here").join("\n") },
  ]);
  appendFiles(cache, id2, [{ name: "b.md", text: "a.*b" }]);
  const all = searchFiles([project, second], cache, "", ".*");
  assert.deepEqual(
    all.hits.map((h) => [h.project.id, h.line]),
    [
      [id, 2],
      [id, 4],
      [id2, 1],
    ],
  );
  assert.equal(
    searchFiles([project, second], cache, id2, "A.*B").hits.length,
    1,
  );
  assert.equal(searchFiles([project], cache, "", "  ").hits.length, 0);
  const capped = searchFiles([project], cache, id, "match");
  assert.equal(capped.hits.length, LIMIT.hits);
  assert.equal(capped.truncated, true);
});
test("backup validation, round trip and atomic merge; no source path or ID imported", () => {
  const cache = makeSession();
  const docs = [{ name: "order.csv", text: "id,total\n1,23" }];
  appendFiles(cache, id, docs);
  const raw = makeBundle(project, docs);
  assert.deepEqual(openBundle(raw), { name: project.name, files: docs });
  assert.equal(raw.includes(id), false);
  for (const bad of [
    "{}",
    raw.replace('"version":1', '"version":99'),
    raw.replace("order.csv", "../file.txt"),
    raw.replace('"files":[', '"files":null,"unused":['),
  ])
    assert.throws(() => openBundle(bad));
  assert.throws(
    () => appendFiles(cache, id, [{ name: "ORDER.CSV", text: "no overwrite" }]),
    /duplicate/,
  );
  assert.deepEqual(cache.get(id), docs);
  assert.throws(() =>
    appendFiles(cache, id, [
      { name: "fine.md", text: "valid" },
      { name: "bad.bin", text: "x" },
    ]),
  );
  assert.deepEqual(cache.get(id), docs);
});
test("global capacity enforced before any write; reset wipes session on account boundary", () => {
  const cache = makeSession();
  const docs = Array.from({ length: 8 }, (_, i) => ({
    name: i + ".txt",
    text: "x".repeat(LIMIT.bytes),
  }));
  appendFiles(cache, id, docs);
  assert.throws(
    () => appendFiles(cache, id2, [{ name: "one.md", text: "x" }]),
    /limit/,
  );
  assert.equal(cache.has(id2), false);
  session.set(id, [{ name: "f.md", text: "volatile" }]);
  let resets = 0;
  const off = listenSession(() => resets++),
    epoch = sessionEpoch();
  clearProjectSession();
  assert.equal(session.size, 0);
  assert.equal(sessionEpoch(), epoch + 1);
  assert.equal(resets, 1);
  off();
  clearProjectSession();
  assert.equal(resets, 1);
});
