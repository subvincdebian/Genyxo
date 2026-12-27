import assert from "node:assert/strict";
import test from "node:test";
import { Handoff } from "../../web/src/fsd/shared/lib/handoff.ts";

const sleep = (time) => new Promise((resolve) => setTimeout(resolve, time));
const blank = { text: "", files: [] };

function world() {
  const rows = new Map();
  let clock = Date.now();
  let chat = null;
  const server = {
    down: false,
    saves: [],
    get: async () => ({ chat, drafts: [...rows.values()] }),
    open: async (body) => {
      chat = {
        id: body.conversationId,
        title: "Trip",
        projectId: null,
        ...body,
        at: new Date().toISOString(),
      };
    },
    save: async (body) => {
      if (server.down) throw new Error("offline");
      server.saves.push(body);
      const at = new Date((clock += 1000)).toISOString();
      const files = body.files ?? rows.get(body.place)?.files ?? [];
      rows.set(body.place, { ...body, files, at });
      return { at };
    },
    files: async (place) => ({ items: rows.get(place).files }),
    clear: async () => rows.clear(),
  };
  const device = (deviceId, kind, memory) => {
    const sync = new Handoff(server, { deviceId, device: kind }, 5, memory);
    sync.start();
    return sync;
  };
  return { server, rows, device };
}

const words = (text, files = []) => ({
  text,
  files: files.map(({ name }) => name),
  key: files.map(({ data }) => data).join(),
  read: async () => files,
});
async function take(sync, place, local = blank) {
  let got = null;
  await sync.pull(true);
  await sync.bring(
    place,
    () => local,
    (draft) => (got = draft),
  );
  return got;
}

test("a draft with files moves to another device and back", async () => {
  const { device } = world();
  const pc = device("a", "windows");
  const web = device("b", "browser");
  const file = {
    name: "plan.txt",
    mimeType: "text/plain",
    size: 2,
    data: "aGk=",
  };
  pc.edit("new", words("Hello", [file]));
  await sleep(30);
  const got = await take(web, "new");
  assert.equal(got.text, "Hello");
  assert.equal(got.from, "windows");
  assert.deepEqual(got.files, [file]);
  web.edit("new", words("Hello there", [file]));
  await sleep(30);
  const back = await take(pc, "new", { text: "Hello", files: ["plan.txt"] });
  assert.equal(back.text, "Hello there");
});

test("sending a message clears the draft everywhere", async () => {
  const { device } = world();
  const pc = device("a", "windows");
  const web = device("b", "browser");
  pc.edit("12", words("Hello"));
  await sleep(30);
  await take(web, "12");
  web.edit("12", words(""));
  await sleep(30);
  const got = await take(pc, "12", { text: "Hello", files: [] });
  assert.equal(got.text, "");
  assert.equal(got.from, null);
});

test("words typed here are never replaced", async () => {
  const { device } = world();
  const pc = device("a", "windows");
  const web = device("b", "browser");
  pc.edit("new", words("From the computer"));
  await sleep(30);
  assert.equal(await take(web, "new", { text: "My own", files: [] }), null);
  web.edit("new", words("Typing"));
  assert.equal(await take(web, "new"), null);
});

test("files are sent only when they change", async () => {
  const { server, device } = world();
  const pc = device("a", "windows");
  const file = { name: "a.txt", mimeType: "text/plain", size: 1, data: "YQ==" };
  pc.edit("new", words("One", [file]));
  await sleep(30);
  pc.edit("new", words("Two", [file]));
  await sleep(30);
  assert.equal(server.saves.length, 2);
  assert.equal(server.saves[0].files.length, 1);
  assert.equal("files" in server.saves[1], false);
  pc.edit("new", words("Two", [{ ...file, data: "Yg==" }]));
  await sleep(30);
  assert.equal(server.saves[2].files[0].data, "Yg==");
});

test("a draft waits while there is no connection", async () => {
  const { server, device } = world();
  const pc = device("a", "windows");
  server.down = true;
  pc.edit("new", words("Offline"));
  await sleep(90);
  assert.equal(server.saves.length, 0);
  server.down = false;
  await pc.pull(true);
  await sleep(40);
  assert.equal(server.saves.at(-1).text, "Offline");
});

test("after a reload an old draft gives way to a newer one", async () => {
  const { device, server } = world();
  let kept = null;
  const memory = { read: () => kept, write: (value) => (kept = value) };
  const file = { name: "a.txt", mimeType: "text/plain", size: 1, data: "YQ==" };
  const web = device("b", "browser", memory);
  web.edit("new", words("Old", [file]));
  await sleep(30);
  web.stop();
  const again = device("b", "browser", memory);
  again.edit("new", words("Old"));
  await sleep(30);
  assert.equal(server.saves.length, 1);
  const own = await take(again, "new", { text: "Old", files: [] });
  assert.deepEqual(own.files, [file]);
  assert.equal(own.from, null);
  again.stop();
  const pc = device("a", "windows");
  await take(pc, "new");
  pc.edit("new", words("Newer", [file]));
  await sleep(30);
  const last = device("b", "browser", memory);
  last.edit("new", words("Old"));
  const got = await take(last, "new", { text: "Old", files: [] });
  assert.equal(got.text, "Newer");
});

test("the chat open elsewhere is offered, the own one is not", async () => {
  const { device } = world();
  const pc = device("a", "windows");
  const web = device("b", "browser");
  pc.opened(12);
  await sleep(5);
  await pc.pull(true);
  await web.pull(true);
  assert.equal(pc.chat, null);
  assert.equal(web.chat.id, 12);
  assert.equal(web.chat.device, "windows");
});

test("nothing leaves the device when it is turned off", async () => {
  const { server, rows, device } = world();
  const pc = device("a", "windows");
  pc.edit("new", words("Hello"));
  await sleep(30);
  await pc.forget();
  assert.equal(rows.size, 0);
  pc.edit("new", words("Secret"));
  pc.opened(5);
  await sleep(30);
  assert.equal(server.saves.length, 1);
});
