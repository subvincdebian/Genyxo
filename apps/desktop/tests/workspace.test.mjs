import { readFilesOptions } from "../src/workspace/files-options.ts";
import { closeTab, newTerminal, showTab } from "../src/workspace/side-tabs.ts";
import { belongsToApp, takeChunk } from "../src/workspace/terminal-input.ts";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  belongsToProject,
  chooseDocuments,
  inBatches,
  repositoryName,
  uniqueName,
} from "../src/workspace/project-documents.ts";
import { projectColors, projectIcons } from "../src/workspace/project-icons.ts";
import {
  byName,
  byNextRun,
  filterGroup,
  includesText,
} from "../src/workspace/catalog-filters.ts";
import assert from "node:assert/strict";
import {
  arrangeSidebar,
  mergeSidebar,
} from "../src/workspace/sidebar-layout.ts";
import {
  readMarks,
  readServerPreferences,
  readShare,
  readTask,
} from "../src/workspace/contracts.ts";
import {
  dateGroup,
  groupChats,
  nestForks,
  plainView,
  readListView,
  viewChats,
} from "../src/workspace/chat-list.ts";
import { chatSources, workSteps } from "../src/workspace/chat-summary.ts";
import {
  creditWord,
  countSteps,
  groupTurns,
  spentTime,
  stepCount,
} from "../src/workspace/chat-work.ts";
import {
  freshDocuments,
  isDocument,
  nameFor,
} from "../src/workspace/document-rules.ts";
import { helpersOf } from "../src/workspace/helper-chats.ts";
import { CodeFailure } from "../src/workspace/code-api.ts";
import { RESULTS_FILE } from "../src/workspace/code-agent.ts";
import {
  parseReply as readReply,
  visibleProse as shownText,
} from "../src/workspace/code-agent.ts";
import { ChatStore } from "../src/workspace/chat-store.ts";
import { distance, landing, settle, wrap } from "../src/workspace/carousel.ts";
import { locate, named, targetOf } from "../src/workspace/code-folders.ts";
import { contextOf, readContext } from "../src/workspace/context-usage.ts";
import { readParts } from "../src/workspace/local-marks.ts";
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
  readPlugins,
  readSkill,
  readSkillLookup,
  skillBody,
  skillQuery,
} from "../src/workspace/contracts.ts";
import {
  decodeSpeech,
  hear,
  quiet,
  takeSpeech,
} from "../src/workspace/speech.ts";
import { readTrigger } from "../src/workspace/trigger.ts";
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

test("a ready reply is announced once, a failed one is not", () => {
  const { store, turns } = chatStore();
  const ready = [];
  store.onReply = (chat) => ready.push(chat.projectId);
  const key = store.create(5);
  store.send(key, { message: "Hello", model: "auto" });
  event(store, turns[0], { status: "conversation", conversationId: 7 });
  event(store, turns[0], { token: "Done" });
  assert.deepEqual(ready, []);
  event(store, turns[0], { status: "done", messageId: 8 });
  assert.deepEqual(ready, [5]);
  store.send(key, { message: "Again", model: "auto" });
  event(store, turns[1], { status: "failed", code: "server" });
  assert.deepEqual(ready, [5]);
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

test("each permission mode asks for exactly what it promises", () => {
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
  const changing = [
    { tool: "run", command: "dir" },
    { tool: "write", path: "a", content: "" },
    { tool: "edit", path: "a", search: "a", replace: "b" },
    { tool: "read", path: "a", from: 1 },
    { tool: "remember", note: "a" },
  ];
  const asks = (mode) => changing.map((action) => needsApproval(action, mode));
  assert.deepEqual(asks("ask"), [true, true, true, false, true]);
  assert.deepEqual(asks("edits"), [true, false, false, false, true]);
  assert.deepEqual(asks("full"), [false, false, false, false, false]);
  assert.deepEqual(asks(undefined), [true, true, true, false, true]);
});

test("a proposed command reaches the system only after approval", async () => {
  const { store, turns } = chatStore();
  const ran = [];
  const api = {
    status: async () => ({ git: false, branch: null, changes: [] }),
    tasks: async () => [],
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

const agent = async (options = {}) => {
  const { store, turns } = chatStore();
  const ran = [];
  const api = {
    status: async () => ({ git: false, branch: null, changes: [] }),
    tasks: async () => [],
    list: async () => [],
    run: async (...input) => {
      ran.push(input);
      return { exitCode: 0, output: "ok", truncated: false, timedOut: false };
    },
    cancel: async () => {},
  };
  const code = new CodeStore(store, api, { load: () => null, save: () => {} });
  const key = store.create(null, "code-");
  const project = {
    id: "p",
    name: "p",
    path: "C:/p",
    trusted: true,
    mode: "ask",
    host: null,
    ...options.project,
  };
  code.open(key, project, options.extra);
  if (options.direction) code.direct(key, options.direction);
  await code.send(key, { text: "Run it", files: [], model: "auto" });
  let number = 0;
  const reply = async (text) => {
    const turn = turns[number++];
    if (number === 1)
      event(store, turn, { status: "conversation", conversationId: 9 });
    event(store, turn, { token: text });
    event(store, turn, { status: "done" });
    for (let index = 0; index < 6; index += 1) await tick();
  };
  return { store, turns, code, key, ran, reply };
};
const block = (value) => `\`\`\`genyxo-action\n${JSON.stringify(value)}\n\`\`\``;
const read = (file) => Buffer.from(file.data, "base64").toString("utf8");

test("full access runs a command at once; edits mode still waits", async () => {
  const run = block({ tool: "run", command: "dir" });
  const full = await agent({ project: { mode: "full" } });
  await full.reply(run);
  assert.equal(full.ran.length, 1);
  assert.equal(full.turns.length, 2);
  const edits = await agent({ project: { mode: "edits" } });
  await edits.reply(run);
  assert.equal(edits.ran.length, 0);
  assert.equal(edits.turns.length, 1);
});

test("each folder of a project keeps its own rights", async () => {
  const extra = [
    {
      id: "q",
      name: "p",
      path: "D:/p",
      trusted: true,
      mode: "ask",
      host: null,
    },
  ];
  const { ran, turns, reply } = await agent({
    project: { mode: "full" },
    extra,
  });
  assert.match(read(turns[0].files[0]), /Other folders of the project: p-2/);
  await reply(block({ tool: "run", command: "dir", folder: "p-2" }));
  assert.equal(ran.length, 0);
  await agent({ project: { mode: "full" }, extra });
  const main = { id: "p", name: "p", mode: "full" };
  assert.deepEqual(
    named(main, extra).map(({ name }) => name),
    ["p-2"],
  );
  assert.deepEqual(locate(main, extra, "p-2:/src/a.ts"), {
    project: extra[0],
    path: "src/a.ts",
  });
  assert.equal(locate(main, extra, "C:/other").path, "C:/other");
  assert.equal(targetOf(main, extra, { tool: "goal" }), main);
  assert.deepEqual(readParts('{"p":["p","q",5]}', "p"), ["q"]);
});

test("context survives reopening and brings the agent rules back after compaction", async () => {
  const usage = {
    used: 90_000,
    limit: 100_000,
    parts: { messages: 80_000, summary: 10_000 },
    compacted: true,
  };
  const { store, turns, key, reply } = await agent({
    project: { mode: "full" },
  });
  event(store, turns[0], { status: "context", context: usage });
  await reply(block({ tool: "run", command: "dir" }));
  assert.deepEqual(
    turns[1].files.map((file) => file.name),
    ["genyxo-code.txt", "genyxo-code-results.txt"],
  );
  event(store, turns[1], {
    status: "context",
    context: { ...usage, compacted: false },
  });
  await reply(block({ tool: "run", command: "dir" }));
  assert.equal(turns[2].files.length, 1);
  assert.equal(contextOf(store.get(key), 20_000).usage.limit, 20_000);
  assert.equal(readContext({ used: 5 }), null);
});

test("the voice carousel is endless and always lands on a voice", () => {
  assert.equal(wrap(-1, 8), 7);
  assert.equal(distance(7, 0, 8), -1);
  assert.equal(distance(0, 7, 8), 1);
  assert.equal(landing(1.2, 0), 1);
  assert.equal(landing(1.2, 4), 2);
  assert.equal(landing(1, 500), 3);
  let motion = { position: 0, velocity: 9 };
  for (let index = 0; index < 120; index += 1)
    motion = settle(motion, 2, 1 / 60, 0.82);
  assert.deepEqual(motion, { position: 2, velocity: 0 });
});

test("plan mode blocks changes even with full access", async () => {
  const { ran, turns, reply } = await agent({
    project: { mode: "full" },
    direction: { plan: true },
  });
  assert.match(read(turns[0].files[0]), /Plan mode is on/);
  await reply(block({ tool: "run", command: "dir" }));
  assert.equal(ran.length, 0);
  assert.match(read(turns[1].files[0]), /nothing was changed/);
});

test("a goal keeps going by itself, stops when reached and gives up when idle", async () => {
  const direction = { goal: "Tests pass" };
  const reached = await agent({ direction });
  await reached.reply("Looking around");
  assert.equal(reached.turns.length, 2);
  await reached.reply(block({ tool: "goal", state: "done", note: "all green" }));
  assert.equal(reached.turns.length, 2);
  assert.equal(reached.code.direction(reached.key).reached, "done");
  const idle = await agent({ direction });
  for (let index = 0; index < 3; index += 1) await idle.reply("Hm");
  assert.equal(idle.turns.length, 3);
  assert.equal(idle.code.get(idle.key).paused, "limit");
});

test("a task without a folder is a plain chat", async () => {
  const { store, turns } = chatStore();
  let saved = null;
  const code = new CodeStore(store, {}, { load: () => null, save: (raw) => (saved = raw) });
  const key = store.create(null, "code-");
  code.open(key, null);
  await code.send(key, { text: "Hi", files: [], model: "auto" });
  assert.equal(turns[0].files, undefined);
  event(store, turns[0], { status: "conversation", conversationId: 4 });
  event(store, turns[0], { token: block({ tool: "run", command: "dir" }) });
  event(store, turns[0], { status: "done" });
  await tick();
  assert.equal(code.get(key).steps[`${store.get(key).messages.at(-1).key}:0`], undefined);
  assert.deepEqual(JSON.parse(saved), [{ conversationId: 4, projectId: "none" }]);
});

test("speech skips code and markup and never cuts an unfinished sentence", () => {
  const text = "# Done\n\nI fixed **the bug**. Now\n\n```ts\nconst a = 1.5;\n```\n\nSee [docs](https://a.b/c).";
  const early = takeSpeech(text.slice(0, 32), 0, false);
  assert.ok(!early.parts.join(" ").includes("Now"));
  const all = takeSpeech(text, 0, true).parts.join(" ");
  assert.equal(all, "Done I fixed the bug. Now See docs.");
  assert.equal(takeSpeech(text, text.length, true).parts.length, 0);
});

test("raw speech becomes a playable file and voice ends after silence", () => {
  const { bytes, type } = decodeSpeech(
    Buffer.from([1, 0, 2, 0]).toString("base64"),
    "audio/L16;codec=pcm;rate=24000",
  );
  assert.equal(type, "audio/wav");
  assert.equal(new DataView(bytes.buffer).getUint32(24, true), 24_000);
  assert.equal(bytes.length, 48);
  const unknown = decodeSpeech(
    Buffer.from([1, 0, 2, 0]).toString("base64"),
    "audio/x-raw; rate=16000",
  );
  assert.equal(unknown.type, "audio/wav");
  assert.equal(new DataView(unknown.bytes.buffer).getUint32(24, true), 16_000);
  const ready = decodeSpeech(
    Buffer.from(bytes).toString("base64"),
    "audio/L16",
  );
  assert.equal(ready.type, "audio/wav");
  assert.equal(ready.bytes.length, 48);
  let now = quiet;
  const feed = (level, count, playing = false) => {
    for (let index = 0; index < count; index += 1)
      now = hear(now, level, 50, playing);
    return now.speaking;
  };
  assert.equal(feed(0.003, 20), false);
  assert.equal(feed(0.1, 1), false);
  assert.equal(feed(0.1, 3), true);
  assert.equal(feed(0.003, 10), true);
  assert.equal(feed(0.003, 10), false);
  assert.equal(feed(0.02, 10, true), false);
});

test("@ and / open the menu only at the start of a word", () => {
  assert.deepEqual(readTrigger("see @src", 8), { kind: "@", at: 4, query: "src" });
  assert.deepEqual(readTrigger("/", 1), { kind: "/", at: 0, query: "" });
  for (const text of ["a@b.c", "src/app", "@src done", "https://a"])
    assert.equal(readTrigger(text, text.length), null, text);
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
  assert.equal(commandOf(pressOf("Ctrl+Shift+D")), "dictate");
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
    {
      status: async () => null,
      tasks: async () => [],
      list: async () => [],
    },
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

test("a skill starts a new chat once and never follows into an existing one", () => {
  const { store, turns } = chatStore();
  const key = store.create();
  store.saveDraft(key, {
    text: "",
    files: [],
    mode: null,
    skill: { id: -1, name: "Clear writing" },
  });
  assert.equal(store.draft(key).skill.id, -1);
  store.send(key, { message: "hi", model: "auto", skillId: -1 });
  assert.equal(turns[0].presetId, -1);
  event(store, turns[0], { status: "conversation", conversationId: 9 });
  event(store, turns[0], { status: "failed", code: "server" });
  store.retry(key);
  assert.equal(turns[1].conversationId, 9);
  assert.equal(turns[1].presetId, undefined);
});

test("plugins and skills keep only known fields", () => {
  const { items, available } = readPlugins({
    encryptionAvailable: false,
    plugins: [
      {
        id: "stripe",
        status: "surprise",
        configured: true,
        policy: "anything",
        auth: {
          type: "token",
          fields: [{ key: "token", label: "Key", secret: true }, {}],
        },
      },
      { name: "no id" },
    ],
  });
  assert.equal(available, false);
  assert.equal(items.length, 1);
  assert.equal(items[0].status, "available");
  assert.equal(items[0].policy, "ask");
  assert.deepEqual(
    items[0].token.fields.map((field) => field.key),
    ["token"],
  );
  assert.equal(readSkill({ id: -2, isPublic: true }).shared, true);
  assert.equal(readSkill({ id: 0 }), null);
});

test("catalogue skills never read as checked without a known verdict", () => {
  const row = { id: "a/b/c", hash: "f", files: [{ path: "SKILL.md" }, {}] };
  const skill = readSkillLookup({ ...row, safety: "trusted", secret: "x" });
  assert.equal(skill.safety, "unchecked");
  assert.deepEqual(skill.files, ["SKILL.md"]);
  assert.equal("secret" in skill, false);
  assert.equal(readSkillLookup({ id: "a/b/c" }), null);
  assert.deepEqual(readSkillLookup({ choices: [{ id: "x" }, {}] }), {
    choices: [{ id: "x", name: "x" }],
  });
  assert.equal(skillBody("---\nname: a\n---\n\nText\n"), "Text");
  assert.equal(skillQuery("  design "), "design");
  assert.equal(skillQuery("ж".repeat(400)), "ж".repeat(100));
  assert.equal(skillQuery("a".repeat(99) + "🔥"), "a".repeat(99));
});

test("filters mark the choice, search any field and keep undated tasks last", () => {
  const picked = [];
  const group = filterGroup(
    "Status",
    "on",
    [
      ["all", "All"],
      ["on", "On"],
    ],
    (value) => picked.push(value),
  );
  assert.equal(group.changed, true);
  assert.deepEqual(
    group.options.map((option) => option.checked),
    [false, true],
  );
  group.options[0].onSelect();
  assert.deepEqual(picked, ["all"]);
  assert.ok(includesText("  ОТЧЁТ ", "Название", "сделай отчёт"));
  assert.ok(!includesText("zzz", "Название"));
  assert.deepEqual(
    [{ n: "b10" }, { n: "B2" }, { n: "a" }].sort(byName((item) => item.n)),
    [{ n: "a" }, { n: "B2" }, { n: "b10" }],
  );
  const at = (nextRunAt) => ({ nextRunAt });
  assert.deepEqual(
    [at(null), at("2027-02-01T00:00:00Z"), at("2027-01-01T00:00:00Z")]
      .sort(byNextRun)
      .map((item) => item.nextRunAt),
    ["2027-01-01T00:00:00Z", "2027-02-01T00:00:00Z", null],
  );
});

test("a dropped folder keeps documents and leaves out secrets and noise", () => {
  for (const path of [
    "site/.env",
    "site/.env.local",
    "site/keys/server.pem",
    "site/id_rsa",
    "site/credentials.json",
    "site/node_modules/a/index.js",
    "site/.git/config",
    "site/logo.png",
  ])
    assert.equal(belongsToProject(path), false, path);
  const found = ["site/src/deep/a.ts", "site/readme.md", "site/.env"].map(
    (path) => ({ path, file: { size: 10 } }),
  );
  assert.deepEqual(
    chooseDocuments(found, 20).map((item) => item.path),
    ["site/readme.md", "site/src/deep/a.ts"],
  );
  assert.equal(chooseDocuments(found, 1).length, 1);
  assert.equal(chooseDocuments(found, 0).length, 0);
});

test("project files get unique names and fit one request", () => {
  assert.equal(uniqueName("a.md", new Set(["a.md", "a (2).md"])), "a (3).md");
  const files = [900_000, 600_000, 100_000].map((size) => ({ size }));
  assert.deepEqual(
    inBatches(files).map((batch) => batch.length),
    [1, 2],
  );
  assert.equal(
    repositoryName("https://github.com/acme/site.git"),
    "acme/site",
  );
  assert.equal(repositoryName("https://evil.test/acme/site"), null);
});

test("project icons and colours match the server list", async () => {
  const source = await readFile(
    new URL("../../backend/src/chat/project-appearance.ts", import.meta.url),
    "utf8",
  );
  const list = (name) =>
    [...source.split(`${name} = [`)[1].split("]")[0].matchAll(/"(\w+)"/g)].map(
      (item) => item[1],
    );
  assert.deepEqual(Object.keys(projectIcons).sort(), list("PROJECT_ICONS").sort());
  assert.deepEqual(
    projectColors.flatMap((item) => item.id ?? []),
    list("PROJECT_COLORS"),
  );
});

test("the sidebar keeps the saved order and never loses a section", () => {
  assert.deepEqual(arrangeSidebar(null).shown, [
    "scheduled",
    "projects",
    "library",
    "plugins",
  ]);
  const saved = {
    order: ["plugins", "agents", "library"],
    hidden: ["library", "agents"],
  };
  assert.deepEqual(arrangeSidebar(saved), {
    order: ["plugins", "library", "scheduled", "projects"],
    shown: ["plugins", "scheduled", "projects"],
    hidden: ["library"],
  });
  assert.deepEqual(
    mergeSidebar(
      saved,
      ["library", "plugins", "scheduled", "projects"],
      new Set(["projects"]),
    ),
    {
      order: ["library", "agents", "plugins", "scheduled", "projects"],
      hidden: ["agents", "projects"],
    },
  );
});

test("task options and the sidebar survive an older server", () => {
  const task = readTask({ id: 1, title: "A", status: "active" });
  assert.deepEqual(
    [task?.model, task?.projectId, task?.newChat, task?.notify],
    ["", null, false, "all"],
  );
  assert.equal(readTask({ id: 1, notify: "errors" })?.notify, "errors");
  assert.deepEqual(readServerPreferences({}).sidebar, {
    order: [],
    hidden: [],
  });
});

const row = (id, days, extra = {}) => ({
  id,
  title: `Chat ${id}`,
  projectId: null,
  forkedFrom: null,
  lastActivityAt: new Date(1_700_000_000_000 - days * 86_400_000).toISOString(),
  ...extra,
});

test("the chat list filters, sorts and groups without losing chats", () => {
  const now = 1_700_000_000_000;
  const items = [
    row(1, 40),
    row(2, 0, { title: "Zoo" }),
    row(3, 3, { title: "Ant" }),
  ];
  const ids = (view) =>
    viewChats(items, { ...plainView, ...view }, new Set([3]), now).map(
      ({ id }) => id,
    );
  assert.deepEqual(ids({}), [2, 3, 1]);
  assert.deepEqual(ids({ period: "week" }), [2, 3]);
  assert.deepEqual(ids({ scheduled: "hidden" }), [2, 1]);
  assert.deepEqual(ids({ order: "created" }), [3, 2, 1]);
  assert.deepEqual(ids({ order: "name" }), [3, 1, 2]);
  assert.deepEqual(
    groupChats(items, (item) => dateGroup(item, now)).map(({ key }) => key),
    ["older", "today", "week"],
  );
  assert.deepEqual(readListView({ status: "gone", order: "name" }), {
    ...plainView,
    order: "name",
  });
  assert.deepEqual(readListView(null), plainView);
});

test("forks sit under their chat, even when links form a circle", () => {
  const list = (items) =>
    nestForks(items).map(({ item, fork }) => [item.id, fork]);
  assert.deepEqual(
    list([
      row(5, 0, { forkedFrom: 4 }),
      row(9, 0),
      row(4, 0, { forkedFrom: 2 }),
      row(2, 0),
    ]),
    [
      [2, false],
      [5, true],
      [4, true],
      [9, false],
    ],
  );
  assert.deepEqual(list([row(5, 0, { forkedFrom: 77 })]), [[5, false]]);
  assert.deepEqual(
    list([row(1, 0, { forkedFrom: 2 }), row(2, 0, { forkedFrom: 1 })])
      .map(([id]) => id)
      .sort(),
    [1, 2],
  );
});

test("chat marks and share links accept only known values", () => {
  assert.deepEqual(
    readMarks({
      chapters: [
        { messageId: 2, title: "Start" },
        { messageId: "x", title: "No" },
      ],
      ratings: { 2: "up", 3: "maybe" },
      forkedFrom: { id: 7, title: "Old" },
      plugins: ["notion", 5],
    }),
    {
      chapters: [{ messageId: 2, title: "Start" }],
      ratings: { 2: "up" },
      forkedFrom: { id: 7, title: "Old" },
      plugins: ["notion"],
    },
  );
  assert.deepEqual(readMarks(undefined), {
    chapters: [],
    ratings: {},
    forkedFrom: null,
    plugins: [],
  });
  assert.equal(readShare({ url: "https://evil.test/share/a" }).url, null);
  assert.equal(
    readShare({ url: "https://genyxo.com/share/a" }).url,
    "https://genyxo.com/share/a",
  );
});

const said = (key, text, extra = {}) => ({
  key,
  role: "assistant",
  status: "done",
  text,
  files: [],
  sources: [],
  activity: [],
  ...extra,
});

test("sources keep attachments and sites, routine steps stay out", () => {
  const message = said("a", "Hi", {
    activity: ["Generating response", "GitHub · Reading file", "Response saved"],
    sources: ["https://www.site.test/x", "javascript:alert(1)"],
  });
  assert.deepEqual(workSteps(message), ["GitHub · Reading file"]);
  const sent = {
    ...said("u", "Look"),
    role: "user",
    files: [
      { name: "brief.pdf", mimeType: "application/pdf" },
      { name: RESULTS_FILE, mimeType: "text/plain" },
    ],
  };
  const found = chatSources([sent, message]);
  assert.equal(found.attached[0].name, "brief.pdf");
  assert.deepEqual(found.sites, [
    { url: "https://www.site.test/x", host: "site.test" },
  ]);
});

test("the steps of one answer join into one run with its time", () => {
  const at = (second) => `2026-12-24T10:00:${String(second).padStart(2, "0")}Z`;
  const user = (key, second, hidden = false) => ({
    ...said(key, hidden ? "Continue." : "Do it"),
    role: "user",
    at: at(second),
    files: hidden ? [{ name: RESULTS_FILE, mimeType: "text/plain" }] : [],
  });
  const messages = [
    user("u1", 0),
    said("a1", block({ tool: "list", path: "" }), { at: at(4) }),
    user("u2", 30, true),
    said("a2", "Done", { at: at(35), activity: ["Notion · Search"] }),
    user("u3", 40),
    said("a3", "Hello", { at: at(41) }),
  ];
  const turns = groupTurns(messages);
  assert.deepEqual(
    turns.map(({ kind, message }) => [kind, message.key]),
    [
      ["user", "u1"],
      ["answer", "a2"],
      ["user", "u3"],
      ["answer", "a3"],
    ],
  );
  assert.equal(turns[1].key, "a1");
  assert.equal(turns[1].spent, 9_000);
  assert.equal(countSteps([...turns[1].earlier, turns[1].message]), 2);
  assert.equal(countSteps([turns[3].message]), 0);
  assert.equal(spentTime(65_000, "ru"), "1 мин 5 с");
  assert.equal(spentTime(60_000, "ru"), "1 мин");
  assert.equal(stepCount(2, "ru"), "2 шага");
  assert.equal(stepCount(11, "ru"), "11 шагов");
  assert.equal(stepCount(3, "uk"), "3 кроки");
  assert.equal(stepCount(1, "de"), "1 Schritt");
  assert.equal(spentTime(5_000, "xx"), "5 s");
});

test("only documents made in the chat go to the library", () => {
  for (const path of ["out/Report.pdf", "plan.md", "data/table.csv", "a.docx"])
    assert.ok(isDocument(path), path);
  for (const path of [
    "main.ts",
    "style.css",
    "package.json",
    "README.md",
    "docs/AGENTS.md",
    ".github/note.md",
    "requirements.txt",
  ])
    assert.ok(!isDocument(path), path);
  const found = ["report.pdf", "new.md", "old.md"].map((path) => ({
    path,
    size: 1,
    changed: 1,
  }));
  const status = {
    git: true,
    branch: "main",
    changes: [{ path: "new.md", status: "??" }],
  };
  const names = (command) =>
    freshDocuments(found, status, command).map(({ path }) => path);
  assert.deepEqual(names("node build.js"), ["report.pdf", "new.md"]);
  assert.deepEqual(names("git checkout main"), []);
  const kept = [{ folder: "p", path: "a/plan.md", name: "plan.md" }];
  assert.equal(nameFor(kept, "p", "a/plan.md"), "plan.md");
  assert.equal(nameFor(kept, "p", "b/plan.md"), "b/plan.md");
});

const crew = async () => {
  const { store, turns } = chatStore();
  const calls = { ran: [], wrote: [], finished: [] };
  let saved = null;
  const api = {
    status: async () => ({ git: false, branch: null, changes: [] }),
    tasks: async () => [],
    list: async () => [],
    read: async () => {
      throw new CodeFailure("missing");
    },
    write: async () => "2",
    run: async () => {
      calls.ran.push(1);
      return { exitCode: 0, output: "", truncated: false, timedOut: false };
    },
    cancel: async () => {},
  };
  const code = new CodeStore(
    store,
    api,
    { load: () => null, save: () => {} },
    undefined,
    undefined,
    {
      wrote: (...input) => calls.wrote.push(input),
      ran: () => {},
    },
    {
      load: () => saved,
      save: (raw) => (saved = raw),
      finished: (id) => calls.finished.push(id),
    },
  );
  const key = store.create(null, "code-");
  code.open(key, {
    id: "p",
    name: "p",
    path: "C:/p",
    trusted: true,
    mode: "full",
    host: null,
  });
  await code.send(key, { text: "Study", files: [], model: "auto" });
  const settle = async () => {
    for (let index = 0; index < 12; index += 1) await tick();
  };
  const reply = async (number, id, text) => {
    event(store, turns[number], { status: "conversation", conversationId: id });
    event(store, turns[number], { token: text });
    event(store, turns[number], { status: "done" });
    await settle();
  };
  return { store, turns, code, key, calls, reply, settle, raw: () => saved };
};
const helper = (title) =>
  block({ tool: "agent", title, task: `Study ${title}` });

test("subagents work three at a time, change nothing and report back", async () => {
  const { store, turns, code, calls, key, reply, raw } = await crew();
  await reply(0, 9, ["a", "b", "c", "d"].map(helper).join("\n\n"));
  assert.equal(turns.length, 4);
  assert.match(read(turns[1].files[0]), /You are a helper agent/);
  assert.equal(code.agents().length, 4);
  await reply(1, 21, block({ tool: "run", command: "del *" }));
  assert.equal(calls.ran.length, 0);
  assert.match(read(turns.at(-1).files[0]), /only list, read and search/);
  await reply(4, 21, "Found a in src/a.ts");
  assert.equal(turns.length, 6);
  await reply(2, 22, "Found b");
  await reply(3, 23, "Found c");
  assert.equal(turns.length, 6);
  await reply(5, 24, "Found d");
  assert.equal(turns.length, 7);
  assert.equal(turns[6].conversationId, 9);
  const results = read(turns[6].files.find(({ name }) => name === RESULTS_FILE));
  for (const text of ["Found a in src/a.ts", "Found b", "Found c", "Found d"])
    assert.ok(results.includes(text), text);
  assert.deepEqual(calls.finished.toSorted(), [21, 22, 23, 24]);
  assert.ok(code.agents().every(({ state }) => state === "done"));
  assert.deepEqual([...helpersOf(9, raw())].toSorted(), [21, 22, 23, 24]);
  assert.ok(!raw().includes("Found"));
  assert.ok(code.tasks().every(({ conversationId }) => conversationId === 9));
  assert.equal(store.get(key).conversationId, 9);
});

test("a stopped subagent frees the chat and its answer is dropped", async () => {
  const { store, turns, code, key, reply, settle } = await crew();
  await reply(0, 9, `${helper("a")}\n\n${helper("b")}`);
  const answer = store.get(key).messages.at(-1);
  code.cancel(stepKey(answer, 0));
  await settle();
  assert.equal(code.get(key).steps[stepKey(answer, 0)].state, "rejected");
  assert.equal(turns.length, 3);
  const second = turns.findIndex(({ message }) => message === "Study b");
  await reply(second, 22, "Found b");
  assert.equal(turns.length, 4);
  assert.match(
    read(turns[3].files.find(({ name }) => name === RESULTS_FILE)),
    /the user stopped the helper agent/,
  );
});

test("a file written by the agent is offered to the library", async () => {
  const { calls, reply } = await crew();
  await reply(
    0,
    9,
    block({ tool: "write", path: "plan.md", content: "# Plan" }),
  );
  assert.deepEqual(calls.wrote, [
    [9, "p", { path: "plan.md", content: "# Plan", created: true }],
  ]);
});

test("a folder in a chat stays out of tasks, and leaving it rejects open actions", async () => {
  const { store, turns } = chatStore();
  let saved = null;
  const code = new CodeStore(
    store,
    {
      status: async () => null,
      tasks: async () => [],
      files: async () => [],
      list: async () => [],
      read: async () => ({ content: "", digest: "0" }),
    },
    { load: () => saved, save: (raw) => (saved = raw) },
  );
  const project = {
    id: "site",
    name: "site",
    path: "C:\\site",
    trusted: true,
    mode: "ask",
    host: null,
  };
  const key = store.create(null);
  code.open(key, project, [], "chat");
  await code.send(key, { text: "Go", files: [], model: "auto" });
  event(store, turns[0], { status: "conversation", conversationId: 4 });
  event(store, turns[0], { token: block({ tool: "run", command: "dir" }) });
  event(store, turns[0], { status: "done" });
  await tick();
  const [record] = JSON.parse(saved);
  assert.equal(record.place, "chat");
  assert.equal(record.projectId, "site");
  code.adopt(9, record);
  assert.deepEqual(
    JSON.parse(saved).map(({ conversationId }) => conversationId),
    [9, 4],
  );
  code.move(key, null);
  await tick();
  const id = `${store.get(key).messages.at(-1).key}:0`;
  assert.equal(code.get(key).steps[id].state, "rejected");
  assert.deepEqual(
    JSON.parse(saved).map(({ conversationId }) => conversationId),
    [9],
  );
  assert.equal(turns.length, 1);
});

test("suggested replies never show up inside the answer", () => {
  const next = '```genyxo-next\n["Show the diff"]\n```';
  assert.equal(
    readReply(`No other changes.${next}`).prose,
    "No other changes.",
  );
  assert.equal(readReply(`Done.\n\n${next}\n\nMore`).prose, "Done.\n\nMore");
  for (const cut of [15, 22, 30])
    assert.equal(shownText(`Done.${next.slice(0, cut)}`), "Done.");
  const both = readReply(
    `Go.\n\n${block({ tool: "run", command: "dir" })}\n${next}`,
  );
  assert.equal(both.prose, "Go.");
  assert.equal(both.actions.length, 1);
});

test("credits are named in the form the number needs", () => {
  assert.equal(creditWord(0, "ru"), "кредитов");
  assert.equal(creditWord(1, "ru"), "кредит");
  assert.equal(creditWord(22, "ru"), "кредита");
  assert.equal(creditWord(5, "uk"), "кредитів");
  assert.equal(creditWord(1, "en"), "credit");
  assert.equal(creditWord(0, "en"), "credits");
});

test("a chat pushed out of memory comes back under its own key", () => {
  const { store } = chatStore({
    messages: async () => ({ items: [], hasMore: false, state: {} }),
  });
  const chat = (id) => ({ id, title: `Chat ${id}`, projectId: null });
  const keys = Array.from({ length: 34 }, (_, index) =>
    store.open(chat(index + 1)),
  );
  assert.equal(store.get(keys[0]), undefined);
  assert.equal(store.revive(keys[0]), keys[0]);
  assert.equal(store.get(keys[0]).conversationId, 1);
  assert.equal(store.revive("unknown"), null);
  store.remove(2);
  assert.equal(store.revive(keys[1]), null);
});
