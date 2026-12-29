import assert from "node:assert/strict";
import test from "node:test";
import {
  freshWelcome,
  instructionsOf,
  pickExamples,
  readWelcome,
} from "../src/workspace/welcome-answers.ts";

const all = {
  writing: ["w1", "w2"],
  work: ["t1"],
  code: ["c1"],
  study: ["s1"],
  images: ["i1"],
};
test("examples follow the answer and stay mixed after a skip", () => {
  assert.deepEqual(pickExamples(all, "writing"), ["w1", "w2"]);
  assert.deepEqual(pickExamples(all, null), ["w1", "t1", "s1"]);
});
test("a damaged record starts the questions again", () => {
  for (const raw of [null, "{", "7", '{"step":"later","topic":"games"}'])
    assert.deepEqual(readWelcome(raw), freshWelcome);
  assert.deepEqual(readWelcome('{"step":"examples","topic":"code"}'), {
    step: "examples",
    topic: "code",
  });
});
test("skipped answers leave no empty lines in the instructions", () => {
  assert.equal(instructionsOf(["", " Коротко. ", ""]), "Коротко.");
  assert.equal(instructionsOf(["", ""]), "");
});
