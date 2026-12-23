import { readFilesOptions } from "../src/workspace/files-options.ts";
import { closeTab, newTerminal, showTab } from "../src/workspace/side-tabs.ts";
import { belongsToApp, takeChunk } from "../src/workspace/terminal-input.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { ChatStore } from "../src/workspace/chat-store.ts";
import { CodeStore, stepKey } from "../src/workspace/code-store.ts";
import {
  applyEdit,
  needsApproval,
  parseReply,
} from "../src/workspace/code-agent.ts";
import { parseMarkdown, safeLink } from "../src/workspace/markdown-parser.ts";
import { fits, mimeOf, TOTAL_LIMIT } from "../src/workspace/attachments.ts";
import { allCommands } from "../src/native-workspace/menu-items.ts";
import { commandOf, pressOf } from "../src/workspace/shortcuts.ts";
import { readHandoff } from "../src/workspace/handoff.ts";
import {
  canRetry,
  Failure,
  readAccount,
  readConversation,
} from "../src/workspace/contracts.ts";
import { readUpdate } from "../src/workspace/update-state.ts";

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

function chatStore(overrides = {}) {
  let id = 0;
  const turns = [];
  const store = new ChatStore(
    {
      messages: async () => ({ items: [], hasMore: false }),
      stream: (turn) => {
        turns.push(turn);
        return new Promise(() => {});
      },
      stop: async () => {},
      ...overrides,
    },
    () => `id-${++id}`,
  );
  return { store, turns };
}
const event = (store, turn, value) =>
  store.receive({ clientRequestId: turn.clientRequestId, event: value });

test("a streamed turn collects tokens and settles once", () => {
  const { store, turns } = chatStore();
  const settled = [];
  store.onSettled = (id, isNew) => settled.push([id, isNew]);
  const key = store.create();
  assert.equal(store.send(key, { message: "Hello", model: "auto" }), true);
  assert.equal(store.send(key, { message: "Again", model: "auto" }), false);
  event(store, turns[0], {
    status: "conversation",
    conversationId: 7,
    conversationTitle: "New chat",
  });
  event(store, turns[0], { token: "One " });
  event(store, turns[0], { token: "two" });
  store.flush();
  const chat = store.get(key);
  assert.equal(chat.conversationId, 7);
  assert.equal(chat.title, "Hello");
  assert.equal(chat.messages.at(-1).text, "One two");
  assert.deepEqual([...store.runningConversations()], [7]);
  assert.deepEqual(settled, [[7, false]]);
});

test("renaming an open chat finishes and notifies once", () => {
  const { store } = chatStore();
  const key = store.open({ id: 4, title: "Old", projectId: null });
  let calls = 0;
  store.subscribe(() => {
    calls += 1;
    assert.ok(calls < 10);
  });
  store.rename(4, { title: "New" });
  assert.equal(store.get(key).title, "New");
  assert.equal(calls, 1);
});

test("stopping before the first token is not shown as a failure", async () => {
  const { store, turns } = chatStore();
  const key = store.create();
  store.send(key, { message: "Hello", model: "auto" });
  await store.stop(key);
  event(store, turns[0], { error: "Request aborted" });
  const answer = store.get(key).messages.at(-1);
  assert.equal(answer.status, "stopped");
  assert.equal(answer.error, null);
  assert.equal(store.get(key).active, null);
});

test("a dropped connection is retried with the same request identity", async () => {
  const sent = [];
  const { store } = chatStore({
    stream: async (turn) => {
      sent.push(turn);
      throw { code: "interrupted" };
    },
  });
  const key = store.create();
  store.send(key, { message: "Hello", model: "auto" });
  await tick();
  assert.equal(store.get(key).messages.at(-1).status, "failed");
  store.retry(key);
  await tick();
  assert.equal(sent.length, 2);
  assert.equal(sent[1].clientRequestId, sent[0].clientRequestId);
  assert.equal(
    store.get(key).messages.filter((message) => message.role === "user").length,
    1,
  );
});

test("chat and code drafts never share one empty conversation", () => {
  const { store } = chatStore();
  const chat = store.create();
  const code = store.create(null, "code-");
  assert.notEqual(chat, code);
  assert.equal(store.create(), chat);
  assert.equal(store.create(null, "code-"), code);
});

test("the server placeholder title is treated as no title", () => {
  assert.equal(readConversation({ id: 1, title: "New chat" }).title, "");
  assert.equal(readConversation({ id: 1, title: "Plan" }).title, "Plan");
});

test("markdown keeps markup as text and blocks active links", () => {
  assert.equal(safeLink("javascript:alert(1)"), null);
  assert.equal(safeLink("data:text/html,x"), null);
  assert.equal(safeLink("file:///C:/Windows"), null);
  assert.ok(safeLink("https://example.com/a"));
  const blocks = parseMarkdown("<img src=x onerror=alert(1)>\n\n```ts\nconst a = 1;");
  assert.equal(blocks.length, 2);
  assert.match(JSON.stringify(blocks[0]), /<img src=x/);
  assert.match(JSON.stringify(blocks[1]), /const a = 1;/);
});

test("attachments are checked by content and total size", () => {
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(mimeOf("photo.png", "image/png", png), "image/png");
  assert.equal(
    fits([{ name: "a", mime_type: "text/plain", data: "", size: TOTAL_LIMIT + 1 }]),
    "large",
  );
});

test("edits need one exact match and keep line endings", () => {
  assert.deepEqual(applyEdit("a\r\nb\r\n", "b", "c\nd"), {
    content: "a\r\nc\r\nd\r\n",
  });
  assert.ok("error" in applyEdit("a a", "a", "b"));
  assert.ok("error" in applyEdit("a", "z", "b"));
});

test("writes, edits and commands always wait for the person", () => {
  const { actions, prose } = parseReply(
    [
      "Plan",
      '```genyxo-action\n{"tool":"run","command":"dir"}\n```',
      '```genyxo-action\n{"tool":"read","path":"a.ts"}\n```',
      "```genyxo-action\nnot json\n```",
    ].join("\n\n"),
  );
  assert.equal(prose, "Plan");
  assert.deepEqual(actions.map((action) => action.tool), ["run", "read", "invalid"]);
  assert.deepEqual(actions.map(needsApproval), [true, false, false]);
  assert.equal(needsApproval({ tool: "write", path: "a", content: "" }), true);
  assert.equal(
    needsApproval({ tool: "edit", path: "a", search: "a", replace: "b" }),
    true,
  );
});

test("a proposed command reaches the system only after approval", async () => {
  const { store, turns } = chatStore();
  const ran = [];
  const api = {
    status: async () => ({ git: false, branch: null, changes: [] }),
    list: async () => [],
    run: async (...input) => {
      ran.push(input);
      return { exitCode: 0, output: "ok", truncated: false, timedOut: false };
    },
    cancel: async () => {},
  };
  const code = new CodeStore(store, api, { load: () => null, save: () => {} });
  const key = store.create(null, "code-");
  const project = { id: "p", name: "p", path: "C:/p", trusted: true };
  code.open(key, project);
  await code.send(key, { text: "Run it", files: [], model: "auto" });
  event(store, turns[0], { status: "conversation", conversationId: 9 });
  event(store, turns[0], {
    token: '```genyxo-action\n{"tool":"run","command":"dir"}\n```',
  });
  event(store, turns[0], { status: "done" });
  await tick();
  await tick();
  assert.equal(ran.length, 0);
  const answer = store.get(key).messages.at(-1);
  assert.equal(answer.status, "done");
  code.approve(key, 0);
  await tick();
  assert.equal(ran.length, 1);
  assert.equal(code.get(key).steps[stepKey(answer, 0)].state, "done");
});

test("every menu shortcut reaches its own command; native editing keys stay native", () => {
  const native = ["undo", "redo", "cut", "copy", "paste", "select-all"];
  for (const { id, key } of allCommands())
    if (key)
      assert.equal(
        commandOf(pressOf(key)),
        native.includes(id) ? undefined : id,
        key,
      );
  assert.equal(commandOf(pressOf("Ctrl+R")), "reload");
  assert.equal(commandOf(pressOf("Ctrl+.")), "side-panel");
  assert.equal(commandOf(pressOf("Ctrl+P")), "go-file");
  assert.equal(commandOf(pressOf("Ctrl+Shift+Y")), "file-tree");
  assert.equal(commandOf(pressOf("Shift+Ctrl+N")), undefined);
});

test("a side chat never reuses the empty main chat and unsent text is noticed", () => {
  const { store } = chatStore();
  const main = store.create();
  const side = store.create(null, "side-");
  assert.notEqual(side, main);
  assert.equal(store.create(null, "side-"), side);
  assert.equal(store.create(), main);
  assert.equal(store.unsaved(), false);
  store.saveDraft(side, { text: "draft", files: [], mode: null });
  assert.equal(store.unsaved(), true);
  assert.equal(store.unsaved(side), false);
  assert.equal(store.unsaved(main), true);
  store.saveDraft(side, { text: "draft", files: [{}], mode: null });
  assert.equal(store.unsaved(side), true);
});

test("the sign-in screen learns why an attempt ended and nothing else", () => {
  const read = (notice) =>
    readAccount({ state: "signed-out", canSignIn: true, notice }).notice;
  assert.equal(read("declined"), "declined");
  assert.equal(read("expired"), "expired");
  assert.equal(read("failed"), "failed");
  assert.equal(read("anything else"), null);
  assert.equal(read(undefined), null);
});

test("only a temporary failure offers a retry", () => {
  const codes = ["offline", "busy", "server", "forbidden", "credits", "missing"];
  assert.deepEqual(
    codes.filter((code) => canRetry(new Failure(code))),
    ["offline", "busy", "server"],
  );
});

test("an update report is reduced to a known state, version and progress", () => {
  assert.deepEqual(
    readUpdate({ state: "downloading", version: "1.2.3", percent: 140 }),
    { state: "downloading", version: "1.2.3", percent: 100 },
  );
  assert.deepEqual(readUpdate({ state: "ready", version: "1.2.3" }), {
    state: "ready",
    version: "1.2.3",
    percent: null,
  });
  assert.equal(readUpdate({ state: "install-now" }).state, "disabled");
  assert.equal(readUpdate(null).state, "disabled");
});

test("a handoff is read only by its window and drops unknown views", () => {
  const raw = JSON.stringify({
    to: "code-window",
    code: false,
    conversation: { id: 7, title: "Plan", projectId: null },
    view: { page: "admin" },
    draft: "text",
  });
  assert.equal(readHandoff(raw, "main"), null);
  assert.equal(readHandoff("{", "main"), null);
  assert.deepEqual(readHandoff(raw, "code-window"), {
    to: "code-window",
    code: false,
    conversation: { id: 7, title: "Plan", projectId: null },
    view: null,
    draft: "text",
  });
});

test("a task saved by another window survives a task started here", async () => {
  const { store } = chatStore();
  let saved = JSON.stringify([{ conversationId: 5, projectId: "other" }]);
  const code = new CodeStore(
    store,
    { status: async () => null, list: async () => [] },
    { load: () => saved, save: (raw) => (saved = raw) },
  );
  saved = JSON.stringify([{ conversationId: 6, projectId: "other" }]);
  const key = store.open({ id: 9, title: "", projectId: null });
  code.open(key, { id: "mine", name: "", path: "", trusted: true });
  await tick();
  store.rename(9, { title: "x" });
  assert.deepEqual(
    JSON.parse(saved).map((item) => item.conversationId),
    [9, 6],
  );
});

test("side panel tabs open once, close to a neighbour and number terminals", () => {
  const empty = { open: false, tabs: [], active: null, split: false, wide: false };
  const files = { id: "files", kind: "files" };
  let side = showTab(showTab(empty, files), files);
  assert.equal(side.tabs.length, 1);
  assert.equal(side.open, true);
  side = showTab(side, newTerminal(side));
  side = showTab(side, newTerminal(side));
  assert.deepEqual(side.tabs.map((tab) => tab.id), ["files", "terminal:1", "terminal:2"]);
  side = closeTab(side, "terminal:1");
  assert.equal(side.active, "terminal:2");
  assert.equal(newTerminal(side).id, "terminal:1");
  side = closeTab(side, "terminal:2");
  assert.equal(side.active, "files");
  side = closeTab(side, "files");
  assert.deepEqual([side.active, side.open], [null, true]);
  const chat = { ...showTab(empty, { id: "chat", kind: "chat", chat: "a" }), split: true };
  assert.equal(showTab(chat, files).split, false);
  assert.equal(closeTab(chat, "chat").split, false);
});

test("terminal keeps shell keys, gives panel keys back and never splits a character", () => {
  for (const key of ["Ctrl+R", "Ctrl+W", "Ctrl+K", "Ctrl+P", "Ctrl+B", "F5"])
    assert.equal(belongsToApp(pressOf(key)), false, key);
  for (const key of ["Ctrl+`", "Ctrl+.", "Ctrl+Shift+F", "F11"])
    assert.equal(belongsToApp(pressOf(key)), true, key);
  let rest = "a" + "😀".repeat(40_000);
  const whole = rest;
  let joined = "";
  while (rest) {
    const [part, left] = takeChunk(rest);
    assert.ok(part.isWellFormed());
    joined += part;
    rest = left;
  }
  assert.equal(joined, whole);
});

test("file view options survive damaged storage", () => {
  const usual = { tree: true, place: "auto", wrap: false, tab: 4 };
  for (const broken of [null, "{", "1", '{"place":"left","tab":3}'])
    assert.deepEqual(readFilesOptions(broken), usual);
  assert.deepEqual(readFilesOptions('{"tree":false,"place":"top","wrap":true,"tab":8}'), {
    tree: false, place: "top", wrap: true, tab: 8,
  });
});
