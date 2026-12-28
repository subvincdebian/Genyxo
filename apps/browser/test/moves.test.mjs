import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { pressKey, scrollPage } from "../moves.mjs";
import { createSessionQueue } from "../session-queue.mjs";

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

describe("session queue", () => {
  it("runs the steps of one chat in order and other chats beside it", async () => {
    const queue = createSessionQueue();
    const log = [];
    const step = (name, ms) => async () => {
      log.push(`${name}+`);
      await wait(ms);
      log.push(`${name}-`);
    };
    await Promise.all([
      queue.run("a", step("a1", 20)),
      queue.run("a", step("a2", 1)),
      queue.run("b", step("b1", 1)),
    ]);
    assert.deepEqual(log, ["a1+", "b1+", "b1-", "a1-", "a2+", "a2-"]);
    assert.equal(queue.size(), 0);
  });

  it("continues after a failed step and refuses an endless line", async () => {
    const queue = createSessionQueue(2);
    const failed = queue.run("a", async () => {
      throw new Error("broken");
    });
    const next = queue.run("a", async () => "ok");
    await assert.rejects(queue.run("a", async () => "late"), { status: 429 });
    await assert.rejects(failed, /broken/);
    assert.equal(await next, "ok");
  });
});

describe("page moves", () => {
  const entry = () => {
    const pressed = [];
    return { pressed, page: { keyboard: { press: async (key) => pressed.push(key) } } };
  };

  it("presses only keys that cannot submit anything", async () => {
    const target = entry();
    await pressKey(target, "Escape");
    assert.equal(target.entered, undefined);
    await pressKey(target, "ArrowDown", { focus: async () => {} });
    assert.equal(target.entered, true);
    assert.deepEqual(target.pressed, ["Escape", "ArrowDown"]);
    for (const key of ["Enter", "Space", " ", "Control+Enter", "a", undefined])
      await assert.rejects(pressKey(target, key), { status: 400 });
    assert.equal(target.pressed.length, 2);
  });

  it("scrolls only in known directions", async () => {
    const seen = [];
    const page = { evaluate: async (_run, way) => seen.push(way) };
    await scrollPage(page, "down");
    await assert.rejects(scrollPage(page, "sideways"), { status: 400 });
    assert.deepEqual(seen, ["down"]);
  });
});
