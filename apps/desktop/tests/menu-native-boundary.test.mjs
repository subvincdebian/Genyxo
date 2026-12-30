import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = (name) =>
  readFileSync(new URL("../" + name, import.meta.url), "utf8");
test("both menu windows have only fixed local operations and separate scopes", () => {
  const cap = JSON.parse(
    source("src-tauri/product-capabilities/windows-menu.json"),
  );
  assert.deepEqual(cap.windows, ["main", "code-window"]);
  assert.deepEqual(cap.platforms, ["windows", "macOS"]);
  assert.equal(cap.local, true);
  assert.equal(cap.remote, undefined);
  assert.deepEqual([...cap.permissions].sort(), [
    "allow-desktop-menu-pick-folder",
    "allow-desktop-menu-window",
    "allow-desktop-window-state",
  ]);
  for (const file of [
    "src-tauri/capabilities/desktop-main.json",
    "src-tauri/product-capabilities/windows-native-account.json",
    "src-tauri/lab-capabilities/windows-native-lab.json",
  ])
    assert.deepEqual(JSON.parse(source(file)).windows, ["main"]);
  assert.match(
    source("src-tauri/src/main.rs"),
    /include_str!\("\.\.\/product-capabilities\/windows-menu\.json"\)/,
  );
});
test("the second window gets exactly the main window's fixed commands and nothing remote", () => {
  const main = JSON.parse(
    source("src-tauri/product-capabilities/windows-native-account.json"),
  );
  const second = JSON.parse(
    source("src-tauri/product-capabilities/windows-second-window.json"),
  );
  assert.deepEqual(second.windows, ["code-window"]);
  assert.deepEqual(second.platforms, ["windows", "macOS"]);
  assert.equal(second.local, true);
  assert.equal(second.remote, undefined);
  assert.deepEqual(
    [...second.permissions].sort(),
    [
      ...main.permissions.filter(
        (name) =>
          name !== "allow-desktop-quick-take" &&
          name !== "allow-desktop-face" &&
          name !== "allow-desktop-leave" &&
          !name.startsWith("allow-desktop-browser-"),
      ),
      "allow-desktop-version",
      "core:event:allow-listen",
      "core:event:allow-unlisten",
    ].sort(),
  );
  const rust = source("src-tauri/src/main.rs");
  assert.match(
    rust,
    /matches!\(window\.label\(\), "main" \| menu_window::CODE\) && packaged_origin\(window\)/,
  );
  assert.match(
    rust,
    /fn lab_main_window[^}]+window\.label\(\) == "main" && packaged_origin\(window\)/,
  );
});
test("the pet window has a short fixed list without folders, terminal or account", () => {
  const pet = JSON.parse(
    source("src-tauri/product-capabilities/windows-pet.json"),
  );
  assert.deepEqual(pet.windows, ["pet"]);
  assert.deepEqual(pet.platforms, ["windows", "macOS"]);
  assert.equal(pet.local, true);
  assert.equal(pet.remote, undefined);
  assert.deepEqual(
    pet.permissions.filter((name) =>
      /code|terminal|account|update|notify|menu/.test(name),
    ),
    [],
  );
  const rust = source("src-tauri/src/pet_window.rs");
  assert.match(rust, /window\.label\(\) == PET && packaged_origin\(window\)/);
  assert.match(rust, /on_new_window\(\|_, _\| NewWindowResponse::Deny\)/);
  assert.match(rust, /bundled_or_development_origin\(url, false\)/);
  const list = /const PET_OPERATIONS[^=]*=\s*&?\[([^\]]+)\]/.exec(
    source("src-tauri/src/native_workspace.rs"),
  )[1];
  assert.deepEqual(list.match(/"[^"]+"/g).sort(), [
    '"interactions-get"',
    '"models-list"',
    '"notifications-list"',
    '"scheduled-list"',
    '"voice-speak"',
    '"voice-transcribe"',
  ]);
});
test("computer control is allowed in a main window and used only by the pet", () => {
  const permissions = (name) =>
    JSON.parse(
      source(`src-tauri/product-capabilities/${name}.json`),
    ).permissions.filter((item) => /-hands-|-record-/.test(item));
  assert.deepEqual(permissions("windows-pet").sort(), [
    "allow-desktop-hands-act",
    "allow-desktop-hands-allowed",
    "allow-desktop-hands-begin",
    "allow-desktop-hands-calm",
    "allow-desktop-hands-clicked",
    "allow-desktop-hands-end",
    "allow-desktop-hands-hold",
    "allow-desktop-hands-look",
    "allow-desktop-hands-picture",
    "allow-desktop-record-begin",
    "allow-desktop-record-end",
    "allow-desktop-record-notes",
  ]);
  for (const name of ["windows-native-account", "windows-second-window"])
    assert.deepEqual(permissions(name).sort(), [
      "allow-desktop-hands-allow",
      "allow-desktop-hands-allowed",
      "allow-desktop-hands-only",
      "allow-desktop-hands-places",
    ]);
  assert.deepEqual(permissions("windows-quick"), []);
  const rust = source("src-tauri/src/pet_hands.rs");
  const body = (name) =>
    new RegExp(`fn desktop_hands_${name}\\([\\s\\S]*?\\n}\\n`).exec(rust)[0];
  assert.match(body("allow"), /packaged_workspace_window\(&window\)/);
  assert.match(body("allow"), /consent\(&window, text, true\)/);
  assert.match(body("begin"), /pet_page\(&window\)[\s\S]*prepare\(app\)\?/);
  assert.match(rust, /fn prepare\(app: AppHandle\)[^}]*!allowed\(&app\)/);
  const record = source("src-tauri/src/pet_record.rs");
  for (const name of ["begin", "notes", "end"])
    assert.match(
      new RegExp(`fn desktop_record_${name}\\([\\s\\S]*?\\n}\\n`).exec(record)[0],
      /!pet_page\(&window\)/,
    );
  assert.match(record, /prepare\(app\)\?/);
  for (const name of ["look", "picture", "act", "clicked"])
    assert.match(body(name), /task_window\(&window\)\?/);
  for (const name of ["places", "only"])
    assert.match(body(name), /packaged_workspace_window\(&window\)/);
  assert.match(body("act"), /if GUIDE\.load/);
  assert.match(body("clicked"), /if !GUIDE\.load/);
  assert.match(body("picture"), /mask\(&mut picture/);
  const agent = source("src/workspace/code-agent.ts");
  assert.doesNotMatch(agent, /desktop_hands|pet-task/);
});
test("the quick window only hands over a question and types dictated words", () => {
  const quick = JSON.parse(
    source("src-tauri/product-capabilities/windows-quick.json"),
  );
  assert.deepEqual(quick.windows, ["quick"]);
  assert.equal(quick.local, true);
  assert.equal(quick.remote, undefined);
  assert.deepEqual(
    quick.permissions.filter((name) => name.startsWith("allow-")).sort(),
    [
      "allow-desktop-font",
      "allow-desktop-quick-edit",
      "allow-desktop-quick-hide",
      "allow-desktop-quick-replace",
      "allow-desktop-quick-selection",
      "allow-desktop-quick-send",
      "allow-desktop-quick-state",
      "allow-desktop-quick-type",
      "allow-desktop-workspace-call",
    ],
  );
  const rust = source("src-tauri/src/quick_window.rs");
  assert.match(rust, /window\.label\(\) == QUICK && packaged_origin\(window\)/);
  assert.match(rust, /on_new_window\(\|_, _\| NewWindowResponse::Deny\)/);
  const type = rust.slice(rust.indexOf("async fn desktop_quick_type"));
  assert.ok(
    type.indexOf("secret_field()") > 0 &&
      type.indexOf("secret_field()") < type.indexOf("type_text("),
  );
  for (const system of ["windows", "macos"])
    assert.match(
      source(`src-tauri/src/${system}/keys.rs`),
      /for part in [^{]+\{\s*if !still\(\) \{\s*return "moved";/,
    );
  assert.doesNotMatch(source("src/workspace/quick/QuickApp.tsx"), /localStorage/);
});
test("pictures of the screen are never written to disk or taken without a chosen source", () => {
  const rust = source("src-tauri/src/screen_view.rs");
  for (const text of [
    rust,
    source("src-tauri/src/windows/screen.rs"),
    source("src-tauri/src/macos/screen.rs"),
  ])
    assert.doesNotMatch(text, /std::fs|File::create|fs::write/);
  assert.match(rust, /companion_window/);
});
test("native Code has a single fixed bundled URL, same navigation restrictions and no browser popups", () => {
  const rust = source("src-tauri/src/menu_window.rs");
  assert.match(rust, /WebviewUrl::App\("index\.html"\.into\(\)\)/);
  assert.match(rust, /on_new_window\(\|_, _\| NewWindowResponse::Deny\)/);
  assert.match(rust, /bundled_or_development_origin\(url, false\)/);
  assert.match(rust, /!owner\.0\.is_null\(\) && owner == foreground/);
  assert.match(rust, /owns_foreground\(owner, unsafe \{ GetForegroundWindow\(\) \}\)/);
  assert.doesNotMatch(rust, /std::process|Command::new|eval\(/);
  assert.match(
    source("src-tauri/src/menu_folder.rs"),
    /desktop_menu_pick_folder\(\s*window: WebviewWindow,?\s*\)/,
  );
});
test("manual console is one locally consented action, not access to a shell", () => {
  const main = source("src-tauri/src/main.rs");
  const permissions = JSON.parse(
    source("src-tauri/product-capabilities/windows-manual-terminal.json"),
  );
  assert.deepEqual(permissions.windows, ["main", "code-window"]);
  assert.deepEqual(permissions.platforms, ["windows", "macOS"]);
  assert.equal(permissions.local, true);
  assert.equal(permissions.remote, undefined);
  assert.deepEqual(permissions.permissions, ["allow-desktop-menu-open-terminal"]);
  assert.match(main, /#\[cfg\(menus\)\]\s+menu_terminal::desktop_menu_open_terminal/);
  assert.match(main, /#\[cfg\(menus\)\]\s+\{?\s*app\.add_capability\(include_str!\(\s*"\.\.\/product-capabilities\/windows-manual-terminal\.json"/);

  const rust = source("src-tauri/src/menu_terminal.rs");
  assert.match(rust, /desktop_menu_open_terminal\(\s*window: WebviewWindow,?\s*\)/);
  assert.match(rust, /let owner = trusted_owner\(&window\)\?/);
  const windows = source("src-tauri/src/windows/console.rs");
  assert.match(windows, /MB_OKCANCEL \| MB_DEFBUTTON2/);
  assert.match(windows, /IDCANCEL => return Ok\(false\)/);
  assert.match(windows, /None,\s+None,\s+false,\s+CREATE_NEW_CONSOLE \| CREATE_UNICODE_ENVIRONMENT/);
  const mac = source("src-tauri/src/macos/console.rs");
  assert.match(mac, /if !ask\([\s\S]+?return Ok\(false\);[\s\S]+?\.args\(\["-a", "Terminal"\]\)/);
  for (const text of [windows, mac])
    assert.match(text, /if process_is_elevated\(\)\?/);
  assert.doesNotMatch(rust, /std::env|std::process|\.output\(|\.stdin\(|\.stdout\(/);
  assert.match(source("src/menu-os.ts"), /invoke<unknown>\("desktop_menu_open_terminal"\)/);
});
test("preview move has separate local source and recipient scopes without general transfer", () => {
  const get = (side) => JSON.parse(source(`src-tauri/product-capabilities/windows-move-preview-${side}.json`));
  const main = source("src-tauri/src/main.rs");
  const start = get("source"), target = get("target");
  assert.deepEqual(start.windows, ["main"]);
  assert.deepEqual(start.permissions, ["allow-desktop-menu-move-preview"]);
  assert.deepEqual(target.windows, ["code-window"]);
  assert.deepEqual(target.permissions, ["allow-desktop-menu-receive-preview", "allow-desktop-menu-confirm-preview"]);
  for (const capability of [start, target]) {
    assert.deepEqual(capability.platforms, ["windows", "macOS"]);
    assert.equal(capability.local, true);
    assert.equal(capability.remote, undefined);
  }
  for (const command of ["move", "receive", "confirm"])
    assert.match(main, new RegExp(String.raw`#\[cfg\(menus\)\]\s+menu_preview_move::desktop_menu_${command}_preview`));
  const rust = source("src-tauri/src/menu_preview_move.rs");
  assert.match(rust, /deny_unknown_fields/);
  assert.match(rust, /window\.label\(\) != "main"/);
  assert.match(rust, /let owner = trusted_owner\(&window\)\?/);
  assert.match(rust, /window\.label\(\) != CODE/);
  assert.match(source("src-tauri/src/windows/requests.rs"), /MB_OKCANCEL \| MB_DEFBUTTON2/);
  assert.match(rust, /recv_timeout\(DEADLINE\)/);
  assert.match(rust, /preview: pending\.preview\.take\(\)\?/);
  assert.doesNotMatch(rust, /std::fs|std::process|emit_to\(|eval\(|localStorage/);
});
test("a Mac asks in a sheet where Return means Cancel, and its menu takes only known rows", () => {
  const dialogs = source("src-tauri/src/macos/dialogs.rs");
  assert.match(dialogs, /from_str\(agree\)\)\s*\.setKeyEquivalent\(&NSString::from_str\(""\)\)/);
  assert.match(dialogs, /from_str\(cancel\)\)\s*\.setKeyEquivalent\(&NSString::from_str\("\\r"\)\)/);
  assert.match(dialogs, /\.unwrap_or\(false\)/);
  const bar = source("src-tauri/src/menu_bar.rs");
  assert.match(bar, /!packaged_workspace_window\(&window\) \|\| !bar\.valid\(\)/);
  assert.doesNotMatch(bar, /std::fs|std::process|Command::new/);
});
