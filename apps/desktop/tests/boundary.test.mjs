import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const cfg = JSON.parse(source('src-tauri/tauri.conf.json'));
const cap = JSON.parse(source('src-tauri/capabilities/desktop-main.json'));
const bridge = source('src/native.ts');
const nativeMain = source('src-tauri/src/main.rs');
const nativeBuild = source('src-tauri/build.rs');

test('capability is local-only, scoped to the main shell, without general purpose plugins', () => {
  assert.deepEqual(cfg.app.security.capabilities, [cap.identifier]);
  assert.deepEqual(cap.windows, ['main']);
  assert.equal(cap.local, true);
  assert.equal(cap.remote, undefined);
  assert.deepEqual([...cap.permissions].sort(), [
    'allow-desktop-version', 'core:event:allow-listen', 'core:event:allow-unlisten'
  ]);
  assert.equal(cfg.app.withGlobalTauri, false);
  assert.deepEqual(bridge.match(/invoke<unknown>\('[^']+'\)/g), ["invoke<unknown>('desktop_version')"]);
  const defaultCommands = nativeBuild.match(/let mut commands = vec!\[([^\]]+)\];/)?.[1];
  assert.deepEqual(defaultCommands?.match(/"[^"]+"/g), [
    '"desktop_version"'
  ]);
  assert.match(nativeMain, /generate_handler!\[\s*desktop_version,/);
  assert.match(nativeMain, /#\[cfg\(product\)\]\s*native_account::desktop_account_status,/);
  assert.match(nativeMain, /#\[cfg\(all\(windows, feature = "native-account-lab"\)\)\]\s*native_account_lab::desktop_lab_auth_status,/);
});
test('updates come only over HTTPS from the product site and must be signed for their version', () => {
  const updater = cfg.plugins.updater;
  assert.deepEqual(updater.endpoints, ['https://genyxo.com/desktop/latest.json']);
  assert.equal(updater.requireSignedVersion, true);
  const [comment, key] = Buffer.from(updater.pubkey, 'base64').toString().trim().split('\n');
  assert.match(comment, /minisign public key/);
  assert.equal(Buffer.from(key, 'base64').length, 42);
  assert.equal(updater.allowDowngrades, undefined);
  assert.deepEqual(Object.keys(updater).filter(name => /dangerous/i.test(name)), []);
});
test('browser launch is not exposed in normal IPC; native Account and LAB are distinct', () => {
  const auth = JSON.parse(source('src-tauri/product-capabilities/windows-native-account.json'));
  const lab = JSON.parse(source('src-tauri/lab-capabilities/windows-native-lab.json'));
  assert.doesNotMatch(nativeMain, /desktop_open_(official_web|web_workspace)/);
  assert.doesNotMatch(nativeBuild, /desktop_open_(official_web|web_workspace)/);
  assert.doesNotMatch(source('src-tauri/src/official_web.rs'), /#\[tauri::command\]/);
  assert.equal(auth.local, true);
  assert.equal(auth.remote, undefined);
  assert.deepEqual(auth.windows, ['main']);
  assert.equal(lab.local, true);
  assert.deepEqual([...auth.permissions].sort(), [
    "allow-desktop-account-begin",
    "allow-desktop-account-cancel",
    "allow-desktop-account-logout",
    "allow-desktop-account-name-state",
    "allow-desktop-account-profile",
    "allow-desktop-account-save-name",
    "allow-desktop-account-status",
    "allow-desktop-account-usage",
    "allow-desktop-browser-act",
    "allow-desktop-browser-chrome",
    "allow-desktop-browser-close",
    "allow-desktop-browser-downloads",
    "allow-desktop-browser-file",
    "allow-desktop-browser-find",
    "allow-desktop-browser-folder",
    "allow-desktop-browser-forget",
    "allow-desktop-browser-go",
    "allow-desktop-browser-hear",
    "allow-desktop-browser-hold",
    "allow-desktop-browser-look",
    "allow-desktop-browser-mark",
    "allow-desktop-browser-open",
    "allow-desktop-browser-permit",
    "allow-desktop-browser-picture",
    "allow-desktop-browser-place",
    "allow-desktop-browser-reach",
    "allow-desktop-browser-show",
    "allow-desktop-browser-site",
    "allow-desktop-browser-trust",
    "allow-desktop-browser-window",
    "allow-desktop-busy",
    "allow-desktop-code-branches",
    "allow-desktop-code-cancel",
    "allow-desktop-code-connect",
    "allow-desktop-code-diff",
    "allow-desktop-code-document",
    "allow-desktop-code-documents",
    "allow-desktop-code-files",
    "allow-desktop-code-folders",
    "allow-desktop-code-forget",
    "allow-desktop-code-hosts",
    "allow-desktop-code-list",
    "allow-desktop-code-mode",
    "allow-desktop-code-move",
    "allow-desktop-code-open",
    "allow-desktop-code-permit",
    "allow-desktop-code-projects",
    "allow-desktop-code-pull",
    "allow-desktop-code-pull-create",
    "allow-desktop-code-read",
    "allow-desktop-code-remove",
    "allow-desktop-code-reveal",
    "allow-desktop-code-review",
    "allow-desktop-code-run",
    "allow-desktop-code-search",
    "allow-desktop-code-site",
    "allow-desktop-code-ssh-config",
    "allow-desktop-code-status",
    "allow-desktop-code-switch",
    "allow-desktop-code-task-output",
    "allow-desktop-code-task-start",
    "allow-desktop-code-task-stop",
    "allow-desktop-code-tasks",
    "allow-desktop-code-tasks-clear",
    "allow-desktop-code-terminal-ack",
    "allow-desktop-code-terminal-busy",
    "allow-desktop-code-terminal-close",
    "allow-desktop-code-terminal-open",
    "allow-desktop-code-terminal-resize",
    "allow-desktop-code-terminal-write",
    "allow-desktop-code-trust",
    "allow-desktop-code-worktree",
    "allow-desktop-code-worktree-remove",
    "allow-desktop-code-worktrees",
    "allow-desktop-code-write",
    "allow-desktop-face",
    "allow-desktop-files-add",
    "allow-desktop-files-find",
    "allow-desktop-files-open",
    "allow-desktop-files-refresh",
    "allow-desktop-files-remove",
    "allow-desktop-files-state",
    "allow-desktop-flash",
    "allow-desktop-font",
    "allow-desktop-hands-allow",
    "allow-desktop-hands-allowed",
    "allow-desktop-hands-only",
    "allow-desktop-hands-places",
    "allow-desktop-leave",
    "allow-desktop-menu-bar",
    "allow-desktop-notify",
    "allow-desktop-open-link",
    "allow-desktop-pet-show",
    "allow-desktop-prefs",
    "allow-desktop-prefs-folder",
    "allow-desktop-prefs-save",
    "allow-desktop-quick-take",
    "allow-desktop-restart",
    "allow-desktop-save-file",
    "allow-desktop-screen-picture",
    "allow-desktop-screen-sources",
    "allow-desktop-sound-read",
    "allow-desktop-sound-start",
    "allow-desktop-sound-stop",
    "allow-desktop-storage",
    "allow-desktop-storage-clear",
    "allow-desktop-storage-open",
    "allow-desktop-update-check",
    "allow-desktop-update-download",
    "allow-desktop-update-restart",
    "allow-desktop-update-status",
    "allow-desktop-workspace-call",
    "allow-desktop-workspace-image",
    "allow-desktop-workspace-stop",
    "allow-desktop-workspace-stream",
  ]);
  assert.deepEqual(auth.windows, ['main']);
  assert.ok(auth.permissions.every(permission => !lab.permissions.includes(permission)));
});
test('packaged entry is bundled; loopback HMR is not in the production content policy', () => {
  assert.equal(cfg.build.frontendDist, '../dist');
  assert.equal(cfg.app.windows.length, 1);
  assert.equal(cfg.app.windows[0].label, 'main');
  assert.deepEqual(cfg.app.windows[0].url, undefined);
  assert.equal(cfg.app.windows[0].create, false);
  assert.equal(cfg.build.devUrl, 'http://127.0.0.1:1420');
  assert.match(cfg.app.security.csp, /frame-src 'none'/);
  assert.doesNotMatch(cfg.app.security.csp, /unsafe-|127\.0\.0\.1|wss?:|\*/);
  assert.doesNotMatch(source('index.html'), /https?:\/\//);
});
test("Windows keeps the same content policy as other systems apart from the IPC address", () => {
  const windows = JSON.parse(source("src-tauri/tauri.windows.conf.json")).app
    .security.csp;
  assert.equal(
    windows.replace("http://ipc.localhost", "ipc:"),
    cfg.app.security.csp,
  );
  assert.match(windows, /media-src blob:;/);
});
test("the crate, Tauri bundle and package report a single version", () => {
  const app = JSON.parse(source("package.json"));
  assert.equal(app.version, cfg.version);
  assert.match(source('src-tauri/Cargo.toml'), new RegExp('^version = "' + app.version.replaceAll('.', '\\.') + '"$', 'm'));
});
test('the embedded terminal opens by hand in a trusted folder and stays out of reach of the Code agent', () => {
  const terminal = source('src-tauri/src/code_terminal.rs');
  const open = terminal.slice(terminal.indexOf('async fn desktop_code_terminal_open'), terminal.indexOf('fn desktop_code_terminal_write'));
  for (const guard of ['allowed(&window)?', 'trusted_owner(&window)?', 'process_is_elevated()?', 'code.trusted_local(&project)?', 'permission(&window'])
    assert.ok(open.includes(guard), guard);
  assert.equal(terminal.match(/#\[tauri::command\]/g)?.length, 6);
  assert.equal(terminal.match(/allowed\(&window\)\?/g)?.length, 6);
  for (const agent of ['code-agent.ts', 'code-store.ts', 'code-instance.ts'])
    assert.doesNotMatch(source('src/workspace/' + agent), /terminal/i);
  assert.match(cfg.app.security.csp, /style-src 'self';/);
});
