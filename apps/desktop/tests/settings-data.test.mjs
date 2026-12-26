import assert from "node:assert/strict";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const server = await createServer({
  root: fileURLToPath(new URL("..", import.meta.url)),
  configFile: false,
  resolve: {
    alias: {
      "@": fileURLToPath(
        new URL("../../web/src/fsd", import.meta.url),
      ).replaceAll("\\", "/"),
    },
  },
  appType: "custom",
  logLevel: "error",
  optimizeDeps: { noDiscovery: true },
  server: { middlewareMode: true, hmr: false, watch: null },
});
after(() => server.close());
const load = (name) => server.ssrLoadModule(`/src/workspace/${name}.ts`);
const sites = await load("settings/site-list");
const keys = await load("settings/keys-data");
const moving = await load("settings/transfer-data");
const usage = await load("settings/usage-data");
const files = await load("settings/export-data");
const own = await load("own-settings");
const time = await load("time-log");
const { DEFAULT_INTERACTIONS } = await server.ssrLoadModule(
  "@/shared/lib/interaction-settings.ts",
);
const shelf = (rows) => {
  const list = Object.entries(rows);
  return {
    length: list.length,
    key: (index) => list[index][0],
    getItem: (key) => rows[key] ?? null,
  };
};

test("site addresses are cleaned and wrong ones are refused", () => {
  assert.equal(sites.siteHost(" https://www.GitHub.com/a?b=1 "), "github.com");
  for (const wrong of ["", "localhost", "not a site", "ftp://x", "a..b"])
    assert.equal(sites.siteHost(wrong), null, wrong);
  assert.deepEqual(sites.readHosts("a.com, www.a.com\nb.org;nope"), [
    "a.com",
    "b.org",
  ]);
});

test("shortcuts keep several keys, find conflicts and survive a file", () => {
  const all = DEFAULT_INTERACTIONS.shortcuts;
  const [first, second] = Object.keys(all).filter((id) => all[id].enabled);
  const changed = {
    ...all,
    [first]: keys.toShortcut(first, ["Ctrl+Alt+Y", "Ctrl+Alt+Y", "F9"], true),
  };
  assert.equal(keys.isUsual(first, all[first]), true);
  assert.equal(keys.isUsual(first, changed[first]), false);
  assert.equal(keys.conflictWith(changed, second, "F9"), first);
  assert.equal(keys.conflictWith(changed, first, "F9"), null);
  assert.equal(keys.toShortcut(first, [], true).enabled, false);
  assert.deepEqual(
    keys.unpackKeys(keys.packKeys(changed))[first],
    changed[first],
  );
  assert.throws(() => keys.unpackKeys('{"kind":"other"}'));
});

test("the settings file has no secrets and drops foreign keys", () => {
  const source = moving.packSettings(
    {
      appearance: {},
      lang: "uk",
      theme: {},
      own: { ...own.ownDefaults, lowCredits: 25 },
      interactions: DEFAULT_INTERACTIONS,
      desktop: {
        prefs: { downloads: "C:\\Users\\me", words: ["secret phrase"] },
        autostart: true,
      },
    },
    shelf({
      "genyxo.desktop.list.files.v1": '{"sort":"size"}',
      "genyxo.desktop.token": "secret token",
      "genyxo.desktop.draft": "secret draft",
    }),
  );
  assert.doesNotMatch(source, /secret|Users/);
  const moved = moving.unpackSettings(source);
  assert.equal(moved.lang, "uk");
  assert.equal(moved.own.lowCredits, 25);
  assert.deepEqual(moved.kept, {
    "genyxo.desktop.list.files.v1": '{"sort":"size"}',
  });
  const forged = JSON.parse(source);
  forged.kept["genyxo.desktop.token"] = "x";
  assert.equal(
    "genyxo.desktop.token" in
      moving.unpackSettings(JSON.stringify(forged)).kept,
    false,
  );
  assert.throws(() => moving.unpackSettings("{}"));
});

test("the forecast needs three days and some spending", () => {
  const day = (credits) => ({ credits });
  assert.equal(usage.forecast([day(5), day(5)], 100), null);
  assert.equal(usage.forecast([day(0), day(0), day(0)], 100), null);
  assert.equal(usage.forecast([day(5), day(10), day(15)], 100), 10);
});

test("quiet hours over midnight belong to the day they began", () => {
  const friday = [{ id: "a", start: "22:00", end: "08:00", days: 1 << 5 }];
  const at = (day, hour) => new Date(2026, 11, day, hour);
  assert.equal(own.withinSpans(friday, at(25, 23)), true);
  assert.equal(own.withinSpans(friday, at(26, 7)), true);
  assert.equal(own.withinSpans(friday, at(26, 23)), false);
  assert.equal(own.withinSpans(friday, at(25, 7)), false);
  assert.equal(own.withinSpans(friday, at(26, 8)), false);
});

test("the theme schedule works in both directions", () => {
  const at = (hour) => new Date(2026, 11, 25, hour);
  const usual = { light: "08:00", dark: "20:00" };
  assert.equal(own.scheduledTone(usual, at(12)), "light");
  assert.equal(own.scheduledTone(usual, at(21)), "dark");
  const night = { light: "20:00", dark: "08:00" };
  assert.equal(own.scheduledTone(night, at(23)), "light");
  assert.equal(own.scheduledTone(night, at(12)), "dark");
});

test("broken saved settings and time fall back to usual values", () => {
  assert.deepEqual(own.readOwn(null), own.ownDefaults);
  assert.equal(own.cleanPrefix(" ../my team//x "), "my-teamx");
  assert.deepEqual(time.readTimeLog("{broken").days, {});
  assert.deepEqual(
    time.readTimeLog(
      '{"days":{"2026-12-24":{"seconds":999999,"breaks":-1},"bad":{}}}',
    ).days,
    { "2026-12-24": { seconds: 86_400, breaks: 0 } },
  );
  assert.deepEqual(time.daysBetween("2026-12-30", "2027-01-01"), [
    "2026-12-30",
    "2026-12-31",
    "2027-01-01",
  ]);
});

test("the text export keeps the order of a chat", () => {
  const text = files.render(
    {
      chats: [{ id: 1, title: "Trip" }],
      messages: [
        { conversationId: 1, sender: "user", content: "Where?\nWhen?" },
        { conversationId: 1, sender: "bot", content: "Lviv" },
      ],
    },
    "md",
  );
  assert.match(text, /## Trip\n\n> Where\?\n> When\?\n\nLviv/);
});
