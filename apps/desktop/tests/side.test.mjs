import assert from "node:assert/strict";
import { test } from "node:test";
import { BrowserStore } from "../src/workspace/browser-store.ts";
import { PAGES, readSides, SideStore } from "../src/workspace/side-store.ts";
import { newTerminal, showTab } from "../src/workspace/side-tabs.ts";

const disk = () => {
  let raw = null;
  return { load: () => raw, save: (next) => (raw = next), roomy: () => true };
};
function setup(work, ids = {}, browser = true) {
  const sides = new SideStore(work, "right");
  const pages = new Map();
  const ended = [];
  let serial = 0;
  sides.idOf = (chat) => ids[chat] ?? null;
  sides.handle("browser", {
    pack: ({ id }) =>
      pages.get(id) ? { kind: "browser", url: pages.get(id) } : null,
    unpack: ({ url }) => {
      if (!browser) return null;
      serial += 1;
      pages.set(`browser:${serial}`, url);
      return { id: `browser:${serial}`, kind: "browser" };
    },
    end: ({ id }) => ended.push(id),
  });
  const visit = (chat, url) => {
    serial += 1;
    const id = `browser:${serial}`;
    pages.set(id, url);
    sides.reveal(chat, { id, kind: "browser" });
    return id;
  };
  return { sides, pages, ended, ids, visit };
}
const urls = ({ sides, pages }, chat) =>
  sides.at(chat).tabs.map(({ id }) => pages.get(id));

test("every chat has its own panel and an untouched chat keeps it closed", () => {
  const it = setup(disk(), { a: 1, b: 2 });
  it.sides.enter("a");
  it.visit("a", "https://a.com");
  assert.equal(it.sides.at("a").open, true);
  it.sides.enter("b");
  assert.deepEqual([it.sides.at("b").open, it.sides.at("b").tabs], [false, []]);
  assert.equal(it.sides.at(null).open, false);
  it.sides.enter("a");
  assert.deepEqual(urls(it, "a"), ["https://a.com"]);
  assert.equal(it.sides.at("a").open, true);
});

test("an empty panel left open is closed on return", () => {
  const { sides } = setup(disk(), { a: 1, b: 2 });
  sides.enter("a");
  sides.change("a", (side) => ({ ...side, open: true }));
  assert.equal(sides.at("a").open, true);
  sides.enter("b");
  sides.enter("a");
  assert.equal(sides.at("a").open, false);
});

test("a page opened by the agent lands in its own chat", () => {
  const it = setup(disk(), { a: 1, b: 2 });
  it.sides.enter("b");
  const tab = it.visit("a", "https://a.com");
  assert.equal(it.sides.at("b").open, false);
  assert.equal(it.sides.home(tab), "a");
  assert.deepEqual(
    it.sides.resting("b").map((item) => item.tab.id),
    [tab],
  );
  it.sides.beside(tab, { id: "browser:9", kind: "browser" });
  assert.equal(it.sides.at("a").active, "browser:9");
  assert.equal(it.sides.at("b").tabs.length, 0);
});

test("a page of the side chat opens in the panel that holds this chat", () => {
  const it = setup(disk(), { a: 1 });
  it.sides.enter("a");
  it.sides.change("a", (side) =>
    showTab(side, { id: "chat", kind: "chat", chat: "side-1" }),
  );
  it.visit("side-1", "https://a.com");
  assert.equal(it.sides.at("a").tabs.length, 2);
  assert.equal(it.sides.at("side-1").tabs.length, 0);
});

test("panels come back after a restart, a draft is kept once it is a chat", () => {
  const work = disk();
  const first = setup(work, { a: 1 });
  first.sides.enter("a");
  first.visit("a", "https://a.com");
  first.visit("a", "https://b.com");
  first.sides.show("browser:1");
  first.visit("draft", "https://d.com");
  first.sides.write();
  assert.deepEqual([...readSides(work.load()).keys()], [1]);
  first.ids.draft = 7;
  first.sides.settle();
  first.sides.write();

  const next = setup(work, { c1: 1, c7: 7, fresh: null });
  next.sides.enter("fresh");
  assert.equal(next.sides.at("fresh").open, false);
  next.sides.enter("c1");
  assert.deepEqual(urls(next, "c1"), ["https://a.com", "https://b.com"]);
  assert.equal(next.pages.get(next.sides.at("c1").active), "https://a.com");
  next.sides.enter("c7");
  assert.deepEqual(urls(next, "c7"), ["https://d.com"]);
});

test("two windows do not lose each other's panels or tabs", () => {
  const work = disk();
  const main = setup(work, { a: 1, b: 2 });
  const code = setup(work, { a: 1, b: 2 }, false);
  main.visit("a", "https://a.com");
  main.sides.write();
  code.sides.enter("a");
  code.sides.change("a", (side) =>
    showTab(side, { id: "tasks", kind: "tasks" }),
  );
  code.sides.change("b", (side) =>
    showTab(side, { id: "tasks", kind: "tasks" }),
  );
  code.sides.write();
  const saved = readSides(work.load());
  assert.deepEqual(
    saved.get(1).tabs.map(({ kind }) => kind),
    ["tasks", "browser"],
  );
  assert.equal(saved.get(2).tabs.length, 1);
});

test("a deleted chat takes its tabs and its record away", () => {
  const work = disk();
  const it = setup(work, { a: 1, b: 2 });
  const tab = it.visit("a", "https://a.com");
  it.visit("b", "https://b.com");
  it.sides.write();
  it.sides.forget(1);
  assert.deepEqual(it.ended, [tab]);
  assert.deepEqual([...readSides(work.load()).keys()], [2]);
  it.sides.write();
  assert.deepEqual([...readSides(work.load()).keys()], [2]);
  it.sides.clear();
  assert.equal(it.ended.length, 2);
  assert.deepEqual([...readSides(work.load()).keys()], [2]);
});

test("closing the last tab erases the record", () => {
  const work = disk();
  const it = setup(work, { a: 1 });
  const tab = it.visit("a", "https://a.com");
  it.sides.write();
  it.sides.drop(tab);
  it.sides.write();
  assert.equal(readSides(work.load()).size, 0);
});

test("damaged records are skipped", () => {
  assert.equal(readSides("{").size, 0);
  assert.equal(readSides("[1]").size, 0);
  const raw = JSON.stringify({
    1: { open: true, active: 9, tabs: [{ kind: "evil" }, { kind: "files" }] },
    x: { tabs: [{ kind: "files" }] },
    2: { tabs: [] },
  });
  const saved = readSides(raw);
  assert.deepEqual([...saved.keys()], [1]);
  assert.equal(saved.get(1).active, 0);
});

test("an old activity tab becomes the activity pane", () => {
  const saved = readSides(
    JSON.stringify({
      1: { open: true, active: 0, tabs: [{ kind: "activity" }] },
      2: {
        open: true,
        active: 1,
        tabs: [{ kind: "activity" }, { kind: "files" }],
      },
    }),
  );
  assert.deepEqual(
    [saved.get(1).open, saved.get(1).pane, saved.get(1).tabs.length],
    [false, true, 0],
  );
  assert.deepEqual([saved.get(2).pane, saved.get(2).active], [false, 0]);
});

test("the activity pane is kept with its chat", () => {
  const work = disk();
  const { sides } = setup(work, { a: 1, b: 2 });
  sides.change("a", (side) => ({ ...side, pane: true }));
  sides.write();
  const again = setup(work, { a: 1, b: 2 }).sides;
  again.enter("a");
  assert.equal(again.at("a").pane, true);
  assert.equal(again.at("b").pane, false);
});

test("terminals of different chats never share a name", () => {
  const { sides } = setup(disk(), { a: 1, b: 2 });
  for (const chat of ["a", "b"])
    sides.change(chat, (side, room) => showTab(side, newTerminal(side, room)));
  const [one, two] = ["a", "b"].map((chat) => sides.at(chat).tabs[0].id);
  assert.notEqual(one, two);
  sides.enter("b");
  sides.drop(one);
  assert.equal(sides.at("a").tabs.length, 0);
  assert.equal(sides.at("b").tabs.length, 1);
  assert.equal(sides.home(two), "b");
  sides.change(null, (side) => ({ ...side, open: true }));
  assert.notEqual(sides.roomOf(null), sides.roomOf("b"));
  assert.equal(typeof PAGES, "string");
});

test("a page unused for long sleeps and wakes with its address", async () => {
  const log = [];
  let sounds = false;
  const store = new BrowserStore(
    {
      open: async (tab, url) => void log.push(["open", tab, url]),
      close: async () => {},
      place: async () => {},
      go: async () => {},
      rest: async (tab) => {
        if (!sounds) log.push(["rest", tab]);
        return !sounds;
      },
    },
    { visit: () => {}, icon: () => {}, keep: () => "always" },
  );
  const hour = 3_600_000;
  const saved = store.newId({ url: "https://a.com/", title: "A" });
  assert.equal(store.get(saved).live, false);
  await store.wake(saved);
  assert.deepEqual(log, [["open", saved, "https://a.com/"]]);
  store.receive({
    tab: saved,
    kind: "page",
    page: { url: "https://a.com/", title: "A", loading: false },
  });
  await store.rest();
  assert.equal(store.get(saved).live, true);
  await store.hold([saved]);
  await store.rest(Date.now() + hour);
  assert.equal(store.get(saved).live, true);
  await store.hold([]);
  sounds = true;
  await store.rest(Date.now() + hour);
  assert.equal(store.get(saved).live, true);
  sounds = false;
  await store.rest(Date.now() + hour);
  assert.equal(store.get(saved).live, false);
  assert.equal(store.get(saved).title, "A");
  await store.wake(saved);
  assert.deepEqual(log.at(-1), ["open", saved, "https://a.com/"]);
});
