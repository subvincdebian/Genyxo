# 18 development phases and 18 prompts

[Project documentation](../README.md) · Work plan. Execute only the selected phase after checking the dependencies and the current state of the code.

[Overview and timelines](README.md) · [Architecture](architecture.md) · [Screens](design.md) · [Mockup](prototype.html)

Each block can be copied separately into a new Codex or Claude Code chat opened at the Genyxo root. Start with P00. The estimate in weeks refers to the team from the overview. After P12 the numbers denote separate directions. Linux can be started right after P12 stabilizes.

| Phase                                    | Result                                                                      | Dependencies             | Weeks |
| ---------------------------------------- | --------------------------------------------------------------------------- | ------------------------ | ----- |
| [P00](#p00) Product and API audit        | Agreed scope of the first version, gap map, tasks for the test environment. | start                    | 1     |
| [P01](#p01) Installation on two OSes     | Comparable packaged builds, a resource report and a load prototype.         | P00                      | 1–2   |
| [P02](#p02) Shell and visual language    | S03–S04, a verifiable interface on fixtures.                                | P01                      | 1–2   |
| [P03](#p03) Account and local profile    | S01–S02, S23. Session and isolated storage.                                 | P01, P02                 | 2–3   |
| [P04](#p04) First working chat           | S05–S08. Closed alpha for employees.                                        | P03                      | 2–3   |
| [P05](#p05) Sources and transfer control | S09–S10, S13, S22. First verifiable work with data.                         | P04                      | 2–3   |
| [P06](#p06) Managed task                 | S11–S12, S19. A task persists between launches.                             | P04, P05                 | 2–3   |
| [P07](#p07) Working with files and undo  | S14–S15, S20–S21. A useful result outside the chat.                         | P06                      | 2–3   |
| [P08](#p08) Code and patch review        | S16–S18. Internal MVP on Windows and macOS.                                 | P07                      | 2–3   |
| [P09](#p09) Isolated test runs           | S25, extension of S18. Checking the result on an exact snapshot.            | P08                      | 3–5   |
| [P10](#p10) Delivery and closed beta     | S24. A signed candidate and recovery.                                       | P08, P09                 | 2–3   |
| [P11](#p11) Comparative testing          | A release readiness decision based on measurements.                         | P10                      | 1–2   |
| [P12](#p12) Release 1.0 on two OSes      | A single Windows and macOS release.                                         | P11                      | 1     |
| [P13](#p13) Parallel development         | S26, S58. Several tasks within a repository.                                | P12                      | 3–5   |
| [P14](#p14) Browser, services and MCP    | S27. A first connection with limited rights.                                | P12                      | 3–5   |
| [P15](#p15) Memory and schedules         | S28–S29. Repeatable project tasks.                                          | P12, P14 for connections | 3–4   |
| [P16](#p16) Linux                        | A port after the first simultaneous release.                                | P12                      | 3–5   |
| [P17](#p17) Teams and extended formats   | S30. A separate product hypothesis.                                         | P12, P14                 | 4–8   |

## Shared interface requirements

In every phase the interface inherits the [Genyxo web version](https://genyxo.com/chat). Check design.md, the web chat sources and prototype.html. Keep the brand orb, typography, model, navigation and input field layout. Show new actions inside the Genyxo / Code modes. Do not replace the start screen with a report panel. Folders and repositories are accessible through the system dialog and drag-and-drop with preview. Commands may be run only after P09.

## How to run development

Split each phase into verifiable changes. First get a working end-to-end example, then close errors and acceptance. Save results in `docs/desktop/progress/Pxx.md`. Move to the next stage only after checking its dependencies. If a Mac, certificate or test environment is missing, continue independent checks and explicitly mark the remaining gap. A successful compilation does not replace passing the scenario.

At the end of a phase record the contract version, checked OSes and architectures, links to changes, commands with results, known limitations, the transition decision and the rollback method. Work on authorization, access control, migrations, parallel runs or several layers needs one independent read-only reviewer when available. Do not include secrets, user data or full request logs.

## P00

### Product and API audit

**1 wk.** · Dependencies: start. Agreed scope of the first version, gap map, tasks for the test environment.

```text
Work in the Genyxo repository. Execute only P00 "Product and API audit".
The client stack is Tauri 2 + Rust, React + TypeScript. Record the boundaries of the WebView, Rust commands and the Genyxo API. Describe authority, events, budgets and cancel for S57–S58. Agree on a test environment of 100 users with 5 tasks each.
Read the AGENTS.md for the area, manifests, lockfile and docs/desktop/{README,architecture,design,phases}.md.
Check dependencies (start) and the current git status. Preserve other people's changes.

Audit without changing the application. Read the plan and trace the user path from sign-in to completion of chat/stream through the real proxy. Separate the account API and the Gateway. Compile docs/desktop/discovery.md with a table of operations, DTOs, the authorization scheme, data owner, credits, risks and flags. Separately assess native login, status by clientRequestId, recipient restriction and execution isolation. Prepare the reference data orders.csv from design.md and 10 reproducible tasks each for chat, documents and code. Propose 5 interviews and a competitor measurement scenario. Do not present hypotheses as people's answers.

Genyxo Desktop settings
Compile a matrix of S45–S57 and the 181 settings of the mockup. For each, check the existing API, scope, owner, dependencies, rights and cost. Refine the timelines.

Genyxo Desktop interface
Check support for a shared documents and chat session, temporary mode and rights to forks.
Compile the desktop capability matrix. For each mode write down the sources of projects, pins, files, models, reasoning levels and permissions. Separate local data, server data and demo stubs.

Acceptance criteria
For each requirement a path in code or a gap, an owner, a test and a blocking decision are given. The output has a separate list of what is mandatory for the MVP and V1. Each visible action has a data source, a permission check and behaviour without API support.

Leave the application code and dependencies unchanged. Check paths, data and reproducibility of the examples.
Do not publish, do not send external messages and do not change production.
Record facts, checks, gaps, rollback and the readiness decision in docs/desktop/progress/P00.md.
Do not move on to the next phase. In the answer give the result, changed files and unchecked conditions.
```

## P01

### Installation on two OSes

**1–2 wk.** · Dependencies: P00. Comparable packaged builds, a resource report and a load prototype.

```text
Work in the Genyxo repository. Execute only P01 "Installation on two OSes".
The client stack is Tauri 2 + Rust, React + TypeScript. Pin Cargo.lock. In CI add cargo fmt --check, clippy and test. Measure the whole process graph with 1, 5 and 10 streams and 10,000 messages. Targets on reference devices are cold start up to 2 s, idle up to 200 MB, p95 response up to 100 ms. Prepare a separate test environment for 500 synthetic tasks. Record the configuration and deviations.
Read the AGENTS.md for the area, manifests, lockfile and docs/desktop/{README,architecture,design,phases}.md.
Check dependencies (P00) and the current git status. Preserve other people's changes.

Create a minimal apps/desktop in the current pnpm workspace. Check the current compatibility of Tauri 2, Rust stable, Cargo, Vite, React, TypeScript and SQLite. Set up the src-tauri core, window capabilities and a typed React bridge, safe loading of the local window and one typed IPC version request. Add filterable lint, typecheck, test, build and packaging tasks. Prepare CI for clean Windows x64 and macOS arm64. Check DB packaging, launch without a dev server, closing and reopening. Start certificate preparation as an organizational task without asking for keys in chat.

Genyxo Desktop settings
Prepare S56, the version, the open shortcut, channels, storage and OS adapters. Do not change system values on first launch.

Genyxo Desktop interface
Link application menu items, history and keyboard commands to the active window.
Make a system menu and standard window actions. Link back and forward to the application history. Check Windows and macOS shortcuts and size restoration on another monitor.

Acceptance criteria
The builds install on both OSes, the version number is visible, arbitrary IPC is unavailable. Startup, memory and package weight are recorded. If one OS is available, leave the second unchecked. After relaunch the window stays available, back navigation does not repeat a request.

Break the work into small verifiable steps. Implement them, add regression tests and run the relevant lint, typecheck, test, build. For UI check keyboard, accessibility and states on Windows and macOS.
Do not publish, do not send external messages and do not change production.
Record facts, checks, gaps, rollback and the readiness decision in docs/desktop/progress/P01.md.
Do not move on to the next phase. In the answer give the result, changed files and unchecked conditions.
```

## P02

### Shell and visual language

**1–2 wk.** · Dependencies: P01. S03–S04, a verifiable interface on fixtures.

```text
Work in the Genyxo repository. Execute only P02 "Shell and visual language".
The client stack is Tauri 2 + Rust, React + TypeScript. On fixtures reproduce S57 and S58 from prototype.html. Check the queue change Eco → Balanced, both themes, Escape and focus return in WebView2 and WKWebView.
Read the AGENTS.md for the area, manifests, lockfile and docs/desktop/{README,architecture,design,phases}.md.
Check dependencies (P01) and the current git status. Preserve other people's changes.

Build the empty state of Genyxo /chat per design.md and prototype.html. Check ChatApp, WorkspaceSidebar, GenyxoOrb, WelcomeGreeting, ComposerSurface, theme.css and workspace-premium.css in apps/web. Reuse portable parts. Keep the logo, navigation, model choice, orb, greeting and input field. Show profile and balance only at the bottom of the sidebar. In the header remove the avatar, balance and Add credits. Place Genyxo / Code at the top of the sidebar. In Genyxo show folder and permissions, in Code add repository and branch. At start keep the inspector closed. In an active Genyxo or Code session a task panel toggle is available. Implement the system menu, keys, window restore, themes and i18n (English by default, other languages only from Settings). Prepare a test scenario from the mockup. Demo names and data must not get into the regular build.

Genyxo Desktop settings
Create a window with 13 tabs, a shared search, an empty result, nested dialogs and focus return. Implement S48 with a live preview and rollback.

Genyxo Desktop interface
Keep exactly two mode buttons. Open the menu at the initiator, use dialogs for complex choice and confirmations. Separate Activity and Files.
Add a menu, history arrows, Projects, Pinned and folder groups. Below the field show context and rights, lower down Recent artifacts. Implement a collapsible right panel Environment, Connectors, Outputs, Changes. In a narrow window it is replaced by a dialog with a way back. Use demo data only in test mode.

Acceptance criteria
Compare the 1918×902 screenshot with the /chat start screen. At 1440, 1200, 960 and a narrow window at 200% scale no actions are lost. Focus returns, the panel is changed with keys. There are state screenshots and a list of observations if research was conducted. At 1366×768 and 1918×902 compare Genyxo and Code with the mockup. The keyboard opens panels, Escape returns focus.

Break the work into small verifiable steps. Implement them, add regression tests and run the relevant lint, typecheck, test, build. For UI check keyboard, accessibility and states on Windows and macOS.
Do not publish, do not send external messages and do not change production.
Record facts, checks, gaps, rollback and the readiness decision in docs/desktop/progress/P02.md.
Do not move on to the next phase. In the answer give the result, changed files and unchecked conditions.
```

## P03

### Account and local profile

**2–3 wk.** · Dependencies: P01, P02. S01–S02, S23. Session and isolated storage.

```text
Work in the Genyxo repository. Execute only P03 "Account and local profile".
The client stack is Tauri 2 + Rust, React + TypeScript. In Rust separate profile storage and task snapshots by account and device. On account change revoke subscriptions, check refusal when an ID from the WebView is substituted.
Read the AGENTS.md for the area, manifests, lockfile and docs/desktop/{README,architecture,design,phases}.md.
Check dependencies (P01, P02) and the current git status. Preserve other people's changes.

Check the P00 conclusions on auth/login, session, exchange and logout. Implement sign-in through the system browser with a one-time return, state and PKCE. If the required protocol is missing, first describe and implement a minimal compatible server contract with tests. Do not pass secrets into the renderer or URL. Introduce a SQLite profile, OS keys, migration, sign-out, cache cleanup and session revocation. Separate data shape validation from the server owner check. Check two accounts and callback replay.

Genyxo Desktop settings
Connect S45 and S52. Check session revocation, identity confirmation, trusted devices and profile separation. Do not store secrets in the UI.

Genyxo Desktop interface
Clear open tabs, the index and the recent files menu on account change.
On sign-out clear navigation history, previews, the chosen folder, permissions and connection state. Do not pass account keys into the right panel.

Acceptance criteria
A foreign, expired and repeated code is rejected. After sign-out the old window does not read history. No secrets in logs and UI tools. Store unavailability is handled. After a profile change the back button and search do not return materials of the previous account.

Break the work into small verifiable steps. Implement them, add regression tests and run the relevant lint, typecheck, test, build. For UI check keyboard, accessibility and states on Windows and macOS.
Do not publish, do not send external messages and do not change production.
Record facts, checks, gaps, rollback and the readiness decision in docs/desktop/progress/P03.md.
Do not move on to the next phase. In the answer give the result, changed files and unchecked conditions.
```

## P04

### First working chat

**2–3 wk.** · Dependencies: P03. S05–S08. Closed alpha for employees.

```text
Work in the Genyxo repository. Execute only P04 "First working chat".
The client stack is Tauri 2 + Rust, React + TypeScript. Pass event batches with sequence numbers to React. Check stream break, redelivery, draft preservation and chat responsiveness with a background queue.
Read the AGENTS.md for the area, manifests, lockfile and docs/desktop/{README,architecture,design,phases}.md.
Check dependencies (P03) and the current git status. Preserve other people's changes.

Connect user projects, the conversation list, history pagination, search over available data, model choice, route and the streaming POST. Implement merging of the temporary and server message, the draft, explicit stop only by clientRequestId, reconciliation after a break. Close the P04 gaps from architecture.md on status, billing and 409 with a compatible contract. Check 401, 403, 409, 429, a break inside UTF-8, a late done, a replica change and two runs in one conversation. Do not add local tools.

Genyxo Desktop settings
In S46–S47 connect real rights to the plan, balance, invoices and limits. Auto top-up and plan change require separate confirmation and protection from repeated charges.

Genyxo Desktop interface
Implement search filters, rename, move, fork, archive and restore. Temporary chat is available only with a confirmed server policy.
Connect projects, folder groups, pinning and search. Implement navigation history, the / command menu and choice of a supported reasoning level. Synchronize one model in the header and below the Code field.

Acceptance criteria
You can sign in, get an answer, stop one run and open the same conversation in web. On a break there is no repeated message and no double charge. An unknown spend is marked as such. A model change resets an unsupported level. Opening history does not create a new generation.

Break the work into small verifiable steps. Implement them, add regression tests and run the relevant lint, typecheck, test, build. For UI check keyboard, accessibility and states on Windows and macOS.
Do not publish, do not send external messages and do not change production.
Record facts, checks, gaps, rollback and the readiness decision in docs/desktop/progress/P04.md.
Do not move on to the next phase. In the answer give the result, changed files and unchecked conditions.
```

## P05

### Sources and transfer control

**2–3 wk.** · Dependencies: P04. S09–S10, S13, S22. First verifiable work with data.

```text
Work in the Genyxo repository. Execute only P05 "Sources and transfer control".
The client stack is Tauri 2 + Rust, React + TypeScript. Return opaque references to permitted sources from Rust. Check permission revocation for a waiting agent before reading and before sending.
Read the AGENTS.md for the area, manifests, lockfile and docs/desktop/{README,architecture,design,phases}.md.
Check dependencies (P04) and the current git status. Preserve other people's changes.

Make root selection through the system dialog, reading of permitted TXT, Markdown, CSV and source files, limits, exclusions and access revocation. Implement local links to lines with the file version. Before sending show the exact fragments, recipient and price. Implement or confirm the P05 server policy from architecture.md, including subsequent messages and web. Without it keep local viewing. Check links and junctions, a file change after consent, instructions inside a CSV, a connected plugin and provider refusal.

Genyxo Desktop settings
Implement the S50 access scope and S56 trusted folders. Check a site prohibition, folder revocation and the absence of transfer before consent.

Genyxo Desktop interface
In the shared conversation attach a source through plus without changing mode. Show the option to exclude a file before sending.
Connect Project or folder, source selection through plus and drag and drop, Environment and the exclusion list. Repeat the check on return through history and folder revocation.

Acceptance criteria
Forbidden data does not leave the device. After refusal or revocation reading and transfer stop. A link leads to the correct line version. Provider auto-switching is closed. After revocation old thumbnails and reading by an old link are unavailable.

Break the work into small verifiable steps. Implement them, add regression tests and run the relevant lint, typecheck, test, build. For UI check keyboard, accessibility and states on Windows and macOS.
Do not publish, do not send external messages and do not change production.
Record facts, checks, gaps, rollback and the readiness decision in docs/desktop/progress/P05.md.
Do not move on to the next phase. In the answer give the result, changed files and unchecked conditions.
```

## P06

### Managed task

**2–3 wk.** · Dependencies: P04, P05. S11–S12, S19. A task persists between launches.

```text
Work in the Genyxo repository. Execute only P06 "Managed task".
The client stack is Tauri 2 + Rust, React + TypeScript. Implement in Rust a Tokio queue for permitted operations, S57 limits and S58 snapshots. Check pause, tree cancel, command repeat and recovery without duplication. Show the cloud only when there is a contract.
Read the AGENTS.md for the area, manifests, lockfile and docs/desktop/{README,architecture,design,phases}.md.
Check dependencies (P04, P05) and the current git status. Preserve other people's changes.

Introduce Task, Run, Event, Grant and the transition rules from architecture.md. Link one task to a project and a conversation. Show the observable plan, current step, pending decision and costs. Use the existing server agent only in compatible scenarios. For local materials accept only verifiable proposals of the restricted mode. Provide for stop, network loss, restart, duplicate events and access expiry. Add tests of concurrent requests to the limit. Hide automatic execution without a server budget.

Genyxo Desktop settings
Link the tool policy to S50. Separate voice, model and device settings. A disabled capability is not invoked through a menu or command.

Genyxo Desktop interface
Link / commands to templates, the log and the access policy. Keep the order of collapsible Activity sections.
Implement collapsible tool events with status, time, outcome and stop. Add Manual, Auto, Read only. Apply Auto only within the permitted scope and limit. Writing and an external effect require a separate decision.

Acceptance criteria
After a restart the last confirmed step is clear. A duplicate event does not start a second action. Refusal, revocation or expiry of permission closes writing. The limit withstands a race. Refusal and limit interrupt Auto. In Read only writing is impossible even on a direct request.

Break the work into small verifiable steps. Implement them, add regression tests and run the relevant lint, typecheck, test, build. For UI check keyboard, accessibility and states on Windows and macOS.
Do not publish, do not send external messages and do not change production.
Record facts, checks, gaps, rollback and the readiness decision in docs/desktop/progress/P06.md.
Do not move on to the next phase. In the answer give the result, changed files and unchecked conditions.
```

## P07

### Working with files and undo

**2–3 wk.** · Dependencies: P06. S14–S15, S20–S21. A useful result outside the chat.

```text
Work in the Genyxo repository. Execute only P07 "Working with files and undo".
The client stack is Tauri 2 + Rust, React + TypeScript. Link the Rust journal to the agent ID and file version. On cancel between preparation and writing check integrity, availability of rollback and slot release.
Read the AGENTS.md for the area, manifests, lockfile and docs/desktop/{README,architecture,design,phases}.md.
Check dependencies (P06) and the current git status. Preserve other people's changes.

Make a local deterministic calculation over orders.csv, a Markdown report with verifiable sources and CSV export with formula protection. With conflicting amounts for one ID, ask for a rule instead of silent deduplication. Show before and after, choose changes, save a copy by default. Changing the original needs an explicit decision, a repeated version check, a preparation journal, a backup copy and safe recovery. If replacement is unsafe, offer only a copy. Check a failure after the first file, a lock, a full disk and an outside edit.

Genyxo Desktop settings
Account for permissions for file creation, network, templates, downloads and storage. Check cleanup of temporary copies and preservation of the original.

Genyxo Desktop interface
In Files add tabs, a tree, copying and full-width viewing. Returning to chat keeps the highlighted source.
Link Recent artifacts, Library and Outputs to one version store. Make safe thumbnails, opening from history, saving a copy and return to the source.

Acceptance criteria
On the test data 740, 120 and 620 are obtained. The source can be left unchanged, the selected file can be restored and a later edit kept. Saving and undo update all three surfaces. A deleted result is not accessible by the old link.

Break the work into small verifiable steps. Implement them, add regression tests and run the relevant lint, typecheck, test, build. For UI check keyboard, accessibility and states on Windows and macOS.
Do not publish, do not send external messages and do not change production.
Record facts, checks, gaps, rollback and the readiness decision in docs/desktop/progress/P07.md.
Do not move on to the next phase. In the answer give the result, changed files and unchecked conditions.
```

## P08

### Code and patch review

**2–3 wk.** · Dependencies: P07. S16–S18. Internal MVP on Windows and macOS.

```text
Work in the Genyxo repository. Execute only P08 "Code and patch review".
The client stack is Tauri 2 + Rust, React + TypeScript. Load the diff on demand in both WebViews. Bind changes to the run from S58. Check a large patch with a background stream and refusal of a stale apply.
Read the AGENTS.md for the area, manifests, lockfile and docs/desktop/{README,architecture,design,phases}.md.
Check dependencies (P07) and the current git status. Preserve other people's changes.

Add local repository binding, file selection with local edits, a patch proposal and a regression test. Implement a line diff, linear mode, selection of independent parts, export and safe apply through the P07 mechanism. Check source version match, CRLF, Unicode, user changes and partial selection. Do not execute project commands, hook, commit or push. Show an honest "Tests not run" state and check instructions.

Genyxo Desktop settings
Implement S55 for output, branch prefix, import, browser and folders. Account for S48. Check a conflict of project and profile rules.

Genyxo Desktop interface
Open the patch and test in different tabs. A branch change voids the previous confirmation.
In Code link the folder, environment, branch and Changes to the snapshot version. Allow viewing another branch without switching the user's checkout. A base change resets the approval.

Acceptance criteria
The CSV → report → patch path passes without re-entering the task. A refusal keeps the report. Apply and undo do not overwrite edits. Patch export works on both OSes. Branch selection does not overwrite local files. From Changes you can return to the conversation without losing input.

Break the work into small verifiable steps. Implement them, add regression tests and run the relevant lint, typecheck, test, build. For UI check keyboard, accessibility and states on Windows and macOS.
Do not publish, do not send external messages and do not change production.
Record facts, checks, gaps, rollback and the readiness decision in docs/desktop/progress/P08.md.
Do not move on to the next phase. In the answer give the result, changed files and unchecked conditions.
```

## P09

### Isolated test runs

**3–5 wk.** · Dependencies: P08. S25, extension of S18. Checking the result on an exact snapshot.

```text
Work in the Genyxo repository. Execute only P09 "Isolated test runs".
The client stack is Tauri 2 + Rust, React + TypeScript. Limit builds per S57. Isolate the executor from the Tauri core. Check timeout, termination of descendants and return of queue permits after a failure.
Read the AGENTS.md for the area, manifests, lockfile and docs/desktop/{README,architecture,design,phases}.md.
Check dependencies (P08) and the current git status. Preserve other people's changes.

Prepare a short comparison of local isolation on two OSes and a disposable remote environment. For the first implementation variant prefer a disposable isolated VM on the server with separate consent to transfer a minimal snapshot. Estimate cost and availability. Do not send a project without consent. Implement restricted test profiles, limits on CPU, memory, time, output size and network, cancel and environment destruction. Separate run rights from viewing. Link the result to the fingerprint of the snapshot, command and environment. If there is no environment, keep export and prohibited running.

Genyxo Desktop settings
Link sandbox, site, environment and sleep parameters to a verified executor. Settings cannot override mandatory isolation.

Genyxo Desktop interface
On an environment change update the Activity summary and the test run snapshot.
Make a Local or Cloud sandbox choice with a description of the data transferred. Show the environment and result in the log and task panel. Separate local reading from test runs.

Acceptance criteria
No access to the host, keys or another task. Stop terminates the process tree. A new line selection makes the old result stale. Without proven isolation the phase is not closed. Without isolation running is disabled. An environment change requires a repeated access check.

Break the work into small verifiable steps. Implement them, add regression tests and run the relevant lint, typecheck, test, build. For UI check keyboard, accessibility and states on Windows and macOS.
Do not publish, do not send external messages and do not change production.
Record facts, checks, gaps, rollback and the readiness decision in docs/desktop/progress/P09.md.
Do not move on to the next phase. In the answer give the result, changed files and unchecked conditions.
```

## P10

### Delivery and closed beta

**2–3 wk.** · Dependencies: P08, P09. S24. A signed candidate and recovery.

```text
Work in the Genyxo repository. Execute only P10 "Delivery and closed beta".
The client stack is Tauri 2 + Rust, React + TypeScript. Check Tauri package signing, update with an active queue and settings recovery. Work through refusal on a wrong signature and interrupted installation.
Read the AGENTS.md for the area, manifests, lockfile and docs/desktop/{README,architecture,design,phases}.md.
Check dependencies (P08, P09) and the current git status. Preserve other people's changes.

Prepare installation, Windows signing, macOS signing and notarization, separate channels and update authenticity checks. Set up an automated build without publication, key storage outside the project, N−1 migration, backup and recovery. Add safe diagnostics, consent to metrics and a support instruction. Check clean installation, interrupted update, a damaged package, missing rights and uninstall. With unavailable certificates explicitly mark the release blocked.

Genyxo Desktop settings
Connect S51 and S56 to the OS. Check notifications, sound, tray, autostart, hotkeys, metered internet and N−1 settings update.

Genyxo Desktop interface
An update keeps the tabs and drafts of permitted sessions. Do not restore temporary data.
Check a client update with pinned tasks, an open diff and a draft. Add system readiness notifications at the user's choice. Bind navigation from a notification to the current profile.

Acceptance criteria
Both real installers are checked on clean machines. A tampered package is rejected. The database and user files survive rollback. The closed beta requires permission for distribution. After an update the needed task opens without a repeated write. A notification does not disclose content.

Break the work into small verifiable steps. Implement them, add regression tests and run the relevant lint, typecheck, test, build. For UI check keyboard, accessibility and states on Windows and macOS.
Do not publish, do not send external messages and do not change production.
Record facts, checks, gaps, rollback and the readiness decision in docs/desktop/progress/P10.md.
Do not move on to the next phase. In the answer give the result, changed files and unchecked conditions.
```

## P11

### Comparative testing

**1–2 wk.** · Dependencies: P10. A release readiness decision based on measurements.

```text
Work in the Genyxo repository. Execute only P11 "Comparative testing".
The client stack is Tauri 2 + Rust, React + TypeScript. Compare P01 indicators on two OSes over 8 hours. On the 100 × 5 test environment measure p95 of queue and UI, fairness and provider errors. Reconcile all IDs and zero repeat charges on the test register.
Read the AGENTS.md for the area, manifests, lockfile and docs/desktop/{README,architecture,design,phases}.md.
Check dependencies (P10) and the current git status. Preserve other people's changes.

Run the agreed tests from P00 by the README.md method on permitted data. Start with local fixtures and mocks. Use real expenses and competitor access only with authorization. Run passes with network break, user change, stale permission, large diff, NVDA and VoiceOver. Compare time to an accepted result, errors, cost and interventions. Fix blocking defects and add regressions. Prepare a report with raw anonymized measurements and gaps.

Genyxo Desktop settings
Go through every tab, search and modal with the keyboard on both OSes. Check scale, contrast, network loss, role prohibitions and rollback.

Genyxo Desktop interface
Check the single path question → source → report and return after switching to Code. Measure the number of unnecessary switches.
Include in the comparison set finding a pinned task, restoring history, opening an artifact, changing permissions and checking a diff. Measure unnecessary navigations and time to a solution.

Acceptance criteria
There are separate results for each OS and scenario. Unmeasured indicators are marked. There are no blocking data losses or access violations. Unverified advertising comparisons are excluded. There are results for keyboard, screen readers and two OSes for each scenario.

Break the work into small verifiable steps. Implement them, add regression tests and run the relevant lint, typecheck, test, build. For UI check keyboard, accessibility and states on Windows and macOS.
Do not publish, do not send external messages and do not change production.
Record facts, checks, gaps, rollback and the readiness decision in docs/desktop/progress/P11.md.
Do not move on to the next phase. In the answer give the result, changed files and unchecked conditions.
```

## P12

### Release 1.0 on two OSes

**1 wk.** · Dependencies: P11. A single Windows and macOS release.

```text
Work in the Genyxo repository. Execute only P12 "Release 1.0 on two OSes".
The client stack is Tauri 2 + Rust, React + TypeScript. Ship both Tauri builds after P11 acceptance. Record stop thresholds, rollback, availability of S57–S58 and prohibition of experimental parallelism until P13.
Read the AGENTS.md for the area, manifests, lockfile and docs/desktop/{README,architecture,design,phases}.md.
Check dependencies (P11) and the current git status. Preserve other people's changes.

Assemble a release candidate with the same capability set, a matrix of supported OSes and architectures, release notes, privacy, recovery and uninstall instructions. Prepare a staged rollout of 5/25/100, support channels and people responsible for disabling a function. Simulate stopping a wave and returning to a compatible version. Give a GO or NO-GO decision with evidence separately for each OS and an overall conclusion. Publish nothing without explicit permission.

Genyxo Desktop settings
Check S45–S57 against the register of real capabilities. Remove simulations, stubs and unconfirmed promises from the release.

Genyxo Desktop interface
Check the absence of a third mode, demo commands and unsupported privacy promises.
Prepare a table of feature availability by build. Hide unsupported connections, Remote control and experimental modes. Check both installers against the approved mockup.

Acceptance criteria
Both platforms passed uniform criteria. An actual launch needs permission to publish, verified signatures and an on-call person. With a blocker on one platform the joint start is postponed. A clean installation has no fictitious files, connections, profiles or non-working buttons.

Break the work into small verifiable steps. Implement them, add regression tests and run the relevant lint, typecheck, test, build. For UI check keyboard, accessibility and states on Windows and macOS.
Do not publish, do not send external messages and do not change production.
Record facts, checks, gaps, rollback and the readiness decision in docs/desktop/progress/P12.md.
Do not move on to the next phase. In the answer give the result, changed files and unchecked conditions.
```

## P13

### Parallel development

**3–5 wk.** · Dependencies: P12. S26, S58. Several tasks within a repository.

```text
Work in the Genyxo repository. Execute only P13 "Parallel development".
The client stack is Tauri 2 + Rust, React + TypeScript. Connect the S58 parallel run tree and S57 atomic limits. Limit depth and budget on the server, test 500 tasks, parent cancel and absence of chat starvation.
Read the AGENTS.md for the area, manifests, lockfile and docs/desktop/{README,architecture,design,phases}.md.
Check dependencies (P12) and the current git status. Preserve other people's changes.

Implement isolated working copies for agreed repositories, limits on the number of runs and a shared quota. Show the comparison base, each run's changes, file intersections and transfer of selected changes. Work with Git worktree only when the trust policy is met. Leave untrusted checks in the P09 environment. Cleanup is allowed for own copies without user changes. Check apply races and recovery after restart.

Genyxo Desktop settings
Connect separate worktrees, session limits, archive and PR options. Automation does not delete other people's files and does not publish without authority.

Genyxo Desktop interface
Separate tabs and logs of forks by session. Account for the shared project limit.
Group sessions by project and branch. Give each its own Environment, Outputs, Changes and log. Support a quick jump to a conflict from the list.

Acceptance criteria
Two runs may propose different changes to one file. The second does not overwrite the first. Cleanup preserves other people's work, the shared limit is not exceeded. Parallel sessions do not mix results, paths and permissions.

Break the work into small verifiable steps. Implement them, add regression tests and run the relevant lint, typecheck, test, build. For UI check keyboard, accessibility and states on Windows and macOS.
Do not publish, do not send external messages and do not change production.
Record facts, checks, gaps, rollback and the readiness decision in docs/desktop/progress/P13.md.
Do not move on to the next phase. In the answer give the result, changed files and unchecked conditions.
```

## P14

### Browser, services and MCP

**3–5 wk.** · Dependencies: P12. S27. A first connection with limited rights.

```text
Work in the Genyxo repository. Execute only P14 "Browser, services and MCP".
The client stack is Tauri 2 + Rust, React + TypeScript. Separate the limits of the local Rust browser and the cloud pool. Serialize input on a shared desktop. Check permission revocation, session closing and the S58 queue.
Read the AGENTS.md for the area, manifests, lockfile and docs/desktop/{README,architecture,design,phases}.md.
Check dependencies (P12) and the current git status. Preserve other people's changes.

Audit apps/browser and server integrations. First connect one read-only source, for example GitHub issues. Add data provenance viewing, domain restrictions, disconnection and reauthorization. For MCP introduce an explicit registry of trusted servers and operations without autostarting local packages. Treat page text as untrusted data. Prepare a draft of an external action and a separate confirmation of recipient and content. In tests use a fictitious service.

Genyxo Desktop settings
Implement S54, filters and connection revocation. Link with S50, browser policy and remote control. Check consent on each device.

Genyxo Desktop interface
Account for available connections simultaneously in the plus menu and Activity. On revocation close dependent sources.
Connect Connectors, statuses, revocation and source selection. For Remote control prepare a separate mode, off by default, of controlling a specific task with on-device confirmation, a term, a log and immediate disconnect. Exclude arbitrary access to the screen and OS commands.

Acceptance criteria
Instructions on a page do not change rights. Revocation closes new calls. There is no external effect without confirmation, a repeat creates no duplicate. Revocation stops new actions. An old pairing code and a foreign profile do not open a session.

Break the work into small verifiable steps. Implement them, add regression tests and run the relevant lint, typecheck, test, build. For UI check keyboard, accessibility and states on Windows and macOS.
Do not publish, do not send external messages and do not change production.
Record facts, checks, gaps, rollback and the readiness decision in docs/desktop/progress/P14.md.
Do not move on to the next phase. In the answer give the result, changed files and unchecked conditions.
```

## P15

### Memory and schedules

**3–4 wk.** · Dependencies: P12, P14 for connections. S28–S29. Repeatable project tasks.

```text
Work in the Genyxo repository. Execute only P15 "Memory and schedules".
The client stack is Tauri 2 + Rust, React + TypeScript. Run schedules through shared budgets. Check repeat after sleep, a disconnected client, chat priority and the absence of a double launch on the server and in Rust.
Read the AGENTS.md for the area, manifests, lockfile and docs/desktop/{README,architecture,design,phases}.md.
Check dependencies (P12, P14 for connections) and the current git status. Preserve other people's changes.

Check the existing memory and schedule services. Add visible project rules with source, editing, deletion and term. For schedules implement a trial run, time zone, limit, notification, miss, pause and deduplication by scheduled time. Separate cloud tasks and jobs that need an open local folder. Do not move local data into cloud memory automatically. Check sleep, time change and redelivery.

Genyxo Desktop settings
Implement S49 and S53, including memory reset, exclusion of temporary chat, a quiet schedule and clocks crossing midnight.

Genyxo Desktop interface
Separate editing of Instructions and Memory. Do not add temporary chats to memory and schedules.
Separate Instructions and Memory, show scope, source and term. Link Scheduled with project and Outputs. An automatic run does not inherit one-time consent.

Acceptance criteria
One schedule slot creates one result. A powered-off PC is not considered an available executor. A deleted rule does not get into future context. A changed rule is visible before the next run. After deletion it does not get into context.

Break the work into small verifiable steps. Implement them, add regression tests and run the relevant lint, typecheck, test, build. For UI check keyboard, accessibility and states on Windows and macOS.
Do not publish, do not send external messages and do not change production.
Record facts, checks, gaps, rollback and the readiness decision in docs/desktop/progress/P15.md.
Do not move on to the next phase. In the answer give the result, changed files and unchecked conditions.
```

## P16

### Linux

**3–5 wk.** · Dependencies: P12. A port after the first simultaneous release.

```text
Work in the Genyxo repository. Execute only P16 "Linux".
The client stack is Tauri 2 + Rust, React + TypeScript. Run S57–S58 on WebKitGTK. Repeat P01 and P11, check the process tree, secret storage and metric availability on supported distributions.
Read the AGENTS.md for the area, manifests, lockfile and docs/desktop/{README,architecture,design,phases}.md.
Check dependencies (P12) and the current git status. Preserve other people's changes.

Choose the first supported distribution by demand. For evaluation start with Ubuntu LTS x64. Check Wayland and X11, the system picker, secure storage, installation, permissions, shortcuts, path case and updates. Without a protected store allow only a temporary session. Do not disable the sandbox for the sake of startup. Repeat the shared P11–P12 matrix and prepare a separate channel without publication.

Genyxo Desktop settings
Check the S56 and S51 system settings on Linux. Hide unsupported functions, check shortcut conflicts and store unavailability.

Genyxo Desktop interface
Check menus at screen edges, modal window focus and keyboard tab traversal on Linux.
Adapt the system menu, keys, window, folder dialogs, notifications and the three interface areas to the supported Linux environment.

Acceptance criteria
The list of supported environments is confirmed by clean installation, sign-in, recovery, update and uninstall. No Windows and macOS regressions. Wayland, X11, 200% scale and focus return after a system dialog are checked.

Break the work into small verifiable steps. Implement them, add regression tests and run the relevant lint, typecheck, test, build. For UI check keyboard, accessibility and states on Windows and macOS.
Do not publish, do not send external messages and do not change production.
Record facts, checks, gaps, rollback and the readiness decision in docs/desktop/progress/P16.md.
Do not move on to the next phase. In the answer give the result, changed files and unchecked conditions.
```

## P17

### Teams and extended formats

**4–8 wk.** · Dependencies: P12, P14. S30. A separate product hypothesis.

```text
Work in the Genyxo repository. Execute only P17 "Teams and extended formats".
The client stack is Tauri 2 + Rust, React + TypeScript. Separate team queues by organization, role and account. Check the prohibition of reading and stopping another's task through IPC and API, including a revoked role.
Read the AGENTS.md for the area, manifests, lockfile and docs/desktop/{README,architecture,design,phases}.md.
Check dependencies (P12, P14) and the current git status. Preserve other people's changes.

Check demand for joint review and Office formats. At first take one format and one scenario, for example approval of an XLSX report without executing macros and external links. Introduce author, reviewer and observer roles through the existing server mechanism. Implement an access check for each object, approval version, revocation and audit. Document preservation of formulas, styles and export limitations. On data loss allow only export of a copy. Do not perform real mailings.

Genyxo Desktop settings
Check organization roles, payment and data export. Show values blocked by policy with the reason. Revocation of rights must close an open conversation.

Genyxo Desktop interface
Check access after move, fork, role change and restore from archive.
Add author and reviewer rights to Outputs and Changes. State who approved a particular version. Separate personal pins and shared project results.

Acceptance criteria
Two workspaces do not see each other's documents. Editing resets approval. Role change, revocation, a damaged file and preservation of the original are checked. Role revocation closes an open result, clears thumbnails and prohibits approving the old version.

Break the work into small verifiable steps. Implement them, add regression tests and run the relevant lint, typecheck, test, build. For UI check keyboard, accessibility and states on Windows and macOS.
Do not publish, do not send external messages and do not change production.
Record facts, checks, gaps, rollback and the readiness decision in docs/desktop/progress/P17.md.
Do not move on to the next phase. In the answer give the result, changed files and unchecked conditions.
```

## Prompt for continuing an interrupted phase

```text
Open docs/desktop/phases.md and the last record in docs/desktop/progress.
Determine the unclosed phase by the dependencies and the actual state of the files.
Match each criterion with a test or observation. Do not repeat already passed
checks without a reason. Continue the remaining permitted steps of this phase.
On a conflict preserve user changes. Do not open the next stage,
do not publish and do not perform real paid or external actions without permission.
Update the results record and state what remains to be checked on each OS.
```
