import test from "node:test";
import assert from "node:assert/strict";
import {
  PROMPT_BYTES,
  STREAM_BYTES,
  byteLength,
  initialTurn,
  readAuth,
  readPacket,
  reduceTurn,
  validPrompt,
} from "../src/native-lab/contract.ts";

const id = "fixture-1234";
const packet = (seq, type = "token", token = "local") =>
  readPacket({
    requestId: id,
    seq,
    type,
    ...(type === "token" ? { token } : {}),
  });

test("auth is synthetic, projects no credentials, and restricts the visible browser comparison label", () => {
  assert.equal(readAuth({ state: "signed-in", synthetic: false }), null);
  assert.deepEqual(
    readAuth({
      state: "signed-in",
      synthetic: true,
      accountId: 123,
      token: "not-rendered",
    }),
    { state: "signed-in", synthetic: true },
  );
  assert.equal(
    readAuth({
      state: "signed-in",
      synthetic: true,
      verificationCode: "AB-123",
    }),
    null,
  );
  assert.equal(
    readAuth({
      state: "awaiting-browser",
      synthetic: true,
      verificationCode: "<b/>",
    }),
    null,
  );
  assert.equal(
    readAuth({
      state: "awaiting-browser",
      synthetic: true,
      verificationCode: "AB-123",
    }).verificationCode,
    "AB-123",
  );
});

test("UI streams bounded numbered tokens; duplicate, foreign and post-terminal events cannot change text", () => {
  const base = initialTurn({ requestId: id, prompt: "Synthetic" });
  const run = reduceTurn(base, packet(1, "token", "Локально 🧪"));
  assert.equal(run.answer, "Локально 🧪");
  assert.equal(run.state, "streaming");
  assert.equal(reduceTurn(run, packet(1)), run);
  assert.equal(
    reduceTurn(run, { ...packet(2), requestId: "different-req" }),
    run,
  );
  const end = reduceTurn(run, packet(2, "done"));
  assert.equal(end.state, "done");
  assert.equal(reduceTurn(end, packet(3)), end);
  assert.equal(reduceTurn(base, packet(2)).state, "interrupted");
  assert.equal(reduceTurn(base, packet(1, "done")).state, "interrupted");
});

test("cancellation is reported only when a matching terminal packet is received", () => {
  const base = initialTurn({ requestId: id, prompt: "Synthetic" });
  const stopping = { ...base, state: "stopping" };
  const partial = reduceTurn(stopping, packet(1));
  assert.equal(partial.state, "stopping");
  assert.equal(reduceTurn(partial, packet(2, "cancelled")).state, "cancelled");
  assert.equal(reduceTurn(partial, packet(2, "error")).state, "interrupted");
});

test("reject malformed/oversized packets, cap cumulative UTF-8 output and bound prompt bytes", () => {
  assert(!validPrompt("  "));
  assert(validPrompt("ж".repeat(PROMPT_BYTES / 2)));
  assert(!validPrompt("ж".repeat(PROMPT_BYTES / 2 + 1)));
  assert.equal(byteLength("🧪"), 4);
  assert.equal(
    readPacket({ requestId: "bad", seq: 1, type: "token", token: "a" }),
    null,
  );
  assert.equal(packet(0), null);
  assert.equal(packet(1.1), null);
  assert.equal(packet(4097), null);
  assert.equal(packet(1, "token", "ж".repeat(4097)), null);
  let turn = initialTurn({ requestId: id, prompt: "Test" });
  for (let seq = 1; seq <= 8; seq++)
    turn = reduceTurn(turn, packet(seq, "token", "x".repeat(8192)));
  assert.equal(turn.bytes, STREAM_BYTES);
  turn = reduceTurn(turn, packet(9));
  assert.equal(turn.state, "interrupted");
  assert.equal(turn.bytes, STREAM_BYTES);
});
