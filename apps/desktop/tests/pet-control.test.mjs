import assert from "node:assert/strict";
import test from "node:test";
import { ChatStore } from "../src/workspace/chat-store.ts";
import {
  describeScreen,
  needsPicture,
  readHands,
  readSeen,
} from "../src/workspace/pet/control.ts";
import { PetTask } from "../src/workspace/pet/pet-task.ts";
import { parseReply, visibleProse } from "../src/workspace/code-agent.ts";

const seen = readSeen({
  app: "chrome.exe",
  title: "Shop",
  width: 1000,
  height: 500,
  offset: [0, 0],
  left: 29,
  windows: ["Notes"],
  items: Array.from({ length: 8 }, (_, index) => ({
    kind: "button",
    name: index ? `B${index}` : 'Say "hi"',
    value: "",
    area: [100, 50 * index, 40, 20],
  })),
});
const block = (value) =>
  `\`\`\`genyxo-hand\n${typeof value === "string" ? value : JSON.stringify(value)}\n\`\`\``;

test("steps point at listed elements or at a place on the screen", () => {
  const [byItem, byPoint, lost, broken] = readHands(
    [
      { tool: "click", item: 2, note: "Menu" },
      { tool: "click", x: 500, y: 1000 },
      { tool: "click", item: 40 },
      "{oops",
    ]
      .map(block)
      .join("\n\n"),
    seen,
  );
  assert.deepEqual(byItem.action, {
    tool: "click",
    x: 120,
    y: 60,
    button: "left",
    double: false,
    name: "B1",
  });
  assert.equal(byPoint.action.x, 500);
  assert.equal(byPoint.action.y, 499);
  assert.equal(lost.action, null);
  assert.match(broken.problem, /JSON/);
});
test("a reply never brings more than four steps and unknown tools do nothing", () => {
  const many = Array.from({ length: 9 }, () => block({ tool: "wait" }));
  assert.equal(readHands(many.join("\n"), seen).length, 4);
  assert.equal(readHands(block({ tool: "shell" }), seen)[0].action, null);
});
test("control blocks are not shown, spoken or run by the Code agent", () => {
  const reply = `Opening.\n\n${block({ tool: "open", name: "Notepad" })}`;
  assert.equal(visibleProse(reply), "Opening.");
  assert.equal(visibleProse('Opening.\n\n```genyxo-hand\n{"to'), "Opening.");
  assert.deepEqual(parseReply(reply).actions, []);
});
test("names from the screen are quoted data and a picture is sent only when it helps", () => {
  assert.match(describeScreen(seen, false), /1 button "Say \\"hi\\"" @120,20/);
  assert.equal(needsPicture(seen, null, false), true);
  assert.equal(needsPicture(seen, seen, false), false);
  assert.equal(needsPicture(seen, seen, true), true);
  assert.equal(needsPicture({ ...seen, title: "Cart" }, seen, false), true);
});

function setup(act = async () => ({ state: "done", note: "" })) {
  const turns = [];
  const log = [];
  const chats = new ChatStore({
    messages: async () => ({ items: [], hasMore: false }),
    stream: (turn) => {
      turns.push(turn);
      return new Promise(() => {});
    },
    stop: async () => {},
  });
  const key = chats.create();
  const task = new PetTask({
    chats,
    system: "Windows",
    travel: async () => {},
    wait: async () => {},
    hands: {
      begin: async () => void log.push("begin"),
      hold: async (on) => void log.push(`hold ${on}`),
      end: async () => void log.push("end"),
      look: async () => seen,
      picture: async () => ({
        name: "screen.jpg",
        mime_type: "image/jpeg",
        data: "",
        size: 1,
      }),
      act: async (action, approved) => {
        log.push(`${action.tool} ${approved}`);
        return act(action, approved);
      },
    },
  });
  const answer = (text) => {
    const { clientRequestId } = turns.at(-1);
    for (const event of [
      { status: "conversation", conversationId: 5 },
      { token: text },
      { status: "done", conversationId: 5 },
    ])
      chats.receive({ clientRequestId, event });
    chats.flush();
  };
  const until = async (ready) => {
    for (let turn = 0; turn < 200 && !ready(); turn += 1)
      await new Promise((resolve) => setImmediate(resolve));
    assert.ok(ready());
  };
  return { chats, key, task, turns, log, answer, until };
}
const start = ({ task, key }) =>
  void task.start({ key, message: "Do it", model: "auto", spoken: false });

test("a task looks, acts, reports back and ends with a plain answer", async () => {
  const all = setup();
  let finished = 0;
  all.task.onDone = () => (finished += 1);
  start(all);
  await all.until(() => all.turns.length === 1);
  all.answer(`Go.\n\n${block({ tool: "click", item: 2 })}`);
  await all.until(() => all.turns.length === 2);
  assert.equal(all.turns[1].message, "Continue.");
  all.answer("All done.");
  await all.until(() => finished === 1);
  assert.deepEqual(all.log, ["begin", "click false", "end"]);
  assert.equal(all.task.snapshot().phase, "off");
});
test("a risky step waits for the person and a refusal is reported", async () => {
  const all = setup();
  start(all);
  await all.until(() => all.turns.length === 1);
  all.answer(`Send.\n\n${block({ tool: "press", keys: "enter", risk: true })}`);
  await all.until(() => all.task.snapshot().phase === "asking");
  assert.deepEqual(all.log, ["begin", "hold true"]);
  all.task.reply(false);
  await all.until(() => all.turns.length === 2);
  assert.ok(!all.log.some((line) => line.startsWith("press")));
  const report = Buffer.from(all.turns[1].files.at(-1).data, "base64");
  assert.match(report.toString(), /press: declined by the user/);
});
test("the computer asks even when the model did not call the step risky", async () => {
  const all = setup(async (_action, approved) => ({
    state: approved ? "done" : "ask",
    note: "Delete",
  }));
  start(all);
  await all.until(() => all.turns.length === 1);
  all.answer(`Ok.\n\n${block({ tool: "click", item: 3 })}`);
  await all.until(() => all.task.snapshot().phase === "asking");
  assert.equal(all.task.snapshot().ask, "Delete");
  all.task.reply(true);
  await all.until(() => all.turns.length === 2);
  assert.deepEqual(all.log.slice(1), [
    "click false",
    "hold true",
    "hold false",
    "click true",
  ]);
});
test("nothing runs after the person takes the computer back", async () => {
  const all = setup();
  start(all);
  await all.until(() => all.turns.length === 1);
  all.task.taken();
  all.answer(`Go.\n\n${block({ tool: "click", item: 2 })}`);
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.ok(!all.log.some((line) => line.startsWith("click")));
  assert.equal(all.task.snapshot().pause, "taken");
  assert.equal(all.turns.length, 1);
});
