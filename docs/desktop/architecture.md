# How to structure Genyxo Desktop

[Project documentation](../README.md) · Design decision for Desktop. Check the presence of routes and permissions against the current backend.

[Overview](README.md) · [Screens](design.md) · [Phases and tasks](phases.md)

## Decision for the first release

A new client in `apps/desktop`. One interface and one contract with Genyxo for Windows and macOS. Linux joins after stabilization. First check the full path in the installed application on both OSes. The decisions below are design decisions; the application code has not been created yet.

We settle on [Tauri 2](https://v2.tauri.app/concept/architecture/) and Rust. React runs in the system WebView. On Windows check WebView2, on macOS WKWebView, then WebKitGTK on Linux. In P01 measure the packaged client, IME input, streaming output and lazy loading of the editor on both OSes. [Capabilities](https://v2.tauri.app/security/capabilities/) define a window's access to commands. Check object authorization separately.

| Area          | Choice                                                                                                  | How to limit complexity                                                                                                                                                                               |
| ------------- | ------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Build         | pnpm workspace, Turbo, TypeScript strict, Vite, Tauri CLI 2, Cargo, Rust stable                         | Check compatibility of the chosen versions, SQLite packaging and signing on two OSes. Take Node for development from the root manifest. Pin Cargo.lock and the Rust version.                          |
| UI            | React 19, CSS Modules, Genyxo semantic variables, accessible `@genyxo/ui` primitives, Lucide            | Audit the dependency of shared components on Tailwind and web-only code. Connect the needed style layer, do not carry over Next.js, SSR or the whole web client.                                      |
| State         | TanStack Query for account, history and projects. Zustand for panel sizes and selection                 | Drafts and the log are stored separately. A message has one owner. After the stream ends, replace the temporary record with the server one by ID, refresh history, balance and the conversation list. |
| Text and code | Markdown with sanitized HTML, local CSV viewing, Monaco Diff Editor or a compact text diff before P08   | Load the editor and its workers on demand. Provide a linear variant for screen readers. An interactive terminal is not needed for the first release.                                                  |
| Device data   | SQLite in the host process, FTS5 when present in the build for permitted texts, result files separately | First check the rusqlite and FTS5 build on both OSes. Version the schema. Store secrets outside the DB, protect the encryption key of local sensitive data with OS facilities.                        |
| Cloud         | Existing NestJS/Fastify, TypeORM/MySQL, current model and accounting services                           | Do not create a second billing, a new ORM or queue. Touch BullMQ and Temporal only with proven necessity. Long processes need a running host.                                                         |
| Quality       | Vitest, Testing Library, Playwright, axe, the project's server tests, native smoke tests                | A browser test does not prove correctness of signing, system dialogs, IPC or Keychain.                                                                                                                |

## What is confirmed in the sources

Paths in the table are relative to the controllers. The public origin, prefix, proxies, versions and availability on a real test environment require checking. In P00 record a snapshot of the contract and the owner of each gap.

| Code                                                                                                                                                               | What can be relied on                                                                                                                            | Mandatory check                                                                                                                                                                                                                           |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [AuthController](../../apps/backend/src/auth/auth.controller.ts)                                                                                                   | `auth/login`, `auth/session`, `auth/exchange`, `auth/logout`, cookie session                                                                     | The web marker cannot be treated as a bearer token. Check the available native flow, revocation and expiry. The existence of exchange does not prove PKCE support.                                                                        |
| [ChatController](../../apps/backend/src/chat/chat.controller.ts)                                                                                                   | `GET chat/projects`, `GET chat/conversations`, `GET chat/history/:id` with before/limit and X-Has-More, `POST chat/route` and `POST chat/stream` | Record anonymized SSE examples of an ordinary response, route, conversation, token, done and errors. Clarify authorization for each object, price and attachment limits.                                                                  |
| [WorkspaceController](../../apps/backend/src/chat/workspace/workspace.controller.ts)                                                                               | `GET chat/workspace/generating`, `POST chat/workspace/stop`                                                                                      | Leaving the page does not stop generation. Check permissions, the stop/done race, behaviour after a restart and with several instances.                                                                                                   |
| [WorkspaceService](../../apps/backend/src/chat/workspace/workspace.service.ts) and [DTO](../../apps/backend/src/chat/dto/send-message.dto.ts)                      | clientRequestId of length 8–64 from ASCII letters, digits, hyphen and underscore. There is handling of complete, processing, failed              | Only some fields go into the request fingerprint. Mode or parameters must not be changed under the same ID. Check the availability of claimRequest in the environment, the absence of a second payment and the policy for stuck requests. |
| [Agent](../../apps/backend/src/chat/agent/agent-tools.ts), [chat service](../../apps/backend/src/chat/chat.service.ts), [browser](../../apps/browser/package.json) | Server tools, a step plan and a browser service already exist                                                                                    | Check the real events and available providers. The server browser does not get rights to a local folder.                                                                                                                                  |
| [SDK](../../packages/sdk/src/client.ts), [contracts](../../packages/contracts/src/client.ts), [components](../../packages/ui/src/index.ts)                         | The SDK works with a Gateway key and `/v1/messages`. Contracts and UI can be extended based on audit results                                     | For a consumer session use the account API. Do not ask the user for a Genyxo API key. Do not assume Gateway resume support in chat/stream.                                                                                                |

## Division of responsibility

```text
apps/desktop/
  src/            React, navigation, messages, result viewing
  src/bridge/     typed calls and subscriptions
  src-tauri/      Cargo.toml, tauri.conf.json, capabilities/
  src-tauri/src/  Rust commands, policy, network, SQLite, Tokio scheduler
  executors/      isolated processes for permitted tools
  tests/          contract fixtures, UI and installer scenarios
```

The UI passes an intent, for example "show the changes of task 42". The bridge module provides specific methods, without a general send, fetch, exec or arbitrary path. The Rust handler checks the source, window, schema, size, active session, profile, project, permission and data freshness. The host performs a limited operation. Only the server determines ownership of remote objects, permissions, available models and charges. A process-isolated host is useful for responsiveness; by itself it does not restrict OS rights.

- Local resources, a strict CSP and minimal permissions for each window. Do not provide IPC to remote content. Block navigation and new windows by default. Do not execute commands, HTML and links from answers automatically.
- For interactive sign-in prefer the system browser and Authorization Code with PKCE S256, state, a one-time code and an exact redirect. Use an existing compatible flow, otherwise agree on a minimal server extension with a short TTL. Do not embed a shared client secret. Check callback interception and replay, cancel, two open sessions, logout and device revocation. The basis is [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252).
- Secrets are accessible only to the Rust core. Use Keychain on macOS and a protected store with DPAPI on Windows. On Windows this is not protection from all processes of the same user. When a reliable store is unavailable, disable persistent sign-in. On Linux reject a plaintext fallback.
- Server requests are allowed only to the configured trusted API. Check redirects separately. Client headers and a folder choice do not prove a server right to a project. An account change cancels subscriptions and blocks old events until the new profile opens.

## What needs to be checked or added on the server before launch

These are contract requirements, not claimed capabilities of the current version. In [ChatService](../../apps/backend/src/chat/chat.service.ts) the tool set and fallback models are formed on the server. The client cannot guarantee restriction of recipients with a single interface setting.

1. **P04, targeted stop.** Pass only clientRequestId to stop. The service matches it and conversationId through OR. With two runs of one conversation, the shared ID may stop both. A stopped = 0 answer does not prove completion. Check cancel routing between replicas.
2. **P04, reconciliation.** The proposal is a request status resource by the pair "authenticated user + clientRequestId" with a workspace check, outcome, message ID, amount charged and refunded, update time. It must survive a replica change. Reconcile the expense record with the billing source. Account for a failure between the charge and the start of generation. Add stable conflict codes for request mismatch, processing and a previous failure. Until confirmation exists, any ambiguous 409, break or AbortError means "Spend not confirmed". Prohibit automatic retry. A refund on cancel depends on server policy; it cannot be promised.
3. **P05, context transfer.** A restricted mode confirmed by the server is needed. Pin the permitted recipient, disable unpermitted fallbacks, plugins, search, memory, code execution, schedules and other tools. Apply the restrictions also to the history of a conversation with local data, reopening from web and every next step. Do not release such information into an ordinary chat. If history isolation cannot be ensured, set aside a separate restricted stream without shared saving. A provider refusal returns an error before the recipient changes. Without this guarantee only local viewing works; transfer is blocked.
4. **P06, budget.** The local limit blocks the next call. To promise a hard limit, the server must atomically check the remainder and reserve the cost by run key before calling the model. An unknown price prohibits an autonomous step. On retry or cancel, reconcile the actual charge once. Introduce API changes compatibly, with separate flags and negative permission tests.

## Lifecycle of one task

1. Save the intent and a unique taskId. A task links a project, conversationId, local folder, selected sources, credit limit and result. Genyxo combines the conversation and documents. Code keeps a separate development session. Choosing a file changes the context of the current conversation without changing mode. New rights always require a separate decision.
2. Assemble locally a list of permitted fragments. Show names, ranges, the recipient and the cost, or an honest "price unknown" mark. Before sending, allow any fragment to be excluded. Fix a snapshot and its version. Permission to read a file does not permit sending its contents.
3. For each paid call, save a new clientRequestId and an immutable request before transmission. Receive the POST stream, parse UTF-8 and SSE by event boundaries. Batch tokens locally for redraw. Store observable actions and results, without the model's hidden reasoning.
4. In P06–P09 the client itself drives a short sequence "choice → request → proposal → check". If the server does not support local tools, request a structured proposal only through the P05 restricted mode. Validate the schema and check against the sources. Leave an invalid answer as text. An automatic loop will later need versioned proposals, tool responses, deduplication and a server budget.
5. The "Stop" command blocks the next local actions, stops the running process and calls the server stop. A lost connection moves the task to "Checking status". Reconcile generating, history and balance. A received done takes priority over the local assumption of cancellation. On 409 processing wait for the original request, on failed offer a new paid request only explicitly. Do not repeat a side effect after an undetermined outcome.
6. Show changes, skips and checks. Apply only the approved set to the same input version. After a partial selection, mark the previous tests stale. Finish with the actual result, check status and the available way to undo.

```text
draft → preparing → awaiting_consent → running → review → applying → completed
running → stopping → cancelled | completed | reconciling
running | applying → reconciling → review | completed | failed | needs_attention
review → rejected | preparing
```

Task state is separate from the state of an individual model call. Several runs do not overwrite each other. In the first phase one mutating run per folder is allowed. When the window is closed, explicitly offer to stop or continue in the background while the process is running. After a full exit, local actions do not continue. Resumption starts with reconciliation, without automatic apply.

## Data, permissions and recovery

| Entity                      | Key fields and lifetime                                                                                                                                                             |
| --------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Profile / WorkspaceBinding  | A local profile by origin, accountId and tenantId if present. projectId and an opaque folderId. Do not synchronize absolute paths.                                                  |
| Task / Run / Event          | taskId, runId, clientRequestId, conversationId, status, limit and actual spend. Event uniqueness by runId and seq. Update status and log transactionally.                           |
| Grant / Source              | Scope, action, resource version, term, revocation. Bind a permission to the profile, task and action. Temporary permissions expire on a session change.                             |
| Proposal / Artifact / Check | Source and target fingerprints, selected parts, version, relative path, check and exit code. Large files are stored separately, only links in the DB.                               |
| Recovery                    | A preparation and apply journal per file, a protected backup copy and a deletion term. Propose 7 days for copies, 30 days for local history. Clarify the terms with the data owner. |

The user's local files remain the source of truth for code and documents. The server owns messages, balance and account. The local DB owns drafts, decisions and operation state. Clearly distinguish "delete the local copy" and "delete on the server". Do not index sensitive texts in unencrypted FTS. When cleaning, account for cache, SQLite journals, index, temporary files and backups. Access revocation stops future operations; fragments already transferred do not disappear from the server automatically.

| Action           | Default policy                                                                                                                                                                                                                                                         |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Open a folder    | System picker. Only the chosen root. Respect ignore, exclude secrets, keys, .git, dependencies and binaries. Check links, junctions, case, network paths and object substitution right while working with the file.                                                    |
| Transfer context | Preview of the exact data and recipient. Do not send the whole project. Removing a secret from the log does not replace filtering before sending.                                                                                                                      |
| Change a file    | Only a local draft before review. Version and scope check, a temporary file in the same folder, safe replacement without overwriting a parallel edit. If the OS does not allow guaranteeing this, export a copy.                                                       |
| Batch write      | A per-file journal and recovery after a failure. Several renames do not form a transaction. Rollback by the fingerprint of the current version; a conflict opens a comparison.                                                                                         |
| Run tests        | In the MVP only a verifiable diff and patch export. Later a separate isolated executor with a copy of the chosen snapshot, without host keys and network by default. Explicitly show the command, resources, writes and timeout. Without isolation, running is closed. |
| External changes | Push, PR, sending, deletion, publication, payment and a new recipient require separate confirmation of exact parameters. In the MVP these functions are hidden.                                                                                                        |

[Git worktree](https://git-scm.com/docs/git-worktree) separates working directories, but the repository stays shared. Do not treat it as a security boundary. Avoid executing local hooks, filters and external diff drivers when viewing an untrusted project. In the MVP build the patch from an explicitly chosen snapshot, including edits on disk not saved in Git. Editor buffers outside the application may be unknown. Never apply reset, clean or stash to the user's directory automatically.

## Compatibility and release

- First ship a backward-compatible server contract behind a flag that can be switched off. The old web client and the previous desktop must pass the tests. Close an unknown action type, show an unknown informational type without executing it. When there is no support, hide the corresponding tool.
- Check local migrations on an empty DB, N−1, a damaged copy and with insufficient space. Save a restorable snapshot before migration. For rollback use a compatible build or recovery with export of new data. Perform server changes as a separate expand → migrate → contract step when there are consumers.
- Two clean CI environments from P01. Target variants for evaluation are Windows 11 x64 and macOS arm64. Include Windows ARM and Intel Mac after a demand check and a separate run. On macOS check system folder permissions, menus, keyboard shortcuts and reopening the window. On Windows check installation without an administrator, long paths, file locking and scaling.
- Before the closed beta prepare keys outside the repository, installer signing and [macOS notarization](https://v2.tauri.app/distribute/sign/macos/). Check the authenticity of the package and update metadata, the prohibition of arbitrary downgrade, interrupted download and recovery. The public release starts on both OSes simultaneously, after joint acceptance. Recommended waves within each OS are 5%, 25%, 100%. A failure of data, access or charges stops both.
- With consent, collect only technical events without texts, paths, tokens and sources. Measure time to first token separately from UI delay. Agree on publication, enabling telemetry and real paid tests separately.

## Desktop panel contract

Two modes are Genyxo and Code. Index window state by profile and session. Store the draft, permitted links, the active Files tab, the order of Activity sections and the reading anchor. On a profile change reset the local navigation stack. Moving into a project and forking do not inherit authority. A temporary session is excluded from saved drafts, the index and history. It needs a verified server storage contract. The local demo does not guarantee this.

In history store identifiers of available screens and tasks. Repeat navigation does not run commands. Recheck rights before showing. After sign-out clear the stack, result links and previews. Moving to another folder does not carry permissions over. The local branch in the interface is the chosen viewing base. Do not run checkout in the working folder when selecting it.

- **Environment and model.** One run configuration for the header, the message field and Environment. Get available models, reasoning levels and tools from a verified server contract. Record a snapshot of parameters at start. Changes apply to the next run.
- **Permissions.** Manual asks for a decision before a new tool. Auto acts within approved sources, recipients and budget. Read only prohibits mutations. Confirmation of writing, sending and payment is not granted by choosing Auto. Check permissions both on the server and before a local operation.
- **Panels.** Shared artifact and version identifiers link Recent artifacts, Library, Outputs and Changes. After saving, undo or revocation invalidate the corresponding records. The log shows calls and results available for checking, without hidden reasoning and secrets.
- **Controlling a task from another device.** A separate P14 flag. Binding to a user and device, one-time pairing with local confirmation, a term, a list of permitted commands, idempotency, revocation, a visible indicator and a log. The first operations are status and stop of a selected task. A remote client cannot expand rights, confirm a data transfer, run an arbitrary command or take control of the OS. On a disconnect, do not execute deferred commands without a new check. Before enabling, an independent review of rights and revocation scenarios is needed.

## S45–S57 settings boundaries

In the mockup, preview/settings.js holds the catalog and temporary values. In the application, store device, profile, project and organization settings separately. First get the available capabilities and policy restrictions. An organization or OS prohibition cannot be lifted by a local toggle. Changing a preference does not give the right to read files, execute code, record voice, send or pay.

Local values need a schema version, migration, reset and rollback. For an account, check the owner and role on the server, handle concurrent writes by version, update the profile and current session cache. Revoked rights apply immediately. Do not store payment service permissions, access keys and tokens in the shared catalog. Perform real payments and sign-in through the verified interface of the corresponding provider. Read system settings through a narrow IPC with a re-read after a change.

Search indexes interface labels and descriptions. Do not include the values of user instructions, keys, paths, personal data and payment details in the index, telemetry and diagnostic reports.

## Manager and load

Rust keeps one queue per device for all windows of a profile. The WebView receives a snapshot and batches of changes with a sequence number. On a gap, request a snapshot. One agent does not require a new window. In Tokio limit concurrent work, move blocking operations out of the event loop. Running code needs separate OS isolation.

| Profile     | Local tasks | Browsers | Builds | Indexing |
| ----------- | ----------: | -------: | -----: | -------- |
| Eco         |           2 |        1 |      1 | Minimal  |
| Balanced    |           4 |        2 |      1 | Adaptive |
| Performance |           8 |        4 |      2 | Full     |

These are starting maximums. A browser and a build also occupy a local slot. Take all required slots atomically, return them on error and cancel. When a limit is lowered, hold new starts until resources are freed. When memory is short or on battery power, reduce background load. For one interactive desktop allow a single input. Cloud execution requires explicit consent to the transfer.

The server checks the owner of each runId, the right to act, tree depth, cost and account, model and tool limits. Distribute the queue fairly between accounts with a reserve for chat. Apply idempotent commands and reconciliation after reconnection. Cancelling a parent blocks new branches and waits for confirmations from descendants. Separately measure queue wait, UI delay, CPU, process tree memory, errors and expenses. 100 × 5 means 500 logical tasks. Test ordinary chat and Temporal separately, then together on a test environment with a provider imitation.
