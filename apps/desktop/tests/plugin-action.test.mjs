import assert from "node:assert/strict";
import { test } from "node:test";
import { parseReply, visibleProse } from "../src/workspace/code-agent.ts";
import {
  pluginActionId,
  readPluginAction,
} from "../src/workspace/plugin-action.ts";

const id = "6c1f6f1e-2c39-4b7e-9f8e-1d6b9b7a0c11";
const card = JSON.stringify({ id, plugin: "gmail", title: "Send email" });
const block = `\`\`\`genyxo-action\n${card}\n\`\`\``;

test("a plugin's card stays in the answer and is not run as a code action", () => {
  const reply = parseReply(`Ready.\n\n${block}\n\nConfirm it.`);
  assert.equal(reply.actions.length, 0);
  assert.match(reply.prose, /genyxo-action/);
  assert.match(visibleProse(`Ready.\n\n${block}\n\nConfirm it.`), /Confirm it/);
  const code = parseReply('```genyxo-action\n{"tool":"read","path":"a"}\n```');
  assert.equal(code.actions.length, 1);
});

test("a card needs a real id and shows only what the server says", () => {
  assert.equal(pluginActionId({ id, plugin: "gmail" }), id);
  assert.equal(pluginActionId({ id: "1", plugin: "gmail" }), null);
  assert.equal(readPluginAction({ status: "pending" }), null);
  const action = readPluginAction({
    status: "odd",
    preview: { title: "Send", fields: [{ label: "To", value: "a@b.c" }] },
    result: { url: "javascript:alert(1)" },
  });
  assert.equal(action?.status, "failed");
  assert.equal(action?.url, "");
  assert.deepEqual(action?.fields, [{ label: "To", value: "a@b.c" }]);
});
