# Workspace interaction contract

[Design system](docs/design/README.md) · [Visual direction](DESIGN.md) · [Browser tests](apps/web/tests)

Treat each rule as expected behavior. For a change, identify the owning component and reproduce the affected state. Record the test, viewport, input method and any remaining gap. A documented expectation alone does not establish test coverage.

## Account settings extension

`/profile` uses hash-linked sections and explicit saves for profile and personalization. Unsaved edits prompt before leaving; failed requests preserve drafts and provide retry. A pending save blocks section navigation. Avatar uploads are validated, centre-cropped and compressed locally before persistence. Email remains a verified sign-in identity; changes go through Support. Billing payment methods use Stripe Billing Portal / PaymentMethods APIs and active sessions use owner-scoped session inventories (see Active account sessions below); unsupported MFA and passkeys are never simulated.

Profile identity, balances, referral links and ledger pages come from authenticated owner-scoped APIs. The transaction filter is server-side with bounded pagination; usage aggregates approved SPEND entries into 7/30/90 UTC days and exports those same rows to CSV. No extrapolated percentages or synthetic graph points are displayed. Zero-cost requests remain visible as requests. Ledger precision is decimal; previously truncated amounts cannot be reconstructed.

Password changes verify the current credential, reject bcrypt-equivalent credentials and revoke every session. Revocation versions are stored in MySQL and checked on the primary on each HTTP authentication and socket connection. Existing notification sockets disconnect when sessions are revoked. The app confirms sign-out; successful password changes and global sign-out return to sign-in. Personal instructions and response language use the workspace preference record and enter chat context independently of memory.

Verification: `apps/web/tests/behavior.spec.ts` and the backend specs under `apps/backend/src/profile` cover the account flows; profile tables change only through migrations in `apps/backend/src/database/migrations`.

### Lists, data and time in settings

The site and the desktop app share these rules. Search, filters with counts, sorting, columns and grouping come from `apps/web/src/fsd/shared/lib/record-view.ts`.

- Every list has search, filters with counts and one reset, sorting both ways, a choice of columns, a three-dot menu that also opens by right click, and selection with Ctrl, Shift and Ctrl+A. The view is remembered in this browser or on this computer. On a phone a row becomes a card and numbers keep their labels.
- An action that can be reversed runs at once and offers Undo. Deleting chats or files, clearing time and signing out ask first and name the number of items.
- An unknown section address opens the closest known one. Each section names the browser tab. A section that fails shows its own retry and leaves the others working.
- Nested pages live in the hash (`#data/shared`, `#security/sessions`) and have a Back button. Settings search opens them and marks the row.
- Data: shared chats, files, ratings, export and account deletion. Export reads the account page by page into one JSON or Markdown file; an incomplete export is an error, never a short file. Files are listed with their texts, binary contents are not included.
- Account deletion needs the account email and waits 14 days. It can be cancelled from the site or the app. Purchase invoices stay with the name and billing details but without the email, for as long as tax law requires, and the confirmation says so. Administrators cannot delete their account this way.
- Abilities: a tool that is off and a blocked site are refused on the server, not only hidden. The closest site rule wins.
- Time balance is counted only on the device while the page or window is active and is never sent.
- The settings file has no passwords, keys, drafts or chats. Unknown keys in an opened file are ignored.

Verification: `apps/web/tests/settings-sections.spec.ts`, `apps/desktop/tests/settings-data.test.mjs`, `apps/desktop/tests/settings-browser.mjs`, `apps/desktop/tests/record-view.test.mjs` and the specs in `apps/backend/src/account-data`.

Scope: `/chat`, `/c/[key]`, `/library`, `/maps`, `/plugins`, `/scheduled`. Existing marketing/authentication have their own maintained behavior. The shared workspace layout preserves sidebar DOM, scroll and composer drafts across section navigation.

## Answer formatting

The site and the desktop app read the same Markdown and draw the same blocks. The reference answer is `apps/desktop/tests/format-sample.md`; both test suites render it.

- Text: headings, nested and task lists, quotes, callouts (`> [!NOTE|TIP|IMPORTANT|WARNING|CAUTION]`, with an optional title), foldable `<details>`, footnotes, `==highlight==`, `H~2~O`, `m^2^` and `<kbd>`. Every other HTML tag is shown as text and never runs.
- Formulas: KaTeX with mhchem. A formula that cannot be read shows its LaTeX. A display formula has a "Copy LaTeX" button.
- Code: highlighting for both themes, the file name when the block has `title="…"`, copy, wrap, save, and folding of long blocks. A terminal block copies its commands without the prompt or output. Highlighting uses Shiki's JavaScript engine: the CSP does not allow WebAssembly and must not be loosened for it.
- Data: Markdown tables and `csv`/`tsv` blocks become sortable tables. `mermaid` becomes a diagram; one that cannot be drawn shows its code.
- While an answer is being written, unfinished marks stay hidden and a diagram is drawn once its block is closed.

## Canonical UI Map

| Capability     | Canonical owner                                                              | Source of truth                               | Allowed variants                                                           | Verification                                         |
| -------------- | ---------------------------------------------------------------------------- | --------------------------------------------- | -------------------------------------------------------------------------- | ---------------------------------------------------- |
| Select/Listbox | Native select for short form choices; WorkspaceSearch for remote chat lookup | API metadata and workspace provider           | Styled native mobile picker, keyboard Spotlight listbox                    | workspace-pages.spec.ts; workspace-shell.spec.ts     |
| Date           | sidebar-groups.ts and Intl with saved IANA timezone                          | Conversation lastActivityAt                   | Calendar headings; native scheduled time input only when runtime available | workspace-sidebar.spec.ts DST case                   |
| Form           | WorkspaceDialog plus page-tools Field/FormFooter; inline sidebar rename      | API response; local draft until explicit save | Project form, skill form, inline rename                                    | workspace-pages.spec.ts; workspace-sidebar.spec.ts   |
| Scrollbar      | workspace.css and existing chat composer scrollbar                           | Runtime theme tokens                          | Thin scrolling regions with stable gutter; composer overlay geometry       | workspace-responsive.spec.ts; chat-workspace.spec.ts |
| Toast          | WorkspaceProvider notify / WorkspaceLayout live region                       | Actual action result                          | Success, info, error; actionable errors remain inline                      | workspace-pages.spec.ts failure/retry                |
| CRUD           | workspaceRequest + authenticated WorkspaceController                         | Owner-scoped server repositories              | Library, folders, projects, memory, skills, private configurations         | workspace.service.spec.ts; workspace-pages.spec.ts   |

## Persistent and transient state

Server: conversation metadata, preferences, project files/instructions, explicit memories, library, preset versions and encrypted private connection configuration. Local per-user storage: expanded project IDs. Local presentation storage: collapsed width. Composer draft and scroll live in the mounted workspace. New chat creates no server row before first send. Network retries reuse a request key. A processing request linked to a conversation reconnects instead of recharging.

## Accessibility and motion

Dialog uses native focus containment, Escape, focus return and a reference-counted body scroll lock. Mobile drawer makes background inert and restores focus/overflow. Menu supports arrows, Home/End and Escape. Rename supports F2, Enter, blur and Escape. Search supports Ctrl/Cmd+K, arrows and IME composition. Desktop collapse is Ctrl/Cmd+Shift+S. Reduced motion disables decorative transitions; keyboard focus remains visible. Skeletons preserve loading geometry.

## Honest availability

Public conversation sharing is implemented via revocable share links (`/share/[token]`). Unconfigured scheduled execution and external plugin adapters expose their actual availability; storing API configuration never claims that a provider is connected. No simulated AI responses or unconditional success states. Real provider/DB integration must be verified in a configured test environment before release.

## Workspace control follow-up

`WorkspaceIcon`, `WorkspaceMenu` and `WorkspaceTooltip` in `shared/ui/workspace.tsx` own icons, menu positioning/toggling and tooltips for all workspace screens. SVG geometry is served from the local sprite; source provenance is recorded beside it. Hover motion is local CSS, active only under a fine hovering pointer, with a 0.64s sequence followed by rest until the next 8s cycle. Reduced motion suppresses animation. Menus ignore trigger pointerdown and consume the subsequent trigger click before React can reopen them; Escape restores focus. Overview prefers the right side and falls back inside narrow viewports. Tooltips are attached to the actual control through aria-describedby, remain mounted for 140ms exit, clamp using measured dimensions, dismiss on scroll/resize/Escape and never overlay an expanded trigger menu. Verification: workspace-controls.spec.ts plus the existing workspace browser suite.

## Canvas

`widgets/canvas` owns the side panel that previews and edits code and documents. Any code opens it by dispatching `genyxo:canvas-open` with `{ content, language, title? }` (`openCanvas` in React). The chat controller adds "Open in canvas" to code blocks and to the answer menu, and attaches a card plus an automatic open for a finished answer whose largest HTML, SVG or React block has at least 12 lines.

HTML, SVG, CSS, JavaScript and React (JSX/TSX via React 18 UMD and Babel standalone from jsDelivr) render in an `iframe` sandboxed with `allow-scripts allow-forms allow-modals` and without `allow-same-origin`, so preview code cannot read the session token. Console output and runtime errors are forwarded by `postMessage` and accepted only from that frame. Markdown renders with `marked` and DOMPurify. Edits stay in the panel until "Save to Library", which creates a document once and updates the same item afterwards. The panel resizes by pointer (360px to 72% of the viewport, stored per browser), expands to full width, closes with Escape and closes on New chat. Below 1024px it overlays the chat; below 768px it is a full-screen sheet. Verification: Playwright script with a mocked `/chat/stream` covering auto-open, live React render, edit, console, Escape and the document view at 1440px and 390px.

## Composer add menu and voice

`widgets/chat/ui/ComposerPlusMenu.tsx` replaces the legacy attachment popover in the workspace. Uploads, camera photos (touch devices), Library items and sketches (`SketchDialog`) all enter the controller's existing pipeline by setting `#fileInput.files` and dispatching `change`, so limits and previews stay in one place. Model shortcuts change `#modelSelect`; projects use `setActiveProjectId`; skills dispatch `genyxo:workspace-preset`. The menu filters as you type (search field focused on fine pointers only) and drills into Library, Project and Skill pages; Backspace returns to the root.

Voice conversation (`widgets/chat/model/voice-session.ts`, `VoiceMode.tsx`) needs a signed-in account; guests get a sign-in notice. The microphone (echo cancellation, noise suppression, auto gain, plus a ×1.8 input gain) feeds a MediaRecorder and a level meter; voice-activity detection ends a phrase after 0.9 s of silence. `POST /api/chat/voice/transcribe` sends the phrase to Gemini (`VOICE_TRANSCRIBE_MODEL`, default `gemini-3.5-flash-lite`), which returns the text in the spoken language plus its BCP-47 code — any language, Ukrainian included. The text is submitted through `#chatForm`; streamed reply sentences go to `POST /api/chat/voice/speak` (`VOICE_TTS_MODEL`, default `gemini-3.8-flash-lite-tts`, voice `VOICE_TTS_VOICE`) with that language and play in order, the first sentence alone for a fast start; browser speech is the fallback. The stage shows the detected language. Tapping the orb interrupts playback and generation; Mute disables the track and recording; End releases the microphone and audio graph. Verification: `chat-features.spec.ts` (fake microphone, mocked endpoints) and a live run that fed a Ukrainian WAV as the microphone.

## Failed answers

When the model fails before answering, `ChatService.rollbackFailedTurn` deletes the saved question and, if the request created the chat, the chat itself; the SSE error event carries `rolledBack` and `conversationId` (`null` when the chat was removed). The client keeps the question bubble, shows an inline error with a plain-language reason, **Retry** (re-sends the same text and files) and **Edit** (returns them to the composer), and clears the URL id when the chat was removed. Credits are refunded as before. Before the first word, any failure or silence of a model (20 s, 35 s for a paid model or a turn with files) hands the turn to the next free model in `QUALITY` order, smartest first, until one answers or 285 s have passed; own-key models are never replaced, and an unreadable file goes only to Gemini models. Each handover streams the step "X did not answer, asking Y". While waiting, Desktop and web never show a bare "Thinking": the line names the model being asked, then the heading of its current thought, says when the wait is longer than usual, and Desktop counts the seconds. A stream the user stops is not rolled back, whatever error the provider library throws: the question stays, and credits return when no answer was saved. Verification: `chat.service.spec.ts` rollback cases, `chat-tools.spec.ts` stopped answers, `chat-features.spec.ts` failure/Retry/Edit, and the live failing-model test.

## Models, Auto and tokens

The catalogue lives in `pricing.service.ts` and the site's `entities/chat-model`; `pricing.service.spec.ts` fails when ids, names or credits differ, or when a long paid answer (20k tokens in, 8k out) would not fit into what its credits bring. Ids that left the catalogue keep working: `RETIRED` maps each to its successor. Families follow the model id (`chatModelFamily`); "More models" holds only vendors with a single small model. Families go by popularity (`FAMILY_ORDER`), models inside a family from the smartest to the weakest. Every paid line (Opus, Fable, Carbon and so on) appears once, in its newest version; the spec checks it.

Auto rates a message as easy, medium or hard by fixed rules (`routing/difficulty.ts`) and takes the first rested model from the table of its preference (Cheaper, Balanced, Smarter). Auto picks paid models only when the person switched on **Use credits** under Auto (`preferences.autoCredits`, one setting for the site and Desktop). The switch shows only to people who have bought credits and still have at least 5. Then harder messages go to `PAID_PICKS` within the balance; easy ones, voice, agent mode, Code, research, documents and very long texts stay free. When credits run out, Auto goes on with free models by itself. A model that ran out of its limit, is overloaded or timed out rests for as long as its reason asks (`routing/model-health.ts`, shared through Redis). In Balanced and Smarter a free model that is silent for 5 s gets a rival; the first to speak answers and the other is stopped. An empty answer goes one level up. An answer cut at the length limit continues by itself, twice at most.

A turn sends only the tool groups the message needs (`turn/tool-choice.ts`) plus `genyxo_more_tools`, which connects the rest. Fixed instructions come first; the language and the time go after the question, so providers can cache the start.

A paid request never costs more than its credits bring (`routing/spend-guard.ts`). A credit is worth the cheapest pack price less the referral reward, payment and provider fees; one request may spend 86% of that. The guard limits the length of every step from the real size of the request, shortens tool results, keeps room for the final answer and makes OpenRouter refuse providers dearer than our price. A request too long for its price goes to a free model and the credits come back. Stop, a plan and a switch of model keep only the credits for the tokens already used.

## Plan first

A big task (a site, an app, a presentation, a report, three or more jobs in one message) starts with a plan instead of the work: `turn/plan-first.ts` in chat, the agent guide (`code-agent.ts`) in Code. The model answers with one sentence and a `genyxo-plan` block; no tools are sent, and a paid model charges only the tokens of the plan. Under the plan are two buttons, **Start on the plan** and **Change the plan**; the second puts the start of the request in the field. They show only under the latest answer. Small tasks, questions, "without a plan", voice, scheduled tasks, research and Code goals skip the plan.

After the start the same steps move to the answer that does the work: a filled circle with a tick is done, a spinner is the current step, a dashed circle waits. The model marks progress with `{"done": n}`; the marks never show in the text, copies or files. In Code an offered plan stops every action until the user answers.

A file goes to the first model whole when it fits. After the answer a short note about it is saved with the message; later turns get the note, the outline and the parts about the question, and any model can read more, or look at a picture again, with `genyxo_read_file`. Long chats are summarised after the answer, not before the next one. In Code only the latest guide and the last four command results stay whole.

`CHAT_OFF` on the backend switches parts off, separated by commas: `tools`, `race`, `files`, `summary`, `plan`. The admin AI report shows the cached share per model and why models did not answer; no chat text is stored for it. Verification: `spend-guard.spec.ts`, `plan-first.spec.ts`, `chat-plan.spec.ts`, `plan-steps.test.mjs`, `routing.spec.ts`, `model-router.spec.ts`, `tool-choice.spec.ts`, `file-notes.spec.ts`, `chat-tools.spec.ts`, and `code-output.test.mjs` in Desktop.

## Submenus

Nested choices use `WorkspaceSubmenu` (shared/ui/workspace.tsx): a menu item that opens a glass flyout beside itself on hover (70 ms intent delay), focus (→, Enter, Space) or tap, flipping to the left when the right edge has no room. While the pointer travels from the item toward the flyout it stays open inside the "safe triangle" (exit point to the flyout's near edge); leaving that triangle closes it after 90 ms. ← and Escape close the flyout and return focus to its item; keys inside the flyout never reach the parent menu. Flyouts are portalled and marked `data-ws-submenu`, which the parent menu treats as inside. No menu uses a "back" row. `WorkspaceMenu` placement `auto` opens below when the content fits, otherwise above, otherwise on the roomier side with a capped height; `positionTarget` lets the add menu sit against the whole composer. The model picker closes with an exit animation after a choice and expands provider groups in place with a height animation.

Dictation (the composer microphone) uses the same `POST /api/chat/voice/transcribe` for signed-in users: click to record (×1.8 input gain, 2-minute cap), click again to stop; the button shows a breathing ring while recording and a spinner while Gemini transcribes, then the text is appended to the draft in the language spoken. Guests are asked to sign in.

Reply language: every chat turn carries a system instruction to answer in the language of the user's latest message. When that message is too short to tell ("hi", "ok", code only), the answer uses the user's usual language: what their earlier prompts were written in counts most, then the country from the CDN header (`cf-ipcountry` and similar; absent on localhost), then `navigator.languages`. Voice transcription gets the same hints plus the language the call has been in, so close languages (Ukrainian, Russian, Slovak, Polish) are not confused; Cyrillic transcripts are never labelled with a Latin-script language.

Voice turns are sent with `voice: true` and the spoken `language`: replies are short and conversational (one sentence for greetings), skip markdown, and start without extended reasoning. When the user asks for code or a file in a call, the assistant says one sentence, the file appears in the chat, and the voice says "I've put the file in the chat" in the spoken language instead of reading the code.

Voice calls run on Gemini Live: the browser gets a single-use token from `POST /api/chat/voice/live` (model, voice, instructions, language hints, recent chat turns and the `create_file` tool are fixed in the token, so the API key never leaves the server) and streams the microphone to Gemini as 16 kHz PCM over a WebSocket; the reply streams back as 24 kHz audio and starts about a second after the user stops talking. Gemini detects the end of speech and handles barge-in; while the model talks, quiet input is sent as silence so its own echo does not interrupt it. The reply's transcript streams into a chat bubble, files the model makes through `create_file` appear as file cards, and each finished exchange is saved with `POST /api/chat/voice/turn` (creating the chat on the first turn). If Live cannot start, the call falls back to record → transcribe → chat → speech.

Voice stage: the orb, a quiet uppercase status line (Listening, Thinking, Speaking, Microphone muted) and one caption that crossfades; no pills. The call controls hold a voice picker: a glass menu of Gemini's prebuilt voices (eight featured, the rest under "More voices"), each with a tone, a gradient mark and a preview button; the header says which language replies use. The choice is saved per browser (`genyxo.voice`) and sent with every speech request. Free Gemini keys allow few speech requests a day: the server tries the next TTS model when one hits its quota, and once all are used up the browser's best natural voice speaks immediately for ten minutes instead of waiting on the server.

Files: a fence labelled ```lang file=name.ext renders as a file card (type tile, name, kind · lines · size) with Open (canvas), Show code (folds open), Download (saved under its own name) and Copy. Consecutive files share one bordered list.

## Search and filters

Projects, Scheduled, Library and Code open search from a magnifier button or `Ctrl+F`; `Esc` closes it, and it stays open while it holds text. The plugin and skill catalogs keep the full-width search pill. Next to search is one round filter button (`pages/workspace/ui/filter-menu.tsx`, on desktop `FilterMenu` in `ui.tsx`). Its menu holds single-choice sections: what to show, then how to sort. The first option of a section is the default; any other choice puts a dot on the button. The menu closes after a choice. When nothing matches, the page says so and offers **Reset**, which clears the search and the filter but keeps the sort order.

| Page              | Show                            | Sort                          |
| ----------------- | ------------------------------- | ----------------------------- |
| Scheduled         | Status, Recurring or One-time   | Next run first, Name          |
| Library           | Type (site only)                | Newest first, Name            |
| Projects          | Active, Archive                 | Last updated, Created, A to Z |
| Plugins           | All, Connected, Available, Soon | Popular first, Name           |
| Skills, **Yours** | All, Switched on, Switched off  | Newest first, Name            |

The skills directory tabs keep search only, because skills.sh sets their order. In Plugins any choice other than the defaults replaces the category sections with one result list. A status filter in **Yours** hides skills without a switch.

Pinned tasks, plugins, skills and projects come first in any sort order. Pins belong to the account, so the site and the desktop app show the same ones; pinned Code folders stay on that computer. The Plugins page and **Yours** in Skills show at most four recommendations, only ones that can be added now, and hide them while a search or filter is active.

Files Genyxo writes (documents, presentations, spreadsheets) appear in the library on their own and are kept as one entry per file, whatever the number of versions. On desktop they open for editing in the side panel; the site shows a card in the answer with downloads: PDF and Word, PowerPoint and PDF, Excel and CSV. The link works only for the signed-in owner, so the site offers no **Share** for them.

The spreadsheet editor keeps values, formulas, formats, column widths, the frozen header and the row order in the file. A column filter only hides rows on the screen: it is not saved and does not change the download. A formula with an error shows its code in the cell and the reason in a tooltip. The presentation editor draws slides in the same boxes the server uses for PDF and PowerPoint; long text shrinks to 40%, after that the slide says there is too much text. Saved styles (three colours and the weight of headings) stay on that computer. During the show `→`, `Space` or a click go forward, `←` or a right click go back, `N` opens the notes on the same screen, `Esc` ends the show.

Library items can be selected together. The bar at the bottom adds them to favorites, adds documents to a project, or deletes them after a confirmation.

Going back to a list restores its search, filter, sort and scroll. Every nested page has a **Back** arrow.

## Main search

Desktop composer: the round button on the right has one job at a time. An empty field shows Voice chat, any text or file turns it into Send, a running answer turns it into Stop. `+`, `@` and `/` open the same menu; `@` lists project files, plugins and chats, `/` lists actions and skills. `Esc` closes the menu and leaves the typed text. In Code the strip above the field sets the place, folder and branch, and the control next to `+` sets agent permissions for that folder. Full access always asks through a system warning.

The ring next to the model shows how full the context is: calm below 70%, orange from 70%, red from 90%. Its popover lists what takes the space and offers **Compact now**. Compaction near the limit is automatic and keeps the goal, decisions and files. Voice chat opens full screen from the round button and shrinks into the composer on `Esc`; it also shrinks when an action waits for confirmation, because only a button can confirm it. Reduced motion keeps the sphere almost still and replaces travel with a fade.

Desktop chat: a chat can work in a folder like Code does. The **Project or folder** button above the field picks a project and a folder; agent permissions appear only after a folder is chosen, and changing or removing the folder rejects the actions still waiting. The chat stays in the usual list. The header holds the title (a click renames it, `Enter` saves, `Esc` cancels), the chat menu, the device with its state, Share, Activity and the side panel. It spans the whole window: the side panel starts below it. Chapters are short dashes at the left edge of the chat; hovering or focusing them opens a card with the start of the chat, earlier messages and every chapter, and the current one is highlighted. The chat menu is the same in the header, in the list and on right click; one letter chooses an item. Opening a chat marks it as read.

Under each answer: copy, new branch from here, chapter (a push pin), read aloud, ask in the side chat, and one **Rate the answer** button with good and bad in its menu; the last answer also has retry. A rating or chapter shows at once and returns to the previous state if saving fails. A branch copies the chat up to that answer and never changes the original. Under each own message: time, a new branch that starts before it with its text in the field, send again, edit in the field, copy; the original message never changes. **Copy link** opens the chat only for its owner; Share offers **Private** (only this account) and **Public** (anyone with the link); a public link is created only by choosing Public, and choosing Private removes it.

Desktop list: groups fold, chats move between sections by dragging or from the menu, and deleting a section keeps its chats. Sections belong to the account; the filter and folded groups stay on that computer. An active filter puts a dot on its button and offers **Reset filter** when nothing matches. The summary lists only steps that really ran.

Desktop Activity (`Ctrl+Shift+A`) replaces the summary in chats and Code. With the side panel closed it is a full-height column on the right; with the panel open, or in a window narrower than 1100 px, it is a card over the chat. It is never a tab. Its sections are Environment, Connectors, Changes, Background tasks, Subagents, Results, Sources; a section with nothing to show stays out. Connectors lists only connected plugins that were loaded into this chat, and offers **Reconnect** when one broke. Results are the files made in this chat, the same ones the library keeps; Sources are attachments and sites the assistant read. A click folds a section, dragging its header or the `…` menu moves it, **Hide** removes it and **Hidden sections** brings it back; the layout stays on that computer. Instructions separate the project file, private notes for the folder and account-wide rules. Folder memory is kept on the computer and can be read, edited, deleted and switched off. **Create PR** opens a window with the branch and files; nothing is sent before the person confirms there. Finished background commands stay until cleared, and a failure says so in words.

Desktop work log: thoughts, tool calls and agent steps live inside the answer, not in a panel. While the agent works the block is open and names the current step; a finished run folds into one line with time and step count, and a click opens it. A step that waits for permission keeps the block open and cannot be folded away. A plain answer without steps has no block.

Desktop send queue: while an answer or agent steps are running, `Enter` and `Ctrl+Enter` put the message in the queue instead of sending it. Queued messages stay under the chat and leave one at a time, each after the previous answer is finished. Each can be copied, cancelled back into the field, or sent at once with **Send now**, which stops the current answer first. After a stop or an error the queue waits for the person. A step waiting for a decision does not hold a new message. The queue lives only while the program is open, and leaving with a queue asks first.

Desktop subagents (Code only): the agent can give up to three study tasks at a time, six in a turn, to helpers that only list, read and search. Each is a separate paid message. A row in Activity opens the report, **Stop** ends one helper. Helper chats are archived and never appear in the chat list.

Desktop side panel: it starts below the window header, so the chat title, Share and the window buttons never move. Thin lines separate the sidebar, the header, the chat and the panel. The **+** button is always in the panel; expand and position buttons appear only when at least one tab is open. Every tab has **Expand** (`Ctrl+Shift+\`, then **Show chat**) and a menu that puts the panel left, right, above or below the chat. Position and size are remembered. In a narrow window the panel takes the whole width.

Desktop Changes tab: uncommitted changes of the folder, one row per file with its folder, line counts and a badge when it is new, deleted or renamed. A click unfolds the file in place; up to three files open at once by default. Lines carry both numbers, changed words are marked, and unchanged lines between the changes unfold on demand. The file menu attaches the diff to the message, asks about it in a side chat, copies it, shows the whole file, opens it in Files or shows it in the system folder. New files show their content. Very long changes appear in parts.

Phone control: off by default and separate for each chat. The QR code works once and for three minutes, the phone must sign in to the same account, the link ends after 12 hours, on sign-out or by either side. `/remote/<id>` shows the chat and lets the person write, allow, reject and stop; agent permissions cannot be changed there. A decision applies only to a step that still waits. An unreachable computer is named and writing is disabled.

`Ctrl+K` opens one search with type tabs: All, Chats, Projects, Library, Scheduled, Plugins, Actions; desktop adds Code and Files of the open folder. `↑` `↓` choose a row, `←` `→` switch the type when the caret is at the edge of the text, `↵` opens. An empty search shows quick actions and recent chats.

In web search the input stays at the same height when switching filters. Tabs wrap on narrow screens and only the results scroll. The search icon and the line under the field indicate focus together. The trailing button clears a query or closes an empty search. Sidebar menus open at their measured anchors. Only a menu that reached a frame may animate out.

## Sidebar

If workspace loading fails, show the localized fallback with a retry button. Keep server diagnostics out of the sidebar. A signed-out session retains its sign-in actions.

When projects are enabled, the web sidebar keeps **Create project** available even before the first project exists. Touch users can see the action without hovering.

**More** lists the sections the user removed and **Edit sidebar…**. The editor has a checkbox and a drag handle for every section; arrow keys on the handle move a row. **Done** saves `preferences.sidebar` (`order`, `hidden`) to the account, so the site and desktop match. A section unknown to a client keeps its saved place. A failed save returns the earlier layout.

## Desktop settings, pet and screen pictures

Settings (`Ctrl+,`) fill the window: groups App, Genyxo and Account on the left, one page on the right, search on top. Search opens the page and marks the row for a moment. Choices apply at once and are saved to the account; without a server answer they stay on the computer and the page says so. Password and cards open on the site.

The pet floats above every window. A click opens a small chat, a drag moves it and a throw keeps its speed, a right click opens the menu. Everything around it stays clickable. Reminders come as a bubble with **In 10 minutes**.

A picture of the screen needs three human steps: choose a screen or window, look at the picture (drag to keep a part), send. Words such as "what is on my screen" open the chooser only. Nothing is captured in the background or saved to disk.

## Loading states

A skeleton repeats the size and position of what will appear: rows, tiles, cards, chat turns, forms. It starts after a short delay, carries one shimmer and stands still with reduced motion.

## Lists on workspace pages

Projects, Library, Scheduled, Plugins and Skills share `pages/workspace/ui/selection.tsx`: a checkbox on each item, a bar with the actions, Escape to leave. Deleting hides the items and offers Undo for seven seconds; the request goes out after that, or at once when the page closes. Items the server refused come back and the number is named.

## Notifications

`/notifications` groups by day and has search, unread and type filters, and Load older. Opening one marks it read and goes to what it is about when the server sent an inner link or the type has its own page. Mark all read and deleting offer Undo. An empty list, an empty filter, a guest and a failed load each have their own text.

## Agents

`/agents` starts empty and says so. It shows only what the server reported: the state of each agent, its steps, results and shared notes. If the service is off, the page says that nothing was done and keeps the task text.

Verification: `apps/web/tests/workspace-lists.spec.ts`.

## Scheduled tasks

The dialog asks for a name (optional), the request, model, repeat, date, time and time zone. **Advanced** holds the project, a new chat for every run and notifications (every run, only errors, off).

## Projects

`/projects` and the desktop **Projects** section show two-column cards (icon, name, date) with pinned projects on top. The card menu has Pin (`P`), Mark as unread (`U`), Copy link (`C`), notifications, Settings (`S`), Archive (`A`) and Delete (`Backspace`). Delete in the card menu always asks first. Several selected projects are deleted or archived together from the selection bar; deleting them offers Undo for seven seconds and only then calls the server. The letters work only while the menu is open. A failed change returns to its earlier state and says why. A project link opens the project only for its owner.

**New project** asks for a name with an icon, what the project is about, and context. Context accepts a GitHub repository, chats, files, a folder and library documents, by menu or by dropping files. A project keeps up to 20 text files. A folder skips secrets, binaries, dependencies and oversized files and says how many were added. The repository is only a link: the model reads it through the user's own GitHub plugin. The desktop app can also link a local folder, which stays on that computer.

A reply in a project the user is not viewing marks it unread. Projects with notifications off send none.

## Plugins and connectors

`/plugins` follows ChatGPT's catalog: All / Connectors / Skills tabs, a settings gear (Installed view) and an **Add** menu (browse, custom API), a title and subtitle, a full-width pill search, **Your plugins ›** (square brand tiles linking to each plugin; empty state "Your connected apps will appear here."), a Public / Personal segmented control, then category sections — Popular, New & noteworthy, Small business, Developer tools, Productivity, Communication, Design & media, Finance & crypto, Music & play — each a two-column list of rows (brand tile, name, one-line description, action). A heading's › opens the category page (`?category=`) with a Back arrow; `?view=installed` lists connected plugins. Search filters across all plugins. One column below 760px.

The Skills tab (`?tab=skills&scope=popular|trending|official|personal`) lists the skills.sh directory: monogram tile, name, repository and installs, with a check once added. A row opens a dialog with the source link, security verdict, full `SKILL.md` as plain text and the other file names; nothing is added before the user can read it. Checked skills add with **Add**; unchecked ones and ones with remarks need **I trust it, add**; dangerous ones cannot be added. **Add** in the header offers a GitHub link (with a picker when a repository holds several skills) and a new own skill. **Yours** groups skills from the catalog (each with a "Use in chats" switch), own skills and Genyxo's. An author's change shows **Update** and never replaces the saved copy by itself. Without the directory the tab says so and keeps GitHub and own skills. The model sees names and descriptions of switched-on skills and opens one with `genyxo_open_skill`; bundled scripts are never run. Desktop follows the same rules.

Row actions: the row opens the plugin page. **+** connects (sign-in redirect for OAuth and MCP plugins, instant for no-account plugins, the plugin page's key form for key plugins). **⋯** on a connected plugin opens a glass `WorkspaceMenu`: Try now (new chat with the plugin's first example prompt in the composer, never auto-sent), Manage (settings page) and red Delete (confirm, then disconnect). A **lock** and a "Soon" badge mark plugins that cannot connect here yet (server credentials missing): the logo is dimmed, the plugin page says "In development", its example prompts and Connect button are inactive, and the plugin opens by itself once the credentials are set.

Plugin page (`/plugins/<id>`): a Back arrow, a 72px tile, name, "By Genyxo • description", status, ⋯ (plugin settings, website, disconnect), Manage and a primary pill (Connect / Try in chat / Reconnect / disabled reason). Below: a tinted, slowly drifting gradient banner with three plugin-specific example prompts as dark glass cards (click = new chat with that prompt), the plugin's own text, the key form for key plugins (`#connect`, every field, docs link, checked with the provider before saving), "Apps N", what Genyxo can do and the permissions requested.

Settings page (`/plugins/<id>/settings`): a Back arrow, View details (back to the plugin page) and a red Remove. **Allow** chooses when Genyxo asks: "Always ask" (default) or "Allow low-risk actions" (drafts and actions the provider marks non-destructive run without a card; sending, paying, publishing and deleting still ask). Connected accounts (account, Primary, ⋯ Reconnect / Disconnect), Uses (the plugin's apps), Tools (the provider's live MCP tool list, each marked Read-only or Asks first) and Data: connected date, category, developer, version, website, privacy policy, terms, authorization supported and used.

Connector rules (`apps/backend/src/integrations`):

- Kinds: official remote **MCP** servers with OAuth 2.1 + PKCE + RFC 8707 resource and automatic client registration (Genyxo registers once per authorization server and stores the client in `integration_clients`, or sends the public `mcp/client.json` document when registration is not offered or refused), Genyxo **OAuth apps** (Google, Microsoft, GitHub, Zoom, Spotify, LinkedIn, Dropbox, Slack), user **keys** (Figma, GitHub when the server has no OAuth app, Render, Shopify, MongoDB Atlas service account, Tripo), **no account** (public data, skills, open MCP; these work without the encryption key). A service without a public API is not listed.
- One `integration_connections` row per user and plugin; tokens, refresh tokens and key fields are AES-256-GCM ciphertext (`INTEGRATIONS_ENCRYPTION_KEY`, falling back to `WORKSPACE_ENCRYPTION_KEY`) and never leave the server.
- OAuth: the `state` is sealed with the same key (user, plugin, PKCE verifier, MCP token endpoint, 10-minute expiry) and its nonce must match an HttpOnly `SameSite=Lax` cookie, so a callback only completes in the browser that started it. Success lands on the plugin page (`?connected=1`), failure on `/plugins?integrationError=<code>`. Tokens refresh a minute before expiry and once more after a 401; a dead refresh token marks the plugin "Reconnect".
- Disconnect revokes the grant where the provider supports it (MCP revocation endpoints, GitHub, Google, Zoom, LinkedIn) and always deletes the stored tokens.
- Chat (`ChatService.processStreamingMessage`): only the user's connected plugins are offered — Gemini as function declarations (MCP schemas reduced to Gemini's subset), OpenRouter as OpenAI `tools` (models without tool support answer without them). MCP plugins expose the provider's own tools; REST plugins add curated tools plus a raw API tool (`<plugin>_api_request` or `_graphql`) whose path must stay inside the provider's API. Over 110 tools, large MCP plugins switch to `find_tools` / `run_tool`. The loop runs at most 6 steps and streams each as an activity ("Linear · Create issue"). Skill plugins (Superpowers, Xmind) add instructions instead of tools. Voice turns get no tools.
- Writes (MCP tools without `readOnlyHint`, raw non-GET calls, GraphQL mutations, curated write tools) never run from the model unless the plugin's policy allows that low-risk tool. Otherwise the call stores an `integration_actions` row with the exact arguments and streams a ```genyxo-action fence; the chat renders it as a card with recipients, targets and body, plus Confirm / Cancel. Confirm claims the row atomically (no double run), rebuilds MCP tools from the provider's list, runs with the user's token and rewrites the card in the stored message to Done / Failed / Cancelled; later turns see a one-line summary. Pending actions expire after 24 hours.

Verification: `integrations.service.spec.ts` (kinds, OAuth, MCP discovery and registration, keys, policy, revoke), `integration-tools.service.spec.ts` (MCP tools, policy, raw API guard, meta tools, confirm), `chat-tools.spec.ts` (Gemini and OpenRouter loops), `workspace-plugins.spec.ts` (catalog, plugin page, settings page, key form, confirm card, phone width, light theme).

## Generated media

Every text model gets built-in tools (`apps/backend/src/chat/media`): `genyxo_generate_image` (also edits the user's attached images), `genyxo_generate_video`, `genyxo_generate_speech` and `genyxo_generate_music`, offered only when the server can make that kind and never in voice turns. The model writes an English prompt; `MediaService` calls Gemini first (`MEDIA_IMAGE_MODEL`, `MEDIA_MUSIC_MODEL`, Gemini TTS) and falls back to the same Google models on fal.ai (Nano Banana, Lyria 2, Veo 3.1 Fast via `MEDIA_VIDEO_MODEL`) when the key answers 403/404/429. Credits: image 40, video 400 (refunded when the job fails or a restart orphans it), music 60, speech free; balance is checked before any provider call.

Files are stored in `generated_media` and served from `/api/chat/media/<uuid>` (the random id is the capability, so `<img>`/`<audio>`/`<video>` load without a token; only image/audio/video types are served inline, with `nosniff` and a sandbox CSP). Images appear inline as Markdown; audio and video arrive as a ```genyxo-media fence rendered as a card with a player and Download. Videos start as "Rendering video…" and the card polls `/status` every 6 s until the background job finishes. Later turns see "[Generated video: …]" instead of the card markup. Activity steps read "Generating image", "Generating video", etc.

Verification: `media.service.spec.ts` (Gemini, fal fallback, credits, PCM→WAV, video refund, tool markdown), `chat-media.spec.ts` (inline image, audio card, pending→ready video); live run produced an image, speech, a 30 s music clip and an 8 s video through the default model.

## Library

`pages/workspace/ui/library-page.tsx` follows ChatGPT's library. Finished generated media (image, video, music, speech) is indexed into `chat_library_items` the first time the library is listed (`WorkspaceService.indexGeneratedMedia`). The item keeps the prompt in `content` and the source chat in `conversationId`. Deleting it hides it from the library through a `library-hidden` record, so it is not re-indexed; the chat that made it keeps the file. Library types are document, image, video and audio; uploads accept the same kinds (5 MB). Documents come from an allowlist (PDF, Office files, CSV, text, HTML, SVG, ZIP); code and service files stay out, also those indexed earlier. A new version of a file in the same chat replaces its entry.

The header has a filter menu (type and sort), grid/list switch, search pill and a Create menu. Tabs are pills. The grid is a masonry of round-robin columns, so the newest items run along the first row. Tiles have no chrome; favorite and actions appear on hover or focus, and always on touch.

Opening an item shows a full-screen modal viewer:

- the kind pill opens a menu: source chat, rename, move, delete;
- zoom (Fit or 25–200 %), Download, Share (system share sheet, otherwise copies the link; the media link itself grants access), close;
- previous/next arrows and ←/→ keys;
- a dock: Edit, Variation and Animate for images, Favorite, Copy prompt.

"Ask about this file" starts a new chat with the file attached through `genyxo:composer-draft` (`detail.files`). It sends only because the person typed the question there; the dock actions only fill the composer. Closing returns focus to the tile of the item last shown.

Verification: `workspace.service.spec.ts` (index once, hidden after delete), `workspace.controller.spec.ts`, `library-viewer.spec.ts` (masonry order, viewer controls, zoom, favorite, keyboard, focus return, ask-with-attachment, phone fit), `workspace-pages.spec.ts`.

## Active account sessions

Authenticated HTTP requests and notification handshakes register the SHA-256 token identifier, expiry, JWT issue time, device user agent and server-observed address. Raw bearer tokens are never stored. Every token check reads individual revocation from the primary database; the account session version still provides bulk revocation. Login JWTs have unique jti values, including logins in the same second. Session listing and revocation always scope by the authenticated owner. Single-session revocation disconnects that session's sockets; global revocation disconnects the account room. Current-device sign-out also revokes its token before clearing the browser cache (local cleanup still occurs if the network fails). Older tokens are registered lazily on their next authenticated request, so unavailable historic device data is never invented.

The security screen opens a dedicated active-session view with a back action and keyboard-accessible controls. Current sessions are identified explicitly; other devices can be signed out independently.

## Appearance and settings navigation

The settings rail keeps its expand control visible without hover and persists its collapsed state in this browser; every icon remains named for assistive technology and gains a tooltip. Ctrl/Cmd+K expands the rail and focuses search. Additional settings start collapsed; hidden controls are inert. Reset restores all appearance settings; changing any palette value, mode or additional control reveals it. Short exclusive choices use keyboard-operable segmented radios. System mode follows live OS changes. Circular theme reveals are interruptible and skipped for reduced motion or browsers without View Transitions; color editing stays immediate. Theme codes are validated as data, never executed; unsafe font/color values and unknown version prefixes are rejected. Imports preserve supported palette, semantic color and font metadata. Dialog Escape, focus return, toast expiry and dismissal remain available.

The canonical portable snapshot is versioned JSON with format `genyxo-theme`, both palettes, mode, language and every appearance preference. Import accepts that snapshot as well as legacy portable codes/JSON. Copy falls back to browser text selection if async Clipboard access is unavailable and reports failure instead of a false success. Tooltip, toast and Select overlays escape transformed ancestors using the browser top layer; modal close tooltips cannot change dialog scroll dimensions. Real email-verification status remains sourced from the security endpoint and database.

Select menus follow their visible trigger during scrolling. When a trigger leaves the viewport or is fully clipped by a scrolling ancestor, its menu closes without restoring focus or scrolling the page back to the trigger.

Chat quick theme selection persists separately as `genyxo.workspace.theme`; account mode remains in `theme` and palettes in `genyxo.appearance`. Your theme removes the workspace override. Reloads, route changes, OS changes and storage events keep the selected mode and palette synchronized. Other application pages use account appearance; Home clears override tokens. Credit amounts use foreground contrast, while action labels use on-accent contrast. `#language` opens General and focuses the interface language control. The profile menu also supports inline language changes with retry.

## Workspace controls and mobile navigation

Opening the model picker from the keyboard moves focus into search. Escape restores the trigger. Favorites and the four most recent explicit choices are device preferences scoped to the current account. They never change a model ID, its price or the landing demo. Tab exits the add menu without invoking its highlighted action.

On small screens the settings chooser presents groups and setting-level search in a modal sheet. It uses the existing navigation and unsaved-change guard. An empty inbox has no bulk read action. Legal navigation keeps a 44 px target separate from the wordmark, and document links lead to named sections. The scheduled task preview follows the server's wall-clock schedule in the selected time zone, including month ends. Only the server schedules execution.
