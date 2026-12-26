import assert from "node:assert/strict";
import test from "node:test";
import {
  activityParts,
  arrangeActivity,
  movePart,
  shiftPart,
} from "../src/workspace/activity-layout.ts";
import { parseReply } from "../src/workspace/code-agent.ts";
import { joinGuides } from "../src/workspace/folder-guide.ts";
import {
  MAX_NOTES,
  readFolderNotes,
  withNote,
  writeFolderNotes,
} from "../src/workspace/folder-notes.ts";
import { phoneView, readPhoneCommand } from "../src/workspace/phone-view.ts";
import { correction, qrCode, qrPath } from "../src/workspace/qr.ts";

const block = (value) =>
  `\`\`\`genyxo-action\n${JSON.stringify(value)}\n\`\`\``;

test("QR error correction matches the published example", () => {
  const data = [
    32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17,
  ];
  assert.deepEqual(
    correction(data, 10),
    [196, 35, 39, 119, 235, 215, 231, 226, 93, 23],
  );
});

const layouts = {
  1: [10, [16], []],
  2: [16, [28], [6, 18]],
  3: [26, [44], [6, 22]],
  4: [18, [32, 32], [6, 26]],
  5: [24, [43, 43], [6, 30]],
  6: [16, [27, 27, 27, 27], [6, 34]],
  7: [18, [31, 31, 31, 31], [6, 22, 38]],
  8: [22, [38, 38, 39, 39], [6, 24, 42]],
  9: [22, [36, 36, 36, 37, 37], [6, 26, 46]],
  10: [26, [43, 43, 43, 43, 44], [6, 28, 50]],
};
const formats = [
  "101010000010010",
  "101000100100101",
  "101111001111100",
  "101101101001011",
  "100010111111001",
  "100000011001110",
  "100111110010111",
  "100101010100000",
];
const inverted = [
  (r, c) => (r + c) % 2 === 0,
  (r) => r % 2 === 0,
  (r, c) => c % 3 === 0,
  (r, c) => (r + c) % 3 === 0,
  (r, c) => ((r >> 1) + Math.floor(c / 3)) % 2 === 0,
  (r, c) => (r * c) % 6 === 0,
  (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
  (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
];

function decode(grid) {
  const size = grid.length;
  const version = (size - 17) / 4;
  const [checks, blocks, centers] = layouts[version];
  const near = [0, 1, 2, 3, 4, 5, 7, 8].map((c) => [8, c]);
  const first = [...near, ...[7, 5, 4, 3, 2, 1, 0].map((r) => [r, 8])];
  const second = [
    ...[1, 2, 3, 4, 5, 6, 7].map((r) => [size - r, 8]),
    ...[8, 7, 6, 5, 4, 3, 2, 1].map((c) => [8, size - c]),
  ];
  const read = (cells) => cells.map(([r, c]) => +grid[r][c]).join("");
  assert.equal(read(first), read(second));
  const mask = formats.indexOf(read(first));
  assert.notEqual(mask, -1);
  assert.equal(grid[size - 8][8], true);
  if (version === 7) {
    let bits = "";
    for (let at = 17; at >= 0; at -= 1)
      bits += +grid[Math.floor(at / 3)][size - 11 + (at % 3)];
    assert.equal(bits, "000111110010010100");
  }
  const reserved = (r, c) =>
    r === 6 ||
    c === 6 ||
    (r < 9 && c < 9) ||
    (r < 9 && c >= size - 8) ||
    (r >= size - 8 && c < 9) ||
    (version >= 7 && r < 6 && c >= size - 11) ||
    (version >= 7 && c < 6 && r >= size - 11) ||
    centers.some((y) =>
      centers.some(
        (x) =>
          Math.abs(y - r) < 3 &&
          Math.abs(x - c) < 3 &&
          !(y === 6 && x === 6) &&
          !(y === 6 && x === size - 7) &&
          !(y === size - 7 && x === 6),
      ),
    );
  const bits = [];
  let up = true;
  for (const right of Array.from({ length: size }, (_, at) => size - 1 - at)
    .filter((c) => c !== 6)
    .filter((_, at) => at % 2 === 0)) {
    for (let at = 0; at < size; at += 1) {
      const r = up ? size - 1 - at : at;
      for (const c of [right, right - 1])
        if (!reserved(r, c)) bits.push(+(grid[r][c] !== inverted[mask](r, c)));
    }
    up = !up;
  }
  const words = [];
  for (let at = 0; at + 8 <= bits.length; at += 8)
    words.push(Number.parseInt(bits.slice(at, at + 8).join(""), 2));
  const data = blocks.map(() => []);
  const ends = blocks.map(() => []);
  let next = 0;
  for (let at = 0; at < Math.max(...blocks); at += 1)
    blocks.forEach((size, block) => {
      if (at < size) data[block].push(words[next++]);
    });
  for (let at = 0; at < checks; at += 1)
    ends.forEach((end) => end.push(words[next++]));
  data.forEach((part, block) =>
    assert.deepEqual(correction(part, checks), ends[block]),
  );
  const stream = data
    .flat()
    .map((word) => word.toString(2).padStart(8, "0"))
    .join("");
  assert.equal(stream.slice(0, 4), "0100");
  const head = version < 10 ? 12 : 20;
  const length = Number.parseInt(stream.slice(4, head), 2);
  return new TextDecoder().decode(
    Uint8Array.from({ length }, (_, at) =>
      Number.parseInt(stream.slice(head + at * 8, head + at * 8 + 8), 2),
    ),
  );
}

test("QR codes of every size read back as the same text", () => {
  const link =
    "https://genyxo.com/remote/00000000-0000-4000-8000-000000000005#abcdefghijklmnopqrstuvwxyz012345";
  assert.equal(decode(qrCode(link)), link);
  const versions = new Set();
  for (let length = 1; length <= 213; length += 4) {
    const text = "aZ9/#-"
      .repeat(40)
      .slice(length % 6)
      .slice(0, length);
    const grid = qrCode(text);
    versions.add((grid.length - 17) / 4);
    assert.equal(decode(grid), text);
  }
  assert.equal(versions.size, 10);
  assert.throws(() => qrCode("a".repeat(214)), RangeError);
  assert.match(qrPath([[true, false]]), /^M0 0h1v1h-1z$/);
});

test("sections of the panel move, survive unknown names and skip hidden ones", () => {
  const { order } = arrangeActivity({ order: ["sources", "files", "progress"], hidden: [] });
  assert.deepEqual(order[0], "sources");
  assert.ok(!order.includes("progress"));
  assert.equal(order.length, activityParts.length);
  assert.deepEqual(movePart(["place", "changes", "tasks"], "tasks", "place"), [
    "tasks",
    "place",
    "changes",
  ]);
  assert.deepEqual(movePart(["place", "changes", "tasks"], "place", null), [
    "changes",
    "tasks",
    "place",
  ]);
  assert.deepEqual(
    shiftPart(["place", "changes", "tasks"], ["place", "tasks"], "tasks", -1),
    ["tasks", "changes", "place"],
  );
  const same = ["place", "changes"];
  assert.equal(shiftPart(same, same, "place", -1), same);
});

test("folder memory drops repeats, long text and broken data", () => {
  const empty = readFolderNotes(null, "x");
  const one = withNote(empty, "  Tests run\n with npm test ");
  assert.equal(one.notes[0].text, "Tests run with npm test");
  assert.equal(withNote(one, "tests RUN with npm test"), one);
  const full = {
    ...one,
    notes: Array.from({ length: MAX_NOTES }, (_, id) => ({
      id,
      text: `note ${id}`,
    })),
  };
  assert.equal(withNote(full, "extra"), null);
  assert.deepEqual(readFolderNotes("{broken", "x"), empty);
  assert.deepEqual(
    readFolderNotes(writeFolderNotes(null, "x", { ...one, own: "Be brief" }), "x"),
    { ...one, own: "Be brief" },
  );
  const file = (path, content) => ({ path, content, digest: "0" });
  assert.equal(joinGuides([file("AGENTS.md", " ")]), "");
  assert.equal(
    joinGuides([file("AGENTS.md", "Use pnpm"), file("CLAUDE.md", "@AGENTS.md")]),
    "[AGENTS.md]\nUse pnpm",
  );
});

test("the agent can start a background command, stop it and remember", () => {
  const { actions } = parseReply(
    [
      block({ tool: "run", command: "npm run dev", background: true }),
      block({ tool: "task", id: 3, stop: true }),
      block({ tool: "remember", note: "Use pnpm" }),
    ].join("\n"),
  );
  assert.deepEqual(
    actions.map(({ tool }) => tool),
    ["run", "task", "remember"],
  );
  assert.equal(actions[0].background, true);
  assert.equal(actions[1].stop, true);
});

const project = (mode) => ({
  id: "site",
  name: "site",
  path: "C:\\site",
  trusted: true,
  mode,
  host: null,
});
const talk = (text) => ({
  key: "chat",
  active: null,
  messages: [
    { key: "u1", role: "user", text: "Check it", files: [], status: "done" },
    { key: "a1", role: "assistant", text, files: [], status: "done" },
  ],
});

test("the phone sees the chat, asks only for real decisions and never the raw protocol", () => {
  const text = `Running.\n${block({ tool: "run", command: "npm test" })}\n\`\`\`genyxo-next\n["More"]\n\`\`\``;
  const chat = talk(text);
  const open = { message: chat.messages[1], actions: parseReply(text).actions };
  const session = { project: project("ask"), extra: [], steps: {} };
  const view = phoneView(chat, session, open);
  assert.equal(view.state, "waiting");
  assert.equal(view.folder, "site");
  const [, reply] = view.messages;
  assert.equal(reply.text, "Running.");
  assert.deepEqual(
    [reply.steps[0].id, reply.steps[0].asking, reply.steps[0].detail],
    ["a1:0", true, "npm test"],
  );
  const full = phoneView(
    chat,
    { ...session, project: project("full") },
    open,
  );
  assert.equal(full.messages[1].steps[0].asking, false);
  const past = phoneView(chat, session, null);
  assert.equal(past.messages[1].steps[0].asking, false);
  assert.equal(past.state, "idle");
});

test("a long chat fits the size the server takes", () => {
  const chat = talk("");
  chat.messages = Array.from({ length: 40 }, (_, at) => ({
    key: `a${at}`,
    role: "assistant",
    text: "ы".repeat(9_000),
    files: [],
    status: "done",
  }));
  const view = phoneView(chat, undefined, null);
  const size = new TextEncoder().encode(JSON.stringify(view)).length;
  assert.ok(size <= 48_000, String(size));
  assert.equal(view.messages.at(-1).id, "a39");
});

test("commands from the phone are checked before use", () => {
  assert.equal(readPhoneCommand(null), null);
  assert.equal(readPhoneCommand({ id: "1", type: "mode", text: "full" }), null);
  assert.deepEqual(
    readPhoneCommand({ id: "1", type: "approve", step: "a1:0" }),
    { id: "1", type: "approve", text: "", step: "a1:0" },
  );
});
