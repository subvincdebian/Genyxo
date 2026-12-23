import test from "node:test";
import assert from "node:assert/strict";
import {
  applyEvent,
  buildRequest,
  canStop,
  canSubmit,
  initialTurn,
  readAccount,
  readCatalog,
  readEvent,
  readHistory,
  readTranscript,
  validPrompt,
} from "../src/native-workspace/contracts.ts";

const model = {
  id: "local/text",
  label: "Example",
  creditCost: 0,
  reasoningLevels: [],
};
const account = {
  state: "signed-in",
  canSignIn: false,
  canReadCatalog: true,
  canReadHistory: true,
  canChat: true,
  canStop: false,
  canOpenWeb: false,
};
const catalog = {
  version: 1,
  models: [model],
  capabilities: { stream: true, stop: false },
};
const id = "aabbcc00-0202-4d4d-9e5e-0123456789ab";
const send = buildRequest("Hello", model, id);
test("native account and model availability fail closed: no web fallback, no paid sends", () => {
  assert.deepEqual(readAccount(account), account);
  assert.equal(readAccount({ ...account, canOpenWeb: true }), null);
  assert.equal(readAccount({ ...account, state: "signed-out" }), null);
  assert.equal(
    readAccount({ ...account, accessToken: "looks-like-a-secret" }),
    null,
  );
  assert.deepEqual(readCatalog(catalog), catalog);
  assert(!canSubmit({ ...account, canChat: false }, catalog));
  assert(canSubmit(account, catalog));
  assert(!canStop(account, catalog));
  assert.equal(
    readCatalog({ ...catalog, capabilities: { stream: false, stop: true } }),
    null,
  );
  assert.equal(buildRequest("Hello", { ...model, creditCost: 1 }, id), null);
  assert.equal(send.maxCreditCost, 0);
  assert(validPrompt("test"));
  assert(!validPrompt("  "));
  assert(!validPrompt("🙂".repeat(1025)));
});
test("recent summaries are bounded, sorted and cannot carry untrusted extra fields", () => {
  const a = {
    publicId: "00000000-0000-0000-0000-000000000001",
    title: "First",
    lastActivityAt: "2026-12-22T08:00:00.000Z",
  };
  const b = {
    publicId: "00000000-0000-0000-0000-000000000002",
    title: "Latest",
    lastActivityAt: "2026-12-23T08:00:00.000Z",
  };
  assert.deepEqual(
    readHistory({ version: 1, conversations: [a, b], hasMore: false })
      .conversations,
    [b, a],
  );
  for (const conversations of [
    [a, a],
    [{ ...a, token: "private" }],
    [{ ...a, lastActivityAt: "not a date" }],
    [{ ...a, title: "test\u202e" }],
    Array(26).fill(a),
  ])
    assert.equal(
      readHistory({ version: 1, conversations, hasMore: false }),
      null,
    );
});
test("personal text preview is exact, bounded, versioned and cannot switch selections", () => {
  const message = {role:"assistant", text:"\t🌤 <b>literal</b>\n", truncated:false};
  const dto = {version:1, publicId:id, messages:[message], hasEarlier:false};
  assert.deepEqual(readTranscript(dto,id), dto);
  for (const invalid of [
    {...dto, publicId: id.toUpperCase()}, {...dto, version:2}, {...dto, hidden:"no"},
    {...dto, messages:Array(26).fill(message)}, {...dto, messages:[{...message, role:"tool"}]},
    {...dto, messages:[{...message, text:"\u202eprivate"}]}, {...dto,messages:[{...message, text:"🪐".repeat(1025)}]},
    {...dto,messages:[{...message, truncated:true}]}, {...dto,messages:[{...message, attachments:[]}]},
  ]) assert.equal(readTranscript(invalid,id), null);
  assert(readTranscript({...dto,messages:[{role:"user",text:"🪐".repeat(1024),truncated:true}]},id));
});
test("sequenced native stream retains plain text, ignores stale/foreign, and does not invent a terminal status", () => {
  const zero = initialTurn(send);
  const packet = (seq, kind, extra = {}) =>
    readEvent({ clientRequestId: id, seq, kind, ...extra });
  const one = applyEvent(
    zero,
    packet(1, "conversation", { conversationId: 2 }),
  );
  const two = applyEvent(one, packet(2, "token", { text: "<b>Text</b>" }));
  assert.equal(two.answer, "<b>Text</b>");
  assert.equal(applyEvent(two, packet(2, "token", { text: "duplicate" })), two);
  assert.equal(
    applyEvent(two, {
      ...packet(3, "token", { text: "foreign" }),
      clientRequestId: "aabbcc00-0202-4d4d-9e5e-0123456789ac",
    }),
    two,
  );
  assert.equal(
    applyEvent(two, packet(4, "terminal", { status: "done" })).state,
    "unknown",
  );
  const end = applyEvent(two, packet(3, "terminal", { status: "unknown" }));
  assert.equal(end.state, "unknown");
  assert.equal(
    applyEvent(end, packet(4, "terminal", { status: "stopped" })).state,
    "unknown",
  );
  assert.equal(
    readEvent({
      clientRequestId: id,
      seq: 0,
      kind: "terminal",
      status: "done",
    }),
    null,
  );
});
