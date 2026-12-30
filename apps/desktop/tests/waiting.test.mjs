import assert from "node:assert/strict";
import test from "node:test";
import { waitingText } from "../src/workspace/waiting-text.ts";

const en = (text) => text;
const line = (patch) =>
  waitingText(
    {
      step: "Generating response",
      thought: "",
      model: "Gemini 3.5 Flash",
      seconds: 0,
      ...patch,
    },
    en,
  );

test("the wait is described, never a bare Thinking", () => {
  assert.equal(line({}), "Reading your message");
  assert.equal(line({ seconds: 3 }), "Asking Gemini 3.5 Flash");
  assert.equal(line({ seconds: 9 }), "Gemini 3.5 Flash is thinking it over");
  assert.equal(
    line({ seconds: 40 }),
    "Taking longer than usual, still working",
  );
  assert.equal(line({ seconds: 5, model: null }), "Reading your message");
});

test("the model's own thought and a handover come first", () => {
  assert.equal(
    line({
      thought: "**Plan**\nText\n**Comparing options**\nMore",
      seconds: 40,
    }),
    "Comparing options",
  );
  const step = "Gemini 3.5 Flash did not answer, asking GPT-OSS 120B";
  assert.equal(line({ step, thought: "**Plan**", seconds: 40 }), step);
  assert.equal(
    waitingText({ step, thought: "", model: null, seconds: 1 }, (_, ru) => ru),
    "Gemini 3.5 Flash не отвечает, спрашиваю GPT-OSS 120B",
  );
});
