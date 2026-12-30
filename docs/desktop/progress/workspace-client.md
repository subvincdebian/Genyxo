# Desktop workspace

The interface of the product build is in `apps/desktop/src/workspace`. The entry `src/entry.ts` opens it for the ordinary build, while the `fixture` and `native-lab` modes still launch `src/main.tsx`.

## What works

- Chat: stream, stop, retry, copying, Markdown, attachments, chat search, rename, pin, archive and delete.
- Projects, library, scheduled tasks, plugins, memory, instructions, credit spend.
- Search, filter and sorting exist in tasks, projects, library, plugins, personal skills and the Code project list. The composition is described in `UX-CONTRACT.md`. Library sorting requires an updated server.
- The plugin catalog repeats `/plugins`: categories, search, plugin page, skills and your own APIs. A skill is set only when a chat is created. OAuth sign-in happens in the browser. The application passes a plugin key to the server once and does not store it itself.
- Projects repeat `/projects` on the site: cards, pinning, archive, the "unread" mark, repository, files, chats and a folder from the computer. Pinned projects are visible in the sidebar. The rules are described in `UX-CONTRACT.md`.
- A Windows notification arrives when an answer in a project is ready and the window is inactive. It does not contain the answer text. It can be switched off for an individual project.
- Library: grid and list, the "Audio" tab, upload, download, going to the source chat, selecting several files.
- The progress of work is shown inside the answer: thoughts, tools and steps in order. After the answer, the block collapses into a line with the time and number of steps.
- Subagents in Code: up to 3 at once and up to 6 per turn, only listing, reading and searching. Each is a separate paid message and a separate chat that goes to the archive right away. The computer stores the title and number of the subagent chat, without the report text.
- The main search goes by types, including sections and settings rows from `settings/catalog.ts`; the "More" section and sidebar configuration. The sidebar order is stored in the account (`preferences.sidebar`).
- Scheduled task: model, project, time zone, a new chat for each run and notifications.
- Code opens straight away with an input field. The sidebar is the same as in chat: sections, "More" and pinned projects. A section does not switch off Code mode. Tasks in the sidebar are grouped by folder.
- The bar above the field: location (this computer or a server over SSH), folder, branch with the number of uncommitted files. You can create a branch or a separate copy (`git worktree` in `~/.genyxo/worktrees`). Without a folder, a task works like an ordinary chat. "Cloud" is still in development.
- Agent rights for each folder: always ask, edit without asking, full access.
- Plan mode does not change files and does not run commands even with full access. A goal continues the work by itself, up to 60 steps, and stops when it is reached, blocked or the agent has done nothing twice in a row.
- The "+" menu, `@` and `/`: files, folder, drawing, plan, goal, web search, plugins, skills, project files and chats.
- Location menu: this computer, cloud (in development) and a list of SSH servers with search. Folder menu: Explorer, repository page, terminal, path, changing and adding a folder.
- A project can consist of several folders (up to six) in one location. The path `name:file` leads to an additional folder. Each folder has its own trust and rights. The files and changes panels show the main folder. The project composition is stored on the computer.
- The ring next to the input field shows how full the context is; the popup shows what occupies it and has "Compact now".
- Voice chat opens full screen and collapses into the input field. The sphere responds to loudness, and words are highlighted as speech goes on. There is a choice of voice and microphone, switches for microphone and sound, speed, and interruption. If no speech is heard for 8 seconds, the chat says so and suggests another microphone. When a confirmation is needed, the chat collapses by itself.
- Dictation: `Ctrl+Shift+D`. The changes panel is now opened by `Ctrl+Shift+G`.

## Server contract

Skills from the catalog and from a GitHub link go through the operations `skills-installed`, `skills-catalog`, `skills-detail`, `skills-install`, `skills-enable`, `skills-remove`. The display rules and security checks are shared with the site and described in `UX-CONTRACT.md`.

Your own API keys go through the operations `keys-list`, `keys-save`, `keys-refresh` and `keys-delete`. The key is entered in the application, and only the server stores it. The rules are described in the [chat domain](../../domains/chat.md).

Pins go through `pins-list` and `pins-save`, uploading to the library through `library-create`. Project marks (`archived`, `unread`, `muted`, `repository`, `libraryIds`) are passed by `projects-save`. The server is released before the application.

`POST /auth/native/workspace/:operation` accepts only operations from the list `native-workspace-operations.ts`. `POST /auth/native/workspace/stream` returns the answer stream. If the server is older than the application and does not know an operation, the section offers to open the site. Both routes require a Desktop session with a separate `approve-workspace` consent and are enabled by the variable `GENYXO_NATIVE_WORKSPACE=1`. Without it, sign-in stays as before and the workspace is unavailable.

Chat state (sections, unread, chapters, ratings, branches) is stored by the `chat-state` record in `conversation-state.service.ts`. Chapters and ratings are changed by `conversations-mark`, a branch is created by `conversations-fork`, and links are managed by `conversations-share` (`status`, `create`, `delete`, `link`). The `link` action returns the chat address for the owner and does not open access to it. The list of sections is in `preferences.sections`.

The server adds plugins loaded into a chat to the `chat-state` record (`plugins`) and sends them as a `plugins` stream event. For old chats the list appears after the next message.

The application sends the agent's documents through `library-create` with `conversationId`. One name in a chat is one record: a new version replaces the old one, and a file deleted by a person does not come back. The list of extensions is a single one on the server (`library-files.ts`), code and service files are rejected, and the file type is checked against the content. The limit is 1.4 MB. `library-list` with `conversationId` returns the files of one chat. An old server does not accept these fields, and then the file stays on the computer.

The folder of an ordinary chat is stored only on the computer, in the same Code task table with the mark `place: "chat"`. Such chats do not appear in the list of Code tasks.

Context: 100,000 tokens for free models with a large window, 20,000 for paid ones, 18,000 for other free ones. The size is chosen by `chat/context/context-budget.ts`. When the limit is close, the server compacts the beginning of the chat and keeps a short summary. The stream sends a `context` event, and the last value is in `message.meta.context`. Manual compaction goes through `conversations-compact` (up to 6 per minute). After compaction, Code attaches the agent rules again. If the fallback model is smaller, the chat is shortened only for that answer.

Voice goes through the operations `voice-transcribe` (up to 40 per minute per account) and `voice-speak` (up to 120). The application itself does not contact the voice service. If the voice model answers with an error, the server tries the next one. The counter is kept in process memory.

A message is limited to 2000 characters. The application sends longer text and text with angle brackets as a text attachment, so that the server does not truncate it. Attachments together are limited to 1.4 MB.

## Code boundaries

- The user chooses the folder in a system window. Trust is confirmed by a separate system window.
- Reading, listing and searching inside a trusted folder are performed right away. By default an edit, a write and a command wait for confirmation. An unknown mode is treated as the strictest.
- "Edit without asking" applies edits right away, commands wait. "Full access" removes all questions. Only a person enables it, through a system warning, separately for each folder, and not as administrator.
- The server is connected through `ssh.exe` from Windows with the user's keys. Passwords are not requested. An unfamiliar server key is not accepted: the person confirms it themselves in a terminal. Linux servers are supported. The terminal and Explorer are unavailable for a remote folder.
- The person chooses another SSH settings file in a system window. The application stores only the path to it and passes it to `ssh.exe` through `-F`.
- A repository page opens only for GitHub, GitLab and Bitbucket. The address is built from `remote.origin.url` without login and parameters.
- In voice chat only a button confirms an action; it cannot be permitted by voice.
- After a successful command the application looks for new documents in the trusted folder (`code_documents.rs`): PDF, Word, Excel, presentations, CSV and text files. Code, hidden folders, secrets, `README`, `AGENTS.md` and the like are not sent. Copying to the library can be switched off in settings. On an SSH server only files that the agent wrote itself go into the library.
- Files that were read are passed to Genyxo and to the selected model.
- A confirmation is not isolation. A command works with the rights of the Windows account or of the user on the server. This is a deviation from phase P09; an isolated executor remains separate work.
- "Show in Explorer" accepts only the identifier of an already added folder; an arbitrary path cannot be passed.
- An edit can be undone as long as the file has not changed after it.

- The agent can start a long command in the background under the same confirmation rules. Up to 8 commands run at once, and the last 256 KB of output are kept. When the application closes, the commands stop.
- Only a person creates a pull request, with a button. Files with secrets and pushing straight to the main branch are rejected. `gh` from the system is used; without it, the comparison page on the repository site opens.
- "Only for me" instructions and folder memory are stored in the application's local storage. An `AGENTS.md` or `CLAUDE.md` file is read from a trusted folder and written with a check that it has not changed.

## Answer formatting

The rules are shared with the site and described in [UX-CONTRACT](../../../UX-CONTRACT.md). Text parsing is our own (`markdown-parser.ts`), and HTML from an answer is not executed. KaTeX, Shiki and Mermaid are loaded on the first formula, code block or diagram. The window CSP was not changed for them: Shiki runs on the JavaScript engine, KaTeX fonts are in separate files, and a diagram is shown as an SVG image. Copying an answer puts plain text and HTML into the clipboard, so the formatting is preserved in Word and Google Docs.

Check: `node --test tests/format.test.mjs` and `node tests/format-browser.mjs <screenshot folder>` after `vite build`.

## Files from Genyxo

The account card at the bottom of the sidebar (`AccountCard.tsx`) shows the name, photo and remaining credits. The menu leads
to the profile, settings, balance and usage; signing out asks for confirmation.

The plus next to "Scheduled" offers to create a task with Genyxo, manually or from a template; the plus next to "Projects"
opens the new project form. `time-ago.ts` shows the time: minutes, hours and days ago, and after 30 days the date.

The library plus, the "More" menu, the main search and the sidebar "plus" create an empty file next to a new chat. A request like "write a lab report" does the same: the server sends the file in parts, it opens on the side and goes into the library by itself.

- `artifact-store.ts` keeps the open files and saves 0.9 s after an edit and before closing. An empty file does not go to the server. Text that was not saved stays in the window with a retry button.
- If the file was changed elsewhere, the text from the screen is saved, and the other one stays in the versions.
- A document is stored as Markdown. `doc-dom.ts` converts it into editor markup and back; HTML from the file is not inserted.
- While the agent is working, the file cannot be edited. If the answer breaks off, the previous text returns.
- A spreadsheet is stored as text: `## Sheet`, CSV rows, formatting in `%%` lines. Parsing, formula calculation and writing are shared with the server (`packages/contracts/src/sheet-core.ts`), and edits are in `sheet-edit.ts`. The grid draws only visible rows and columns. A column filter does not go into the file.
- A presentation is stored as Markdown: `---` separates slides, and `%%` lines set the layout, theme and notes. Block sizes are shared with the server (`packages/contracts/src/slides-core.ts`), so the window, PDF and PowerPoint match in layout. In PowerPoint the font is Arial, in the window and PDF it is Inter.
- Your own slide styles are stored on the computer in `genyxo.desktop.slide-styles.v1`. Presenting goes through `requestFullscreen`.
- The server builds PDF, Word, PowerPoint, Excel and CSV; no separate program is needed on the computer.

An updated server with the `chat_artifacts` tables is needed. Check after `vite build`: `node tests/files-browser.mjs <screenshot folder>`, likewise `sheet-browser.mjs` and `slides-browser.mjs`.

## Settings

Settings open over the whole window (`workspace/settings`): general, appearance, pet, capabilities, API keys, notifications, time balance, voice, shortcuts, personalization, code, application and storage, data, archive, profile, security, balance, usage, invitations, about. Search leads straight to the needed row. Themes, fonts, the pet set, voices and shortcuts are taken from the same files as on the site.

- Appearance is stored on the computer and synchronized with the account. Without a connection or with an old server the setting stays on the computer, and a line at the bottom of the page says so.
- Password and payment details stay on the site; a button opens the needed section in the browser.
- The rules for lists, export, account deletion and the settings file are shared with the site and described in [UX-CONTRACT](../../../UX-CONTRACT.md).
- The quick window and dictation in any program work by global keys. Dictation does not type into a field that Windows calls a password field, and it hands over the text for copying if the window has changed.
- WebView2 temporary files are cleared on the next launch, while the window is not holding them.
- The Genyxo theme takes colours from the site's `theme.css`, and the Inter font is bundled in the application. A saved old grey Genyxo palette becomes the new one by itself; custom colours do not change.
- Icons and their motion are taken from the site's `genyxo-icons`. Desktop-only icons are in `icons.tsx`. With reduced motion they are still.
- Tooltips are drawn by a single `TooltipLayer`: it reads `title` and `data-tip`, and shows a shortcut in parentheses separately. Do not add your own tooltips in styles.
- There is no system frame: minimize, maximize and close are in the application's top bar, and the window is dragged by that bar. The buttons can be pressed even under open settings. `WindowControls` is drawn after the screen: otherwise the drag area would block the buttons from the mouse.
- The main language of the application, the installer and the sign-in return page is English. In settings you can choose Ukrainian, Spanish, German, French or Russian. The language of the AI answer does not depend on this: it follows the last message. Russian and English are written in the code, the others are in `workspace/words`. The `settings.test.mjs` test does not let through a string without a translation.

## Pet and screen snapshot

The pet lives in a separate transparent window on top of the others. The window lets clicks through everywhere except the pet itself and its chat. The chat is an ordinary one: it is visible in history.

The 1-on-1 conversation (`pet/PetCall.tsx`) uses the same `VoiceCall` as the main chat. Computer control: `pet/control.ts` describes the steps (`genyxo-hand` blocks), `pet/pet-task.ts` runs the "look, do, check" loop, `pet_hands.rs` checks and executes, and `windows/hands.rs` and `macos/hands.rs` click and type. The task snapshots go to the model as ordinary attachments and stay in the conversation. A task gets 30 looks, then the pet asks. `PetModeSelect` chooses the mode: answers, does, shows. In show mode the `show` step waits for the person to click inside the target or press the "Next" button. The model starts a long task with a `plan` block: the person starts it, edits it or cancels it (`PlanCard.tsx`), and the estimate counts one request for each look at the screen. `PetTask` keeps the completed steps until the next task and does not write them to disk. Saved tasks (`saved-tasks.ts`) are in `localStorage` on this computer together with the approved plan; the questions before sending and purchasing remain. The talk key (`talk`, off by default) goes through `quick_window::talk`. Live check: the `hands` job in `desktop-ci.yml`, page `tests/hands-page.html`.

Only a person takes a snapshot: chooses the screen or window, optionally circles a part, sees the result and sends it. Words like "what's on my screen" open the choice, not a snapshot. The snapshot is not saved to disk. Mouse control is enabled separately and is described above.

Check: `node tests/{settings,pet,languages}-browser.mjs <screenshot folder>` after `vite build`.

## Control from a phone

The application itself contacts the server; there are no incoming connections to the computer. The server stores in Redis only the last shown view of the chat, a queue of up to 20 commands and hashes of the phone code and key. The code is valid for 3 minutes and once, the link for 12 hours. The phone sends a message, a permission, a refusal or a stop. The application checks the step against what is waiting for a decision right now. Folder rights do not change from the phone. If a folder already has full access, the code window warns about it.

An updated server and site are needed. With an old server the application says that the feature will work after an update.

A saved pet task can have a schedule (`pet/task-schedule.ts`). It is stored on the computer and works while the application is open, the pet is shown and the screen is unlocked. A minute before the start the pet warns, and before starting it waits for eight seconds without input. It offers a missed task but does not start it by itself.

My files (`disk-files.ts`, `file_index.rs`, `file_text.rs`): the person chooses up to 12 local folders, and the application reads PDF, DOCX, PPTX, XLSX, ODT and text into an FTS5 database next to the application data. PDF is parsed in a separate process with a 20-second limit, so a damaged file does not crash the application. Hidden and service folders, keys and files that exist only in the cloud are not read. With "My files" enabled, fragments from no more than five documents are attached to a message, each as a separate visible attachment. Search in the palette finds the same documents and opens them without sending them to the server. Removing a folder erases its text from the database.

Teach by showing (`pet/RecordCard.tsx`, `pet_record.rs`): the application records program switches, names of clicked elements, the final text of fields, Enter and shortcuts with Ctrl or Cmd. Ordinary key presses, coordinates and snapshots are not recorded. For password, card and key-like value fields only a "wait for the person" step remains. Password managers, terminals and programs outside the permitted list are skipped. The person edits the list, gives it a name and saves the task. On replay the model finds elements by meaning.

Help with selected text (`quick/SelectionCard.tsx`, `os::selection`) is enabled in settings. On a keyboard shortcut the application reads the selection through accessibility facilities. If a program does not give it, it sends a copy command and returns the previous clipboard content. Password fields are not read. The text goes to the server only after an action is chosen; the `text-help` operation is limited to 20 requests per minute and charges the cost of the model that answered. Replacement checks that the same window is in front. Multiline text is not pasted into a terminal: a line break there runs a command.

The first run (`Welcome.tsx`, on the site `widgets/chat/ui/FirstSteps.tsx`) is visible only when the chat list is empty. The three questions can be skipped. The answers are saved as account instructions if there are none yet. The example is put into the input field and is not sent by itself.

Continuing on another device: the shared logic is in `apps/web/src/fsd/shared/lib/handoff.ts`, the wiring in `handoff-sync.ts` and on the site in `widgets/chat/model/use-handoff.ts`. The server (`chat/handoff`, table `chat_handoffs`) keeps the last open chat and up to 50 drafts with files for 14 days. A draft is filled in only if the field is empty or contains the previously saved text. What was typed here is not replaced. The switch in "Data" deletes everything saved, and the server stops accepting new data. An updated server and site are needed.

## Local check

`docs/desktop/bench/dev-stack` brings up MySQL, Redis and the backend in a closed Docker network with a test model. Real providers and `apps/backend/.env` are not used. A built backend is needed.

```powershell
node docs/desktop/bench/dev-stack/dev-stack.ts
```

The test environment takes the image `genyxo-desktop-dev-backend:local`, which is built by `docker build -f apps/backend/Dockerfile -t genyxo-desktop-dev-backend:local .` from the root. With `DEV_BACKENDS=2`, two server instances are brought up, and `node docs/desktop/bench/dev-stack/meetings.ts` runs through an hour-long recording: simultaneous retries, connection breaks, silence, recognition failures and a server crash in the middle of a part. The run resets the balance of the test user.

The test build of the application uses the feature `native-account-dev` and contacts only `http://127.0.0.1:38600`. This address does not get into the product build.

There is no Temporal in the test environment, so changing, pausing and running a scheduled task are not checked locally.

`visits.ts` keeps the navigation history: each entry stores the page and the mode (Genyxo or Code), so "Projects", "Library", "Scheduled" and "Plugins" stay in the mode where they were opened. The switch always leads to the last chat or the last task. A chat pushed out of memory is returned by `ChatStore.revive` under the same key, so "Back" opens it, not a new one. `tests/navigation-browser.mjs` goes through all transitions.

The sphere on the empty screen (`HomeOrb.tsx`) is drawn by the same shader as on the site: `src/parity/orb-renderer.ts`. The glow takes the theme's accent colour. Drawing stops when the window is inactive or motion is reduced. Without a graphics card, the application and the site play 80 frames of the same shader: the code is in `apps/web/src/fsd/shared/lib/orb-film.ts`, the frames are in `apps/web/public/images/orb-film.webp`. After the shader is changed, `node tests/orb-film.mjs` records the frames again. The CSS variant is visible only before the first frame.

Long names are checked by `tests/stress-browser.mjs`: it opens every section with names without spaces and looks for text beyond the edge of a card or page. It also repeats old WebKit, where the `fit-content` height of a popup window stretches to the whole screen: that is why `[popover]` gets `height: auto`. Skill search sends the server no more than 100 characters (`skillQuery`), which is the `SkillCatalogDto` limit. "@" without a folder offers to choose one and shows files after the choice. On the same screens axe-core checks WCAG A and AA rules. `label-content-name-mismatch` and `aria-required-children` are disabled: the search field inside the folder selection menu remains a deliberate deviation. On the site, `apps/web/tests/workspace-stress.spec.ts` does the same at widths 1440 and 390 in both themes, without the `label-content-name-mismatch` check and the samples of other themes.

Meeting recording (`Meeting.tsx`, `meeting-recorder.ts`, `computer_sound.rs`, `os::sound`) opens from "More" and from search. The microphone goes through the same access as dictation. The computer sound is provided by the system: WASAPI loopback on Windows, ScreenCaptureKit with screen recording permission on Mac; the screen image is not read. Both sources are mixed in the window and cut into parts of 40–60 seconds at pauses in speech. Quiet parts are not sent. The queue survives a connection loss; when credits run out, the recording is paused. The sound lives only in memory, and the transcript, until the document is created, is in `genyxo.desktop.meeting.v1` and is erased on sign-out. After the program is closed, an unfinished recording can be turned into a document; the last unsent part is lost in that case.

On the server, `meeting-part` charges 1 credit for every started ~315 KB of sound (about a minute) and returns it for silence and for an error. A repeat of the same part does not charge twice on any server instance: the charge and a row in `transactions` with an `externalId` of the form `meeting:<sha256>` are written in one transaction under a user lock (`UsersService.chargeOnce`), and a refund deletes that row (`refundCharge`). The finished text of a part is in Redis for 10 minutes, a part in progress is marked for 90 seconds, and other requests wait for it for up to a minute. If the server crashed in the middle of a part, a retry recognizes it without a new charge; without Redis a part may be recognized twice but is paid for once. A cut-off or rejected recognition response is not treated as silence: `VoiceService.transcribe` asks Whisper and the fallback models, and if none of them finished, returns the longest beginning of the text. `meeting-summary` is free, and the transcript is passed to the model as data. The window reminds you to warn the participants about the recording.

Charts, boards and mockups: the format, parsing and drawing are in `packages/contracts/src/{scene,chart,canvas}-core.ts`, so the application, the server and the site draw the same thing. A file is stored as text: a chart is `%%` lines and CSV, a board and a mockup are one line per element. The editors `ChartEditor.tsx` and `CanvasEditor.tsx` use the shared `use-source.ts` for history and saving. The server makes PDF, SVG and CSV; the application draws PNG itself. Pictures are taken only from the Genyxo server. The board on screen follows the theme, and files are always light. On the site, the file card shows the drawing and links; editing is available only in the application.
