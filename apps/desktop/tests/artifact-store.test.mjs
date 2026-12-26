import assert from "node:assert/strict";
import test from "node:test";
import { ArtifactStore } from "../src/workspace/artifact-store.ts";
import { copyProse } from "../src/workspace/code-agent.ts";
import { kindOf, readCard, titleOf } from "../src/workspace/artifact-types.ts";
import { escapeText, splitDocument } from "../src/workspace/doc-dom.ts";

const id = "00000000-0000-4000-8000-000000000001";
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));

function setup(options = {}) {
  const server = { saves: [], file: null, refuse: null };
  const api = {
    artifact: async () => structuredClone(server.file),
    saveArtifact: async (input) => {
      server.saves.push(input);
      if (server.refuse) throw { code: server.refuse };
      if (input.id && input.revision !== server.file.revision)
        throw { code: "conflict" };
      server.file = {
        id,
        kind: "doc",
        conversationId: null,
        title: input.title,
        content: input.content,
        revision: (server.file?.revision ?? 0) + 1,
      };
      return structuredClone(server.file);
    },
    deleteArtifact: async () => (server.file = null),
    ...options,
  };
  let next = 0;
  return { server, store: new ArtifactStore(api, () => `f${(next += 1)}`) };
}

test("a blank file is saved only once it has text", async () => {
  const { server, store } = setup();
  const key = store.create("doc", "chat");
  assert.equal(store.create("doc", "chat"), key);
  assert.deepEqual(await store.forTurn("chat"), { artifactKind: "doc" });
  assert.equal(server.saves.length, 0);
  store.edit(key, { content: "# Звіт\n\nТекст" });
  assert.equal(store.get(key).title, "Звіт");
  assert.deepEqual(await store.forTurn("chat"), { artifactId: id });
  assert.equal(store.get(key).saving, "saved");
  store.edit(key, { title: "Моя назва" });
  store.edit(key, { content: "# Інше" });
  assert.equal(store.get(key).title, "Моя назва");
  await store.flush(key);
  assert.deepEqual([server.saves[1].id, server.saves[1].revision], [id, 1]);
});

test("a change made elsewhere never loses the text on screen", async () => {
  const { server, store } = setup();
  const key = store.create("doc", null);
  store.edit(key, { content: "мой текст" });
  await store.flush(key);
  server.file = { ...server.file, revision: 7, content: "чужой текст" };
  store.edit(key, { content: "мой новый текст" });
  await store.flush(key);
  assert.equal(server.file.content, "мой новый текст");
  assert.equal(store.get(key).revision, 8);
});

test("a failed save keeps the text and can be repeated", async () => {
  const { server, store } = setup();
  const key = store.create("doc", "chat");
  store.edit(key, { content: "текст" });
  server.refuse = "offline";
  await store.flush(key);
  assert.equal(store.get(key).saving, "failed");
  assert.equal(store.unsaved(), true);
  await assert.rejects(store.forTurn("chat"), { code: "offline" });
  store.close(key);
  await wait(5);
  assert.equal(store.get(key).content, "текст");
  server.refuse = null;
  await store.flush(key);
  assert.equal(store.unsaved(), false);
});

test("the agent writes into a file that opens by itself", async () => {
  const { server, store } = setup();
  const opened = [];
  store.onOpen = (key, chat) => opened.push([key, chat]);
  store.receive("chat", {
    phase: "start",
    action: "create",
    kind: "doc",
    title: "Лабораторна",
  });
  const [[key]] = opened;
  assert.equal(store.get(key).state, "writing");
  store.receive("chat", { phase: "part", text: "# Мета" });
  store.edit(key, { content: "чужая правка" });
  await wait(140);
  assert.equal(store.get(key).content, "# Мета");
  server.file = {
    id,
    kind: "doc",
    title: "Лабораторна",
    content: "# Мета",
    revision: 1,
    conversationId: 3,
  };
  store.receive("chat", {
    phase: "done",
    card: { id, kind: "doc", title: "Лабораторна" },
  });
  await wait(5);
  assert.equal(store.get(key).id, id);
  assert.equal(store.get(key).state, "ready");
  assert.equal(store.linked("chat").key, key);
  assert.equal(server.saves.length, 0);
});

test("an unfinished agent edit brings the previous text back", async () => {
  const { store } = setup();
  const key = store.create("doc", "chat");
  store.edit(key, { content: "было" });
  await store.flush(key);
  store.receive("chat", { phase: "start", action: "rewrite", id, title: "" });
  store.receive("chat", { phase: "part", text: "стало" });
  await wait(140);
  assert.equal(store.get(key).content, "стало");
  store.receive("chat", null);
  assert.equal(store.get(key).content, "было");
  assert.equal(store.get(key).saving, "saved");
});

test("an edited file that is not open yet appears when it is ready", async () => {
  const { server, store } = setup();
  server.file = {
    id,
    kind: "doc",
    title: "План",
    content: "Текст",
    revision: 2,
    conversationId: 3,
  };
  const opened = [];
  store.onOpen = (key) => opened.push(key);
  store.receive("chat", { phase: "start", action: "patch", id, title: "" });
  assert.equal(opened.length, 0);
  store.receive("chat", {
    phase: "done",
    card: { id, kind: "doc", title: "План" },
  });
  await wait(5);
  assert.equal(store.get(opened[0]).content, "Текст");
});

test("titles, kinds and cards are read safely", () => {
  assert.equal(
    titleOf('<h1 align="center">Звіт **1**</h1>\n\nтекст'),
    "Звіт 1",
  );
  assert.equal(titleOf("просто текст\nдалі"), "просто текст");
  assert.equal(
    kindOf(`https://genyxo.com/api/chat/artifacts/doc/${id}`),
    "doc",
  );
  assert.equal(kindOf(null), "doc");
  assert.equal(readCard({ id: "../x", kind: "doc" }), null);
  assert.equal(readCard({ id, kind: "virus" }), null);
  assert.equal(readCard({ id, kind: "doc", whole: false }).whole, false);
});

test("a document splits into pages, placed lines and pictures", () => {
  const parts = splitDocument(
    '<p align="center">Рядок</p>\n\\pagebreak\n## Мета\n\n![Схема](/api/chat/media/1)\n```\n\\pagebreak\n```',
  );
  assert.deepEqual(
    parts.map((part) => part.kind),
    ["placed", "page", "text", "image", "text"],
  );
  assert.equal(parts[0].align, "center");
  assert.equal(parts[4].source, "```\n\\pagebreak\n```");
});

test("plain characters stay plain text", () => {
  assert.equal(escapeText("ціна 5 * 3 і a_b"), "ціна 5 * 3 і a_b");
  assert.equal(escapeText("ПІБ ____"), "ПІБ ____");
  assert.equal(escapeText("*не курсив*"), "\\*не курсив\\*");
  assert.equal(escapeText("https://genyxo.com/a_b"), "https://genyxo.com/a_b");
});

test("copied answers leave service cards out and keep code", () => {
  const card = "```genyxo-file\n{}\n```";
  const code = "```ts\nconst a = 1;\n```";
  assert.equal(
    copyProse(`Готово.\n\n${card}\n\n${code}\n\nКонец`),
    `Готово.\n\n${code}\n\nКонец`,
  );
});
