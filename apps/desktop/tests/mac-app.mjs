import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { serve } from "./mac-server.mjs";

const [app, manifest, archive, shots] = process.argv.slice(2);
const NAME = "Genyxo";
const BUNDLE = "com.genyxo.desktop";
const NEXT = "9.9.9";
assert.equal(process.platform, "darwin");
assert.ok(process.env.CI, "This script changes settings of a throwaway Mac");
mkdirSync(shots, { recursive: true });

const run = (tool, ...args) =>
  execFileSync(tool, args, { encoding: "utf8", timeout: 60_000 }).trim();
const script = (...lines) =>
  run("osascript", ...lines.flatMap((line) => ["-e", line]));
const events = (line) => script(`tell application "System Events" to ${line}`);
const jxa = (source) => run("osascript", "-l", "JavaScript", "-e", source);
const press = (key, held = "") =>
  events(
    `${typeof key === "number" ? "key code" : "keystroke"} ${JSON.stringify(key)}${held && ` using {${held}}`}`,
  );
const shot = (name) =>
  spawnSync("screencapture", ["-x", path.join(shots, `mac-app-${name}.png`)]);
const pid = () =>
  spawnSync("pgrep", ["-f", `${app}/Contents/MacOS`], {
    encoding: "utf8",
  }).stdout.trim();
const version = () =>
  run(
    "/usr/libexec/PlistBuddy",
    "-c",
    "Print CFBundleShortVersionString",
    `${app}/Contents/Info.plist`,
  );
async function until(what, check, patience = 30_000) {
  const end = Date.now() + patience;
  let last;
  while (Date.now() < end) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      last = error;
    }
    await sleep(400);
  }
  if (last)
    writeFileSync(
      path.join(shots, `failed-${what.replaceAll(/\W+/g, "-")}.txt`),
      String(last.stderr ?? last),
    );
  shot(`failed-${what.replaceAll(/\W+/g, "-")}`);
  throw new Error(`Never happened: ${what}`, { cause: last });
}
const windows = () =>
  JSON.parse(
    jxa(`ObjC.import("CoreGraphics");
      const list = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionOnScreenOnly, 0)));
      JSON.stringify(list.filter((item) => item.kCGWindowOwnerName === ${JSON.stringify(NAME)}).map((item) => ({ layer: item.kCGWindowLayer, ...item.kCGWindowBounds })))`),
  );
const plain = () => windows().filter((item) => item.layer === 0);
const floating = () =>
  windows().filter((item) => item.layer > 0 && item.Height > 60);
const choose = (label, role = "") =>
  jxa(`const process = Application("System Events").processes.byName(${JSON.stringify(NAME)});
    const wanted = ${JSON.stringify(label)};
    const role = ${JSON.stringify(role)};
    const all = Array.from({ length: process.windows.length }, (_, index) => process.windows.at(index));
    const queue = [...all];
    let found = null;
    let missed = 0;
    for (let left = 6000; queue.length && left && !found; left -= 1) {
      const item = queue.shift();
      try {
        const names = [item.name(), item.description(), item.title()];
        if (names.includes(wanted) && (!role || item.role() === role) && item.role() !== "AXStaticText") found = item;
        else queue.push(...item.uiElements());
      } catch { missed += 1; }
    }
    if (!found) {
      const seen = [];
      const walk = (item, depth) => {
        if (seen.length > 400) return;
        try {
          seen.push("  ".repeat(depth) + [item.role(), item.name(), item.description()].join("|"));
          for (const child of item.uiElements()) walk(child, depth + 1);
        } catch (error) { seen.push("! " + error); }
      };
      all.forEach((item) => walk(item, 0));
      throw new Error("No " + wanted + ", missed " + missed + "\\n" + seen.join("\\n"));
    }
    found.actions.byName("AXPress").perform();
    "pressed"`);
const passed = (name) => console.log(`ok ${name}`);

const server = await serve({ manifest, archive });
const support = path.join(homedir(), "Library/Application Support", BUNDLE);
mkdirSync(support, { recursive: true });
writeFileSync(
  path.join(support, "desktop-settings.json"),
  JSON.stringify({ tray: true, quick: true, awake: "always" }),
);
const first = version();
assert.notEqual(first, NEXT);

run("open", app);
await until("the first window", () => plain().length === 1);
await sleep(4_000);
shot("sign-in");
await until("the sign-in button", () => choose("Sign in"), 60_000);
await until("the sign-in", () => server.seen.signIns === 1, 90_000);
await until("the signed-in window", () =>
  server.seen.calls.includes("models-list"),
);
await sleep(4_000);
shot("home");
passed("signing in through the browser");

script(`tell application id "${BUNDLE}" to quit`);
await until("the first quit", () => !pid());
const before = server.seen.sessions;
run("open", app);
await until("the remembered sign-in", () => server.seen.sessions > before);
await until("the main window", () => plain().length === 1);
await sleep(3_000);
passed("the sign-in is kept in the keychain");
assert.ok(pid());
await until("caffeinate", () => run("pgrep", "-f", "caffeinate -i -w"));
passed("the computer stays awake");

press("Hello from a Mac");
press(36);
const turn = await until("the first message", () => server.seen.turns[0]);
assert.equal(turn.message, "Hello from a Mac");
await sleep(2_500);
shot("chat");
passed("a chat answers");

press("k", "command down");
await sleep(1_200);
shot("palette");
press(53);
await sleep(600);
press(",", "command down");
await sleep(1_500);
await until("the pet page", () => choose("Pet"));
await sleep(900);
await until("the pet switch", () => choose("Show the pet"));
await until("the pet window", () => floating().length > 0);
await sleep(3_000);
shot("pet");
passed("the pet lives above the windows");
await until("the pet switch again", () => choose("Show the pet"));
await until("the pet leaving", () => floating().length === 0);
press(53);
await sleep(800);

script('tell application "Finder" to activate');
await sleep(1_000);
press(49, "option down");
await until("the quick window", () => floating().length > 0);
await sleep(900);
shot("quick");
press("Quick question");
press(36);
const quick = await until("the quick question", () => server.seen.turns[1]);
assert.equal(quick.message, "Quick question");
await sleep(2_000);
shot("quick-answer");
passed("the quick window opens over another program");

events(`set frontmost of process "${NAME}" to true`);
await sleep(600);
press("w", "command down");
await until("the hidden window", () => plain().length === 0);
assert.ok(pid());
run("open", app);
await until("the window after Dock", () => plain().length === 1);
passed("closing hides the window and the Dock brings it back");

await sleep(1_000);
await until("the Code page", () => choose("Code"));
await sleep(2_000);
shot("code");

const old = pid();
await until("an update", () => choose("Update Available"), 60_000);
await until("a loaded update", () => choose("Restart to Update"), 90_000);
await until(
  "the new version",
  () => version() === NEXT && pid() && pid() !== old,
  90_000,
);
await until("the window after the update", () => plain().length === 1);
await sleep(5_000);
shot("updated");
run("codesign", "--verify", "--deep", "--strict", app);
passed(`${first} updated itself to ${NEXT}`);

script(
  `with timeout of 15 seconds`,
  `tell application id "${BUNDLE}" to quit`,
  "end timeout",
);
await until("quitting", () => !pid());
passed("quitting ends the program");
server.close();
console.log("PASS");
