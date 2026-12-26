// node --test apps/web/src/fsd/widgets/chat/lib/chat-model-picker.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (file) => readFileSync(new URL(file, import.meta.url), "utf8");
const component = read("../ui/ChatApp.tsx");
const pricing = read("../../../../../../backend/src/chat/pricing.service.ts");
const pickerSource = read("../../../entities/chat-model/index.ts").match(
  /const CHAT_MODELS:[^=]+?=\s*\[([\s\S]*?)\r?\n\];/u,
)?.[1];
assert.ok(pickerSource, "Find the entries that ChatApp renders and submits");
const entries = [...pickerSource.matchAll(/\{([^{}]+)\}/gu)].map(([, row]) => {
  const id = row.match(/\bid:\s*"([^"]+)"/u)?.[1];
  const kind = row.match(/\bmode:\s*"(chat|image|video)"/u)?.[1];
  assert.ok(id && kind, "Every model entry declares its ID and picker mode");
  return { id, kind };
});
const registered = new Map(
  [
    ...pricing.matchAll(
      /^[ \t]*"([^"]+)":\s*\{\s*cost:\s*\d+,\s*type:\s*ModelType\.(TEXT|IMAGE|VIDEO)\b/gmu,
    ),
  ].map(([, id, type]) => [id, type]),
);

test("each selectable non-Auto picker ID is registered for the exact Account model type", () => {
  assert.ok(entries.some(({ kind }) => kind === "chat"));
  assert.ok(entries.some(({ kind }) => kind === "image"));
  assert.equal(new Set(entries.map(({ id }) => id)).size, entries.length);
  assert.ok(registered.size, "Find the Account model catalog");
  for (const { id, kind } of entries) {
    if (id === "auto") continue; // Account's intentional route-selection operation.
    const expected = { chat: "TEXT", image: "IMAGE", video: "VIDEO" }[kind];
    assert.equal(registered.get(id), expected, id);
  }
});

test("Video communicates unavailability without offering an asynchronous or paid fallback", () => {
  assert.deepEqual(
    entries.filter(({ kind }) => kind === "video"),
    [],
  );
  assert.match(component, /models=\{CHAT_MODELS\} videoUnavailable=\{copy\.videoUnavailable\}/u);
  assert.match(read("../../../shared/ui/ModelMenu.tsx"), /mode === "video" && videoUnavailable/u);
  assert.equal(
    [...component.matchAll(/videoUnavailable:\s*"[^"]+"/gu)].length,
    5,
    "Unavailable state is localized in all five supported languages",
  );
});
