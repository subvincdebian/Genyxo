import assert from "node:assert/strict";
import test from "node:test";
import {
  programName,
  readNotes,
  taughtSteps,
} from "../src/workspace/pet/recording.ts";
import { MAX_TAUGHT, planSteps } from "../src/workspace/pet/control.ts";
import { readSavedTasks } from "../src/workspace/pet/saved-tasks.ts";

const english = (en) => en;

test("recorded notes become steps a person can read", () => {
  const notes = readNotes([
    { what: "app", name: "chrome.exe" },
    { what: "click", kind: "link", name: "Tickets", right: true },
    { what: "click", kind: "", name: "" },
    { what: "fill", name: "Password", value: "", private: true },
    { what: "fill", name: "", value: "{name} $&", private: false },
    { what: "unknown", name: "x" },
    null,
  ]);
  assert.deepEqual(taughtSteps(notes, english), [
    "Open Chrome",
    "Right-click “Tickets”",
    "Click an element without a name: describe it here",
    "Wait until I fill in “Password” myself",
    "Write “{name} $&”",
  ]);
});

test("program names look like names", () => {
  assert.equal(programName("EXCEL.EXE"), "Excel");
  assert.equal(programName("WINWORD.EXE"), "Word");
  assert.equal(programName("Telegram.exe"), "Telegram");
  assert.equal(programName("Google Chrome"), "Google Chrome");
});

test("a taught task keeps more steps than a plan", () => {
  const lines = Array.from({ length: 40 }, (_, index) => `Step ${index}`);
  assert.equal(planSteps(lines).length, 8);
  assert.equal(planSteps(lines, MAX_TAUGHT).length, 30);
  const [task] = readSavedTasks(
    JSON.stringify([{ id: "a", message: "Report", plan: lines, taught: true }]),
  );
  assert.equal(task.taught, true);
  assert.equal(task.plan.length, 40);
});
