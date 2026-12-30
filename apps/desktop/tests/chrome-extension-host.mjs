import { appendFileSync, readFileSync } from "node:fs";

const { GENYXO_LOG: log, GENYXO_BUILD: build } = process.env;
const note = (entry) => appendFileSync(log, `${JSON.stringify(entry)}\n`);
const waits = new Map();
let serial = 0;
let browser = "";

function send(value) {
  const body = Buffer.from(JSON.stringify(value));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(body.length);
  process.stdout.write(Buffer.concat([size, body]));
}
const numberOf = (tab) => Number(tab.split("-").at(-1));
const ask = (what, tab, input = null) =>
  new Promise((resolve, reject) => {
    serial += 1;
    waits.set(serial, { resolve, reject, what, input });
    send({ kind: "ask", id: serial, do: what, tab, input });
  });
const page = (tab, name, input) => ask("page", tab, { name, input });

const step = (value) =>
  `\n\n\`\`\`genyxo-browser\n${JSON.stringify(value)}\n\`\`\``;
const replies = (turn) => {
  const results = turn.files?.find(({ name }) => name.includes("results"));
  const text = results
    ? Buffer.from(results.data, "base64").toString("utf8")
    : "";
  if (/fill the form/i.test(turn.message)) {
    return `Filling the form.${step({ tool: "type", item: 1, text: "Anna", note: "Name" })}${step({ tool: "click", item: 2, note: "Save" })}`;
  }
  if (turn.message === "Continue.")
    return /Saved for Anna/.test(text)
      ? "Done. The page says **Saved for Anna**."
      : `It did not work: ${text.slice(0, 1500)}`;
  if (/open the second/i.test(turn.message))
    return `Opening.${step({ tool: "open", url: `${process.env.GENYXO_SITE}/second`, new: true, note: "Second page" })}`;
  return `Read it. ${"Слово ".repeat(12)}`;
};

async function act(tab, action) {
  const id = numberOf(tab);
  if (action.tool === "open") {
    await ask("load", id, { url: action.url });
    return { state: "done", note: "" };
  }
  const real = await ask("ready", id);
  const facts = await page(id, "aim", { item: action.item, note: "" });
  const steps = [
    ["mousePressed", 1],
    ["mouseReleased", 0],
  ].map(([type, buttons]) => [
    "Input.dispatchMouseEvent",
    { type, x: facts.x, y: facts.y, button: "left", buttons, clickCount: 1 },
  ]);
  await page(id, "tap", { real: true, double: false });
  await ask("strike", id, steps);
  if (action.tool === "type") {
    await page(id, "ready", { item: action.item, add: false, clear: true });
    await ask("strike", id, [["Input.insertText", { text: action.text }]]);
  }
  note({ kind: "acted", tool: action.tool, real, facts });
  return { state: "done", note: "" };
}

const calls = {
  desktop_account_status: () => ({
    state: "signed-in",
    canSignIn: true,
    workspace: true,
    verificationCode: null,
    notice: null,
  }),
  desktop_workspace_call: ({ operation, input }) => {
    if (operation === "models-list")
      return JSON.parse(readFileSync(process.env.GENYXO_MODELS, "utf8"));
    if (operation === "conversations-list") {
      if (
        Object.keys(input).some(
          (name) => !["search", "archived", "offset"].includes(name),
        )
      )
        throw { code: "invalid" };
      return {
        items: [
          {
            id: 41,
            title: "Trip to Lviv",
            lastActivityAt: new Date(Date.now() - 7_200_000).toISOString(),
          },
        ],
        hasMore: false,
      };
    }
    if (operation === "conversations-messages")
      return {
        items: [
          { id: 1, sender: "user", content: "Where to go?" },
          { id: 2, sender: "assistant", content: "Start at Rynok Square." },
        ],
        hasMore: false,
      };
    note({ kind: "operation", operation, input });
    return {};
  },
  desktop_workspace_stream: ({ turn }, panel) => {
    note({
      kind: "turn",
      message: turn.message,
      conversationId: turn.conversationId ?? null,
      files: (turn.files ?? []).map(({ name, data }) => ({
        name,
        text: Buffer.from(data, "base64").toString("utf8").slice(0, 6_000),
      })),
    });
    const event = (value) =>
      send({
        kind: "event",
        to: panel,
        name: "desktop:workspace-chat",
        payload: { clientRequestId: turn.clientRequestId, event: value },
      });
    const token = replies(turn);
    setTimeout(() => event({ conversationId: 77, status: "conversation" }), 20);
    setTimeout(() => event({ token }), 60);
    setTimeout(
      () => event({ status: "done", conversationId: 77, messageId: 9 }),
      120,
    );
    return null;
  },
  desktop_workspace_stop: () => null,
  desktop_browser_place: async ({ busy }) => {
    note({ kind: "place", busy });
    await ask("hold", null, { tabs: busy.map(numberOf) });
    return null;
  },
  desktop_browser_look: ({ tab, from }) => page(numberOf(tab), "look", { from }),
  desktop_browser_act: ({ tab, act: action }) => act(tab, action),
  desktop_show: () => {
    note({ kind: "shown" });
    return null;
  },
};

async function take(message) {
  if (message.browser) {
    browser = message.browser;
    note({ kind: "hello", browser, name: message.name });
    send({ kind: "welcome", build, version: "0.0.0" });
    return;
  }
  if (message.kind === "answer") {
    const wait = waits.get(message.id);
    waits.delete(message.id);
    if (message.ok) wait?.resolve(message.value);
    else {
      note({ kind: "refused", why: message.value, what: wait?.what, input: wait?.input });
      wait?.reject(message.value);
    }
    return;
  }
  if (message.kind === "event") return note(message);
  if (message.kind !== "call") return note(message);
  const { id, name, input, panel } = message;
  try {
    const value = await calls[name](input, panel);
    send({ kind: "reply", id, ok: true, value: value ?? null });
  } catch (error) {
    note({ kind: "error", name, error: String(error) });
    send({
      kind: "reply",
      id,
      ok: false,
      value: typeof error === "string" ? error : "failed",
    });
  }
}

let rest = Buffer.alloc(0);
process.stdin.on("data", (chunk) => {
  rest = Buffer.concat([rest, chunk]);
  while (rest.length >= 4) {
    const size = rest.readUInt32LE(0);
    if (rest.length < 4 + size) return;
    const body = rest.subarray(4, 4 + size);
    rest = rest.subarray(4 + size);
    void take(JSON.parse(body.toString("utf8")));
  }
});
process.stdin.on("end", () => process.exit(0));
send({ kind: "here" });
