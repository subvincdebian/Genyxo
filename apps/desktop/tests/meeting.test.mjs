import assert from "node:assert/strict";
import test from "node:test";
import {
  meetingDocument,
  readMeeting,
  shouldCut,
  timeText,
  transcript,
} from "../src/workspace/meeting-notes.ts";

const words = {
  title: "Meeting",
  points: "Discussed",
  decisions: "Decisions",
  tasks: "To do",
  transcript: "Transcript",
};

test("a part ends in a pause or after a minute", () => {
  assert.equal(shouldCut(39, 5), false);
  assert.equal(shouldCut(41, 0.2), false);
  assert.equal(shouldCut(41, 0.7), true);
  assert.equal(shouldCut(60, 0), true);
});

test("time reads like on a player", () => {
  assert.equal(timeText(5.9), "00:05");
  assert.equal(timeText(3_725), "1:02:05");
});

test("an unfinished meeting is read back, a broken one is not", () => {
  const saved = {
    id: "m",
    started: 1,
    seconds: 61,
    lines: [{ at: 0, text: "Hi" }, { at: 3 }],
  };
  assert.deepEqual(readMeeting(JSON.stringify(saved)).lines, [
    { at: 0, text: "Hi" },
  ]);
  assert.equal(readMeeting("{"), null);
  assert.equal(readMeeting(JSON.stringify({ ...saved, lines: [] })), null);
});

test("the document puts tasks first and keeps what was said as plain text", () => {
  const lines = [
    { at: 0, text: "# not a heading [link](x)" },
    { at: 61, text: "Bye" },
  ];
  const text = meetingDocument(
    { lines },
    {
      title: "Budget",
      summary: "We agreed.",
      points: [],
      decisions: ["Cut *costs*"],
      tasks: [
        { what: "Call Ann", who: "Tom", when: "" },
        { what: "Pay", who: "", when: "" },
      ],
    },
    words,
    "1 May",
  );
  assert.match(text, /^# Budget\n\n1 May\n\nWe agreed\./);
  assert.match(text, /## To do\n\n- \[ \] Call Ann \(Tom\)\n- \[ \] Pay\n/);
  assert.match(text, /- Cut \\\*costs\\\*/);
  assert.match(text, /\*\*00:00\*\* \\# not a heading \\\[link\\\]\(x\)/);
  assert.ok(!text.includes("Discussed"));
  assert.match(
    meetingDocument({ lines }, null, words, "1 May"),
    /^# Meeting\n\n1 May\n\n## Transcript/,
  );
  assert.equal(
    transcript(lines),
    "[00:00] # not a heading [link](x)\n[01:01] Bye",
  );
});
