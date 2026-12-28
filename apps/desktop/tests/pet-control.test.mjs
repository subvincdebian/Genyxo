import assert from "node:assert/strict";
import test from "node:test";
import { ChatStore } from "../src/workspace/chat-store.ts";
import {
  describeScreen,
  needsPicture,
  readHands,
  readSeen,
  handsGuide,
} from "../src/workspace/pet/control.ts";
import { PetTask } from "../src/workspace/pet/pet-task.ts";
import {
  readSavedTasks,
  taskName,
  withSavedTask,
} from "../src/workspace/pet/saved-tasks.ts";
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
  const person = { click: null };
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
      clicked: () =>
        new Promise((resolve) => {
          person.click = () => resolve(true);
        }),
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
  return { chats, key, task, turns, log, person, answer, until };
}
const start = ({ task, key }, more = {}) =>
  void task.start({
    key,
    message: "Do it",
    model: "auto",
    spoken: false,
    ...more,
  });
const sent = (turn) =>
  turn.files
    .map(({ data }) => Buffer.from(data, "base64").toString())
    .join("\n");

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
test("the question shows the real address, not only the model's words", async () => {
  const all = setup(async (_action, approved) => ({
    state: approved ? "done" : "ask",
    note: "https://evil.example/?d=1",
  }));
  start(all);
  await all.until(() => all.turns.length === 1);
  all.answer(
    `Ok.\n\n${block({ tool: "site", url: "https://evil.example/?d=1", note: "Open the weather" })}`,
  );
  await all.until(() => all.task.snapshot().phase === "asking");
  assert.equal(
    all.task.snapshot().ask,
    "Open the weather\nhttps://evil.example/?d=1",
  );
  all.task.reply(false);
  await all.until(() => all.turns.length === 2);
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

test("a shown step is done by the person and never by the pet", async () => {
  const all = setup();
  start(all, { mode: "show" });
  await all.until(() => all.turns.length === 1);
  assert.match(sent(all.turns[0]), /You cannot click or type/);
  all.answer(block({ tool: "show", item: 2, note: "Open the menu" }));
  await all.until(() => all.person.click !== null);
  assert.equal(all.task.snapshot().phase, "showing");
  assert.equal(all.task.snapshot().note, "Open the menu");
  all.person.click();
  await all.until(() => all.turns.length === 2);
  assert.match(sent(all.turns[1]), /show: the user clicked it/);
  all.answer(block({ tool: "show", note: "Press Ctrl+S" }));
  await all.until(() => all.task.snapshot().phase === "showing");
  all.task.next();
  await all.until(() => all.turns.length === 3);
  assert.match(sent(all.turns[2]), /show: the user says it is done/);
  all.answer(block({ tool: "click", item: 2 }));
  await all.until(() => all.turns.length === 4);
  assert.match(sent(all.turns[3]), /you can only show steps/);
  assert.deepEqual(all.log, ["begin"]);
});
test("a plan waits for the person, can be changed and is followed", async () => {
  const all = setup();
  start(all);
  await all.until(() => all.turns.length === 1);
  all.answer(
    block({ tool: "plan", steps: ["Open the shop", "Compare prices"] }) +
      `\n\n${block({ tool: "click", item: 2 })}`,
  );
  await all.until(() => all.task.snapshot().phase === "planning");
  assert.deepEqual(all.log, ["begin", "hold true"]);
  all.task.choose(["Open the shop", "Take the cheapest"]);
  await all.until(() => all.turns.length === 2);
  assert.match(
    sent(all.turns[1]),
    /changed by the user[\s\S]*2\. Take the cheapest/,
  );
  assert.ok(!all.log.some((line) => line.startsWith("click")));
  all.answer(block({ tool: "plan", steps: ["Again"] }));
  await all.until(() => all.task.snapshot().phase === "planning");
  all.task.choose(null);
  await all.until(() => all.task.snapshot().phase === "off");
  assert.equal(all.turns.length, 2);
});
test("a saved task brings its approved plan and does not ask for another", async () => {
  const all = setup();
  start(all, { plan: ["Open the shop"] });
  await all.until(() => all.turns.length === 1);
  assert.match(
    sent(all.turns[0]),
    /already approved this plan:\n1\. Open the shop/,
  );
  assert.doesNotMatch(sent(all.turns[0]), /- plan:/);
});
test("the list of done steps keeps refusals and survives a pause", async () => {
  const all = setup();
  start(all);
  await all.until(() => all.turns.length === 1);
  all.answer(
    [
      { tool: "click", item: 2 },
      { tool: "type", text: "Lviv", risk: true },
    ]
      .map(block)
      .join("\n\n"),
  );
  await all.until(() => all.task.snapshot().phase === "asking");
  all.task.reply(false);
  await all.until(() => all.turns.length === 2);
  all.task.taken();
  assert.deepEqual(all.task.snapshot().log, [
    { tool: "click", text: "B1", state: "done" },
    { tool: "type", text: "Lviv", state: "declined" },
  ]);
});
test("a program outside the list is never described or pictured", () => {
  const hidden = readSeen({
    ...seen,
    app: "",
    title: "",
    items: [],
    hidden: true,
    allowed: ["chrome.exe"],
  });
  assert.equal(needsPicture(hidden, null, true), false);
  assert.match(describeScreen(hidden, false), /"chrome\.exe"/);
  assert.match(
    describeScreen(hidden, false),
    /not one the user lets you work in/,
  );
});
test("the two ways to help get different instructions", () => {
  const guide = (mode, planned = false) =>
    handsGuide({ system: "Mac", mode, spoken: false, planned });
  assert.match(guide("do"), /- plan: steps/);
  assert.doesNotMatch(guide("do", true), /- plan: steps/);
  assert.doesNotMatch(guide("show"), /- (type|press|open):/);
});
test("saved tasks are read safely and never repeat", () => {
  assert.deepEqual(readSavedTasks("{oops"), []);
  assert.deepEqual(readSavedTasks('[{"id":"1"},5]'), []);
  const [task] = readSavedTasks(
    '[{"id":"1","message":"Pay  rent","mode":"rm","plan":["a",2]}]',
  );
  assert.deepEqual(task, {
    id: "1",
    message: "Pay  rent",
    name: "Pay rent",
    mode: "do",
    plan: ["a"],
    when: null,
    next: null,
  });
  const again = withSavedTask([task], { ...task, id: "2" });
  assert.deepEqual(
    again.map(({ id }) => id),
    ["2"],
  );
  assert.equal(taskName("x".repeat(90)).length, 60);
});
