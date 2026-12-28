// node --test apps/web/src/fsd/widgets/chat/lib/account-chat-stream.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import {
  consumeAccountChatStream,
  moveOptimisticTurn,
} from "./account-chat-stream.ts";

const data = (value, newline = "\r\n") =>
  "data: " + JSON.stringify(value) + newline + newline;
const discussion = data({ status: "conversation", conversationId: 42 });
const token = data({ token: "Привіт 🧪", conversationId: 42 });
const done = data({ status: "done", messageId: 43, creditBalance: 0 });
const encode = (s) => new TextEncoder().encode(s);
const response = (body) =>
  new Response(body, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8" },
  });
const collect = async (body) => {
  const updates = [];
  const result = await consumeAccountChatStream(response(body), (event) => {
    updates.push(event);
    return true;
  });
  return { result, updates };
};

test("real Account token reaches the consumer before done, even with a split UTF-8 code point", async () => {
  let writer;
  const streamed = new ReadableStream({
    start(controller) {
      writer = controller;
    },
  });
  let sawToken;
  const first = new Promise((resolve) => {
    sawToken = resolve;
  });
  const finished = consumeAccountChatStream(response(streamed), (update) => {
    if (update.token) sawToken(update);
    return true;
  });
  writer.enqueue(encode(discussion));
  for (const byte of encode(token)) writer.enqueue(new Uint8Array([byte]));
  assert.deepEqual(await first, {
    conversationId: "42",
    token: "Привіт 🧪",
    thinking: undefined,
  });
  writer.enqueue(encode(done));
  assert.deepEqual(await finished, { type: "done", messageId: 43, creditBalance: 0 }); // no EOF necessary
});

test("retains partial output and distinguishes EOF, server error and an invalid terminal", async () => {
  for (const terminal of [
    "",
    "data: [DONE]\n\n",
    data({ status: "done" }),
    done.trimEnd(),
    "data: {\n\n",
  ]) {
    const { result, updates } = await collect(discussion + token + terminal);
    assert.equal(result.type, "interrupted");
    assert.equal(updates.at(-1).token, "Привіт 🧪");
  }
  const { result, updates } = await collect(
    discussion + token + data({ error: "Fixture error" }) + done,
  );
  assert.deepEqual(result, { type: "server-error", message: "Fixture error" });
  assert.equal(updates.at(-1).token, "Привіт 🧪");
});

test("legacy delta/content and thought metadata do not duplicate or contaminate the answer", async () => {
  const { result, updates } = await collect(
    discussion +
      data({ delta: "one", content: "not repeated", chatId: "42" }) +
      data({ content: "two" }) +
      data({ token: "three", delta: "not appended" }) +
      data({ status: "thought", text: "Summary" }) +
      data({ status: "route", content: "not a reply" }) +
      "data: plain text\n\n" +
      done,
  );
  assert.equal(result.type, "done");
  assert.deepEqual(
    updates.flatMap((update) => update.token ?? []),
    ["one", "two", "three", "plain text"],
  );
  assert.deepEqual(
    updates.flatMap((update) => update.thinking ?? []),
    ["Summary"],
  );
});

test("refused scopes, unbounded frames and non-SSE responses cannot report success", async () => {
  let updates = 0;
  const result = await consumeAccountChatStream(
    response(discussion + token + done),
    () => {
      updates++;
      return false;
    },
  );
  assert.equal(updates, 1);
  assert.equal(result.type, "interrupted");
  assert.equal(
    (await collect("data: " + "n".repeat(270 * 1024))).result.type,
    "interrupted",
  );
  assert.equal(
    (
      await consumeAccountChatStream(
        new Response(discussion + token + done),
        () => true,
      )
    ).type,
    "interrupted",
  );
});

test("first conversation adoption transfers exactly the pending turn without erasing other messages", () => {
  const draft = { id: "same-other-chat" };
  const user = { id: "new-user" };
  const bot = { id: "new-bot" };
  const existing = { id: "earlier" };
  const state = {
    __new__: [draft, user, bot],
    42: [existing, user],
    56: [draft],
  };
  assert.deepEqual(
    moveOptimisticTurn(state, "__new__", "42", user.id, bot.id),
    {
      __new__: [draft],
      42: [existing, user, bot],
      56: [draft],
    },
  );
  assert.deepEqual(state.__new__, [draft, user, bot]);
  assert.equal(
    moveOptimisticTurn(state, "__new__", "42", user.id, "gone"),
    null,
  );
});

test("passes route, plan, steps, reasoning and suggestions through before done", async () => {
  const { result, updates } = await collect(
    discussion +
      data({ status: "route", route: { model: "m", label: "M" } }) +
      data({ status: "plan", plan: [{ title: "Find", status: "active" }] }) +
      data({ status: "activity", step: "Searching the web", at: 120, sources: ["https://a.test"] }) +
      token +
      data({ status: "reasoning", reasoning: { steps: [] } }) +
      data({ status: "next", suggestions: ["More"] }) +
      done,
  );
  assert.deepEqual(result, { type: "done", messageId: 43, creditBalance: 0 });
  assert.deepEqual(updates[1], { route: { model: "m", label: "M" } });
  assert.deepEqual(updates[2], { plan: [{ title: "Find", status: "active" }] });
  assert.deepEqual(updates[3], { step: { title: "Searching the web", at: 120 }, sources: ["https://a.test"] });
  assert.deepEqual(updates.slice(-2), [{ reasoning: { steps: [] } }, { next: ["More"] }]);
});

test("a failed new chat reports that the server rolled it back", async () => {
  const { result } = await collect(discussion + data({ error: "Busy", rolledBack: true }));
  assert.deepEqual(result, { type: "server-error", message: "Busy", rolledBack: true });
});
