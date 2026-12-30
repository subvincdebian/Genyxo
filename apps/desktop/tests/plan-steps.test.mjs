import assert from "node:assert/strict";
import test from "node:test";
import {
  copyProse,
  parseReply,
  protocol,
  visibleProse,
} from "../src/workspace/code-agent.ts";
import {
  planOf,
  planWork,
  readPlanSteps,
} from "../src/workspace/plan-steps.ts";

const fence = (body, name = "genyxo-plan") => `\`\`\`${name}\n${body}\n\`\`\``;
const plan = (...steps) => fence(JSON.stringify({ steps }));
const edit = fence(
  '{"tool":"write","path":"a.ts","content":"x"}',
  "genyxo-action",
);

test("an offered plan waits: no action beside it runs", () => {
  const reply = `Here it is.\n\n${plan("One", "Two")}\n\n${edit}`;
  assert.deepEqual(planOf(reply), ["One", "Two"]);
  assert.deepEqual(parseReply(reply).actions, []);
  assert.equal(
    copyProse(parseReply(reply).prose),
    "Here it is.\n\n1. One\n2. Two",
  );
});

test("progress stays out of the text and lets the work go on", () => {
  const reply = `Next.\n\n${fence('{"done": 1}')}\n\n${edit}`;
  const { prose, actions } = parseReply(reply);
  assert.equal(prose, "Next.");
  assert.equal(actions.length, 1);
  const turn = (key, text, ...earlier) => ({
    kind: "answer",
    message: { key, role: "assistant", text },
    earlier: earlier.map((item) => ({
      key: "",
      role: "assistant",
      text: item,
    })),
  });
  const { work, moved } = planWork([
    turn("a", plan("One", "Two")),
    turn("b", fence('{"done": 2}'), fence('{"done": 0}'), reply),
    turn("c", "Something else"),
  ]);
  assert.deepEqual([...moved], ["a"]);
  assert.deepEqual(
    [...work],
    [["b", { steps: JSON.stringify({ steps: ["One", "Two"] }), done: 2 }]],
  );
});

test("steps show up while they are written", () => {
  assert.deepEqual(readPlanSteps('{"steps": ["One", "Two \\"a\\"", "Thr'), [
    "One",
    'Two "a"',
  ]);
  assert.deepEqual(readPlanSteps('{"do'), []);
  assert.match(visibleProse('Go.\n\n```genyxo-plan\n{"steps": ["One",'), /One/);
});

test("the guide plans big tasks, follows an offered plan and skips goals", () => {
  const guide = (more) =>
    protocol({
      name: "app",
      branch: null,
      entries: [],
      task: "Task",
      mode: "ask",
      remote: null,
      plan: false,
      goal: null,
      ...more,
    });
  assert.match(guide({}), /A big task/);
  assert.match(guide({ plan: true }), /Plan mode is on[\s\S]*genyxo-plan/);
  assert.match(guide({ offered: ["One", "Two"] }), / {2}2\. Two[\s\S]*"done"/);
  assert.doesNotMatch(guide({ goal: "Ship" }), /genyxo-plan/);
});
