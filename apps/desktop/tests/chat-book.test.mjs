import { strict as assert } from "node:assert";
import test from "node:test";
import {
  adjacentChat,
  appendChat,
  CHAT_BOOK_LIMIT,
  dirtyScene,
  emptyChatBook,
} from "../src/native-workspace/chat-book.ts";

const held = { draft: "private draft", turns: [{ state: "streaming" }] };
const complete = {
  draft: "retained draft",
  turns: [{ state: "done", answer: "actual reply" }],
};
const fresh = { draft: "", turns: [] };
test("in-memory navigation preserves a real finished transcript and the current draft", () => {
  const newer = appendChat(emptyChatBook(), complete);
  assert.deepEqual(newer.scene, fresh);
  const working = { draft: "other unsent draft", turns: [] };
  const older = adjacentChat(newer.book, working, -1);
  assert.equal(older.scene, complete);
  assert.equal(adjacentChat(older.book, older.scene, 1).scene, working);
  assert.equal(adjacentChat(older.book, older.scene, -1), null);
  assert.deepEqual(emptyChatBook().slots, [fresh]);
  assert.equal(dirtyScene(emptyChatBook().slots[0]), false);
});
test("active or stopping requests cannot be moved into a different local scene", () => {
  const newer = appendChat(emptyChatBook(), complete);
  for (const state of ["streaming", "sending", "stopping"]) {
    const active = { ...held, turns: [{ state }] };
    assert.equal(appendChat(newer.book, active, true), null);
    assert.equal(adjacentChat(newer.book, active, -1), null);
  }
  assert.equal(
    adjacentChat(newer.book, { draft: "", turns: [{ state: "unknown" }] }, -1)
      .scene,
    complete,
  );
});
test("a full book requires explicit consent before evicting the oldest local slot", () => {
  let book = emptyChatBook();
  for (let i = 0; i < CHAT_BOOK_LIMIT - 1; i++)
    book = appendChat(book, { draft: "local " + i, turns: [] }).book;
  assert.equal(book.slots.length, CHAT_BOOK_LIMIT);
  assert.equal(appendChat(book, complete), null);
  assert.equal(book.slots[0].draft, "local 0");
  const newer = appendChat(book, complete, true);
  assert.equal(newer.book.slots.length, CHAT_BOOK_LIMIT);
  assert.equal(newer.book.slots[0].draft, "local 1");
  assert.equal(newer.book.slots.at(-2), complete);
  assert.deepEqual(newer.scene, fresh);
});

test("starting from the oldest slot preserves the current draft instead of evicting it", () => {
  let book = emptyChatBook();
  for (let i = 0; i < CHAT_BOOK_LIMIT - 1; i++) {
    book = appendChat(book, { draft: "local " + i, turns: [] }).book;
  }
  const changed = { ...complete, draft: "keep this oldest draft" };
  const newer = appendChat({ ...book, index: 0 }, changed, true);
  assert.equal(newer.book.slots.length, CHAT_BOOK_LIMIT);
  assert.equal(newer.book.slots[0], changed);
  assert.equal(newer.book.slots[1].draft, "local 2");
});
