# Genyxo Desktop · P01

A local shell for Windows x64 / macOS 14+ (Apple Silicon and Intel). The web interface works without an account, server or keys. Without Tauri, the interface shows "Native bridge unavailable" instead of a made-up version. This package does not implement login, Gateway, chat or an editor.

## Building in the workspace

You need Node 24, pnpm per the root manifest, Rust 1.98.1 (pinned in `src-tauri/rust-toolchain.toml`) and the [native Tauri toolchain](https://v2.tauri.app/start/prerequisites/). On Windows, MSVC C++ Build Tools, Windows SDK and WebView2 are required; macOS requires the Xcode tools. The environment owner installs the tools.

```sh
pnpm install --frozen-lockfile
pnpm --filter @genyxo/desktop run lint
pnpm --filter @genyxo/desktop run typecheck
pnpm --filter @genyxo/desktop run test
pnpm --filter @genyxo/desktop run build
cargo fmt --manifest-path apps/desktop/src-tauri/Cargo.toml --check
cargo clippy --manifest-path apps/desktop/src-tauri/Cargo.toml --all-targets --locked -- -D warnings
cargo test --manifest-path apps/desktop/src-tauri/Cargo.toml --locked
```

Development: `pnpm --filter @genyxo/desktop run dev:native`; only this mode uses Vite on `127.0.0.1:1420`. Local packaging without publishing:
`pnpm --filter @genyxo/desktop run pack --bundles nsis -- --locked` (Windows) or `--bundles dmg -- --locked` (macOS). Expected output: `src-tauri/target/release/bundle/{nsis,dmg}/`. An artifact by itself does not confirm installation or compliance with budgets. See `docs/desktop/progress/P01.md`.

## Process boundary

- React keeps the current window's history in memory (up to 100 entries). Transitions, including "Back", do not call IPC/network again. The native menu sends only known actions to the active main window. Settings: Ctrl+, / ⌘,; back/forward: Alt+←/→ on Windows, ⌘+[ / ⌘+] on macOS.
- The application menu is described in `src/native-workspace/menu-items.ts`; the actions in `src/workspace/use-commands.ts`, keyboard shortcuts are built from the same list. On Mac there is no menu button in the window: `use-menu-bar.ts` passes this list to the system menu bar (`src-tauri/src/menu_bar.rs`, `macos/frame.rs`). Closing the main window on Mac hides it, quitting is ⌘Q. The second window `code-window` opens the same built-in interface and has its own explicit command list `windows-second-window.json`, equal to the main window's list. Moving a chat between windows goes through a one-time record in localStorage.
- The right side panel (`src/workspace/SidePanel.tsx`) is separate for every chat and Code task: Ctrl+. or the button at the top right. The tabs, their order, the active tab and the "open/closed" state are held by `side-store.ts`. In a chat where nothing has been opened, and right after launch, the panel is closed. Pages and terminals of other chats keep running in the background, the agent's tab appears in its chat.
- Panels are stored locally in `genyxo.desktop.side-panels.v1` by chat number: no more than 200 chats and 30 tabs in each. The page address and title, the terminal folder, open files, the document and the side chat are saved. Input on pages, scroll position and terminal output are not saved. A page loads, and a terminal starts, on the first showing of the tab. Deleting a chat deletes the record. How to save and close a tab is described by the `Keeper` for its type; the second window does not overwrite records that are not its own.
- An empty panel takes 20 % of the window, but no less than 280 px. The width chosen by the user applies only to a panel with tabs. A page that has not been opened for 45 minutes is unloaded from memory and loaded again when shown. If more than eight pages are loaded, the extra ones are unloaded after just two minutes. Pages where the agent is working, a file is downloading or sound is playing are not unloaded. On Mac sound cannot be detected, so pages are not unloaded there.
- The icon near the clock (`src-tauri/src/desktop_tray.rs`) is on until the person turns it off in Settings → Windows. The system draws the menu. Labels are English until another language is selected in Settings. The main window sends labels, balance and today's spending with `desktop_face` (`src/workspace/tray-face.ts`, `use-tray.ts`); labels are saved for the next start, amounts stay in memory only. Amounts are absent after sign-out and while personal details are hidden. They refresh after an answer and on hover when older than a minute.
- Quit and Restart in this menu ask the interface first: it warns about a running answer, unsent text or a busy terminal. If the interface does not reply within 1.5 seconds, Rust decides: before quitting it asks only about a busy terminal.
- The taskbar button (`src-tauri/src/windows/taskbar.rs`) shows a dot for an unread answer, a progress bar while an update downloads, and three right-click actions. An action starts the program with `--new-chat`, `--new-task` or `--quick`; if the program already runs, the second start passes the request through a named event and exits. On Mac the menu, the dot and the progress bar exist, the Dock action list does not.
- Updates (Windows and macOS, `native-account`): `src-tauri/src/app_update.rs` checks `https://genyxo.com/desktop/latest.json` at launch and every 30 minutes until an update is found. Download and restart start only on a press by the person. The signature and version are verified before installation. The account token stays in the Windows store or in the macOS keychain, so the login is preserved; the open chat and draft are carried over through `handoff.ts`. While `plugins.updater.pubkey` is empty, updates are turned off and the button is not shown. The release is described below.
- Built-in terminal: `src-tauri/src/code_terminal.rs` runs Windows PowerShell through ConPTY, and on Mac the login shell through a pty; `TerminalTab.tsx` shows it in xterm. Only the person can open it, in an active window, in a trusted folder and without administrator rights. The session belongs to the window; closing the tab, window or application terminates the shell and its child processes, and before that the application asks if a program is running in the terminal. The xterm styles are moved into `adoptedStyleSheets`, so the CSP stays `style-src 'self'`.
- The `desktop_version` IPC, bound to the main window, takes no arguments and returns only the version, build channel, platform identifier and SQLite availability. Additional Tauri permissions are needed only for subscribing/unsubscribing to menu events. Shell, file access, paid operations and global shortcuts are not connected.
- Rust creates one WebView for the built-in resource and forbids other origins and new windows. The build CSP does not contain the Vite address. The icon is from `apps/web/public/images/icon-512.png`.
- Only Rust opens SQLite, compiled with the application: `shell-v1.sqlite3` in the `app_local_data_dir` directory. The window coordinates (outer origin) and client area size are saved on ordinary close, quit through the menu or the application exit event; while the window is being moved, the latest geometry is kept in memory; if a screen is lost or the window leaves the work area, the application centres the window. An unavailable/newer unknown schema is not overwritten: the window works without saving.
- S56 in P01 is read-only. No changes to autostart, tray, global shortcuts, OS permissions or the update channel on first launch. Native functions that require additional privileges are not shown as working.

Unit tests check history and DTOs. Static policy checks limit configuration regressions; they do not replace launching the package and checking permissions on each OS.

## Installer

The images and header configuration are in `src-tauri/installer/`: `sidebar.bmp` (164×314) and `header.bmp` (150×57), both files at double size. The installer is in English.

## Extension for Chrome and Edge

It is in `extension/`, is built together with the program (`npm run extension` builds only the extension) and is shipped inside it. The person turns on the connection in "Settings → Browser", the program unpacks the extension into its data folder and shows three installation steps. The extension is not in the store yet, so developer mode is needed.

The extension works while Genyxo Desktop is running. The identifier is set by the public key in `extension/src/manifest.ts` and must match `ORIGIN` in `src-tauri/src/browser_link.rs`; `tests/extension.test.mjs` checks this.

Browser check: `node tests/chrome-extension.mjs` after `build`, needs Microsoft Edge on Windows. For the duration, the scenario writes the address of the test intermediary `tests/chrome-extension-host.mjs` into the current user's registry and removes it at the end, so on a computer with the Edge connection turned on, it has to be turned on again afterwards.

## Releasing a version

Once, the owner creates a signing key on their own machine and keeps a copy of it: without it, installed applications will no longer accept updates.

1. `pnpm --filter @genyxo/desktop exec tauri signer generate -w "$HOME\.tauri\genyxo.key"`.
2. Enter the contents of `genyxo.key.pub` into `plugins.updater.pubkey` in `src-tauri/tauri.conf.json`.
3. Add the private key and password to the GitHub secrets `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`.

For every version: raise the number in `package.json`, `tauri.conf.json` and `Cargo.toml`, add to "What's new" in `MenuDialogs.tsx`, then manually run the `Desktop release` workflow on `master`. It publishes the Windows installer, the `.dmg` image for Mac and signed updates for both systems, and updates `latest.json` in the `desktop-latest` release. The update signature does not replace a Windows certificate: SmartScreen may warn on first installation.

The Mac build is for now without a paid Apple signature. The first launch is allowed in "Settings → Privacy & Security → Open Anyway". After a macOS update, it may ask again for access to the keychain, microphone, screen and accessibility.

Check of the login and update interface: `node tests/sign-in-update-browser.mjs` after `build`, needs Microsoft Edge.

Checking without your own Mac: the `Desktop native verification` workflow runs the `tests/*-browser.mjs` scenarios in the Safari engine (`GENYXO_BROWSER=webkit`) and `tests/mac-app.mjs` on a macOS server. The second one builds an application that talks to the test server `tests/mac-server.mjs`, signs in through the browser, checks the chat, the pet, the quick window and the update, and saves screenshots. The `skip_installers` input leaves only these two checks. `mac-app.mjs` changes computer settings, so it is not run outside CI.
