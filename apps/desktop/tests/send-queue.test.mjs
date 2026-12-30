import assert from "node:assert/strict";
import { test } from "node:test";
import { SendQueue } from "../src/workspace/send-queue.ts";

const draft = (text) => ({ text, files: [], mode: null });
const pass = () => new Promise((done) => setTimeout(done, 190));

function setup() {
  const chat = {
    active: "turn",
    stopping: false,
    load: "ready",
    messages: [{ status: "streaming" }],
  };
  const sent = [];
  const stops = [];
  const state = { fail: false, working: false };
  let id = 0;
  const queue = new SendQueue(
    {
      chat: () => chat,
      working: () => Boolean(chat.active) || state.working,
      stop: async () => {
        stops.push(1);
        chat.stopping = true;
      },
      send: async (_key, item) => {
        if (state.fail) throw new Error("offline");
        sent.push(item.draft.text);
        chat.active = "next";
        chat.stopping = false;
        return true;
      },
    },
    () => String((id += 1)),
  );
  const end = (status = "done") => {
    chat.active = null;
    chat.stopping = false;
    chat.messages = [{ status }];
    queue.wake();
  };
  return { queue, chat, sent, stops, state, end };
}

test("sends one message after each finished answer, in order", async () => {
  const { queue, sent, end } = setup();
  queue.add("a", draft("one"), "auto");
  queue.add("a", draft("two"), "auto");
  await pass();
  assert.deepEqual(sent, []);
  end();
  await pass();
  assert.deepEqual(sent, ["one"]);
  await pass();
  assert.deepEqual(sent, ["one"]);
  end();
  await pass();
  assert.deepEqual(sent, ["one", "two"]);
  assert.equal(queue.any(), false);
});

test("waits for the agent steps between answers", async () => {
  const { queue, sent, state, end } = setup();
  queue.add("a", draft("one"), "auto");
  state.working = true;
  end();
  await pass();
  assert.deepEqual(sent, []);
  state.working = false;
  queue.wake();
  await pass();
  assert.deepEqual(sent, ["one"]);
});

test("keeps the queue after a stop or an error until the person decides", async () => {
  for (const status of ["stopped", "failed"]) {
    const { queue, sent, end } = setup();
    queue.add("a", draft("one"), "auto");
    end(status);
    await pass();
    assert.deepEqual(sent, []);
    queue.hurry("a", "1");
    await pass();
    assert.deepEqual(sent, ["one"]);
  }
});

test("send now stops the answer and goes first", async () => {
  const { queue, sent, stops, end } = setup();
  queue.add("a", draft("one"), "auto");
  queue.add("a", draft("two"), "auto");
  queue.hurry("a", "2");
  queue.hurry("a", "2");
  assert.equal(stops.length, 1);
  end("stopped");
  await pass();
  assert.deepEqual(sent, ["two"]);
  assert.equal(queue.get("a")[0].draft.text, "one");
});

test("a cancelled message returns its draft and is never sent", async () => {
  const { queue, sent, end } = setup();
  queue.add("a", draft("one"), "auto");
  assert.equal(queue.take("a", "1").text, "one");
  assert.equal(queue.take("a", "1"), null);
  end();
  await pass();
  assert.deepEqual(sent, []);
});

test("a failed message stays and does not repeat by itself", async () => {
  const { queue, sent, state, end } = setup();
  state.fail = true;
  queue.add("a", draft("one"), "auto");
  end();
  await pass();
  assert.equal(queue.get("a")[0].phase, "failed");
  state.fail = false;
  await pass();
  assert.deepEqual(sent, []);
  queue.hurry("a", "1");
  await pass();
  assert.deepEqual(sent, ["one"]);
});
