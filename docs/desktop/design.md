# Genyxo Desktop · design and screens

[Project documentation](../README.md) · Specification of the prototype screens. A [separate contract](../../UX-CONTRACT.md) applies to web.

[Overview](README.md) · [Open the interactive mockup](prototype.html) · [Phases](phases.md)

## The web chat as the basis

The first screen develops [Genyxo /chat](https://genyxo.com/chat) from the provided screenshot. On the left the logo and navigation, at the top the model choice or session title and the Activity and Files toggles. Profile and balance stay only at the bottom of the sidebar. In the centre the brand orb, a greeting, a subtitle and a single message field with attachment and voice buttons. The English text in the mockup matches the reference. A sample profile and history are built in. Show the authorization error from the screenshot only on a real API refusal.

```text
┌────────────────────┬──────────────────────────────────────────────────────────┐
│ Menu  ←  →  Search │ Model                                   Activity  Files │
│ Genyxo   │   Code  │                                                          │
│ New chat           │                                                          │
│ Scheduled          │                        GenyxoOrb                         │
│ Library            │                                                          │
│ Plugins            │                  Good evening, Francisco                 │
│ Agents             │           Every leading model, one credit balance…       │
│ Overview           │                                                          │
│                    │          [ +   Message Genyxo…               Mic   ◉ ]  │
│ Pinned             │          Project or folder             Medium   Manual   │
│ Storefront         │          Recent artifacts                                │
│ March sales report │                                                          │
│ Account            │                                                          │
└────────────────────┴──────────────────────────────────────────────────────────┘
```

### What desktop adds

- **Genyxo** combines ordinary conversation and working with files. One draft, one history, one area of attached sources. A question about a table, viewing the source, producing a report and checking it happen in one session. The user chooses a folder or project when the task needs it.
- **Code** adds a repository, a branch and an access mode. After a task is chosen, show the list of changed files, the diff, checks and applying in parts. [Claude Code Desktop](https://code.claude.com/docs/en/desktop) serves as a reference for review and permission scenarios. The visual language stays Genyxo's.
- The switcher returns the last session of the corresponding mode. Keep its draft, tabs, reading position and open panel. Pass only explicitly chosen materials. A new project, recipient and environment require permissions to be checked again.
- In the installed version use system menus, opening a folder through the OS dialog, file drag and drop with preview, window restore and optional readiness notifications. Notifications hide task content. Modes are limited by the granted permissions.

### How to walk through the mockup

1. In Genyxo click "+", choose a sample file and check that the attachment can be removed. In an empty field press / for commands. The typed text is kept in window memory and is not sent to the model.
2. Open **Order analysis → Open report**. Open the source and the report in adjacent tabs. Check the file tree, copying, expanding and closing a tab.
3. Open **Projects → Storefront → Fix duplicate orders**. Expand the log, change the order of Activity sections, open Changes. Choose Read only and check that applying is blocked. In Manual accept or reject the sample patch.
4. Open the Ctrl / Cmd + K search, filter Sessions and Artifacts. Through the ellipsis rename a session, create a fork and return it from the archive. More opens templates, temporary chat and auxiliary actions.

### When a menu, dialog or panel opens

| Action                                                | Surface and behaviour                                                                                                                                                                         |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Plus, model, level, access, folder and branch         | A small menu at the button. The current value is marked. Arrows move focus, Escape closes. In Code, commands and environment are available. In Genyxo, documents and templates are available. |
| Search, projects, names, notes, deletion confirmation | A dialog with focus on the input field or a safe action. Enter in search opens the first result. An empty result keeps the query.                                                             |
| Working with a document or patch                      | Files opens next to the conversation. On a narrow screen it takes the working area. The tab list is kept when switching to Activity.                                                          |
| Checking actions                                      | Activity groups environment, connections, results and changes. Sections collapse and change order. A short expandable log stays inside the conversation.                                      |

## Surface map

S numbers denote entry points, including panels and dialogs. Do not create separate windows for each item. The phase of first appearance is given; further expansion is described in the plan.

| ID  | Surface                   | Main action and content                                                                                     | When something goes wrong                                                | Phase |
| --- | ------------------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ----- |
| S01 | First launch              | Explain local and cloud data, continue in browser                                                           | No network: diagnostics and retry                                        | P03   |
| S02 | Return after sign-in      | Show the account and permitted workspace                                                                    | Code expired, cancel, foreign callback: start over                       | P03   |
| S03 | New chat                  | Orb, greeting, message field and model from /chat                                                           | Without a name, a generic greeting                                       | P02   |
| S04 | Genyxo navigation         | Genyxo / Code, web version sections, history, profile                                                       | When history is unavailable, allow retrying the request                  | P02   |
| S05 | Search and commands       | Search across available conversations, tasks, actions                                                       | Empty: clear the filter, name the search scope                           | P04   |
| S06 | Project                   | Overview of tasks, sources, rules and linked folders                                                        | Folder moved: choose again                                               | P04   |
| S07 | Conversation              | Stream, stop, copy, links, continue                                                                         | No network: keep the draft and reconcile the request                     | P04   |
| S08 | Model and budget          | Auto, economy, balanced, quality, manual choice, price                                                      | Model unavailable: explicit choice of a replacement                      | P04   |
| S09 | Source selection          | Choose files or a folder, exclude fragments                                                                 | Ignored, large and closed files with reasons                             | P05   |
| S10 | Cloud transfer            | Contents, recipient, limit, allow once                                                                      | Data changed: refresh the view, ask for a decision                       | P05   |
| S11 | Plan and execution        | Steps, costs, what is done, what awaits a decision                                                          | Stuck: reconciliation, stop, log                                         | P06   |
| S12 | Task inbox                | Filters "In progress", "For review", "Done", "Error"                                                        | No tasks: return to the project                                          | P06   |
| S13 | Sources                   | Go from a citation to a line range or cell                                                                  | Source changed: show that it is stale                                    | P05   |
| S14 | Work result               | Read Markdown, a table, compare versions, save a copy                                                       | File busy: choose another name, keep the draft                           | P07   |
| S15 | Change set                | File list, before/after, deselect, apply                                                                    | Conflict: refresh the comparison without overwriting                     | P07   |
| S16 | Repository                | Choose a root and snapshot, see local changes                                                               | No Git: the ordinary file mode is available                              | P08   |
| S17 | Code review               | Diff, line comment, selecting parts, patch export                                                           | Binary file or conflict: exclude and explain                             | P08   |
| S18 | Checks                    | Check list, snapshot version, log, stop                                                                     | No environment: "Not run", export instructions                           | P08   |
| S19 | Action confirmation       | Command or path, impact, term, refuse, allow                                                                | Outdated: an old version cannot be confirmed                             | P06   |
| S20 | Completion                | What was created, what was skipped, checks, spend and undo                                                  | Partial write: show the state of each file                               | P07   |
| S21 | Recovery                  | Compare with the backup version and restore what is chosen                                                  | New user edit: open a comparison                                         | P07   |
| S22 | Access and action history | Check who received data, revoke access                                                                      | No rights: show the owner and how to reconnect                           | P05   |
| S23 | Settings                  | Account, language, theme, keys, storage, limits, sign-out                                                   | Store unavailable: sign-in lasts until the application exits             | P03   |
| S24 | Updates and help          | Version, channel, diagnostics without content, restart                                                      | Signature error: keep the working version                                | P10   |
| S25 | Check environment         | Show snapshot, command, network and limits, run tests                                                       | Isolation unavailable: running prohibited                                | P09   |
| S26 | Parallel tasks            | Show branches and intersections, compare results                                                            | One path changed twice: manual merge                                     | P13   |
| S27 | Browser and connections   | Connect a source, show the domain, reading and action draft                                                 | Access expired: disconnect and reconnect                                 | P14   |
| S28 | Schedules                 | Trial run, time zone, next run, pause                                                                       | Computer was asleep: show the miss and offer to run                      | P15   |
| S29 | Project memory            | View, edit, forget a rule and source                                                                        | Rule conflict: show scope and priority                                   | P15   |
| S30 | Team review               | Roles, participants, approvals, audit                                                                       | Role lost: hide data immediately and reset access                        | P17   |
| S31 | Menu and navigation       | History inside a profile, back and forward buttons                                                          | Skip an unavailable route                                                | P02   |
| S32 | Recent artifacts          | Open a report, table or patch                                                                               | Hide unavailable results                                                 | P07   |
| S33 | Environment               | Folder, environment, branch, rules, memory                                                                  | On an environment change request new permissions                         | P08   |
| S34 | Connectors                | Connecting and revoking access                                                                              | Permission expired: sign in again                                        | P14   |
| S35 | Outputs and Changes       | Open a document version or changes                                                                          | Conflict: compare with the new version                                   | P08   |
| S36 | Remote control            | Controlling a selected task from another device                                                             | Disconnection or expiry ends access                                      | P14   |
| S37 | Request parameters        | Model, effort, Manual, Auto, Read only                                                                      | Hide unsupported levels                                                  | P06   |
| S38 | Pins and groups           | Pin a conversation, open a folder or No folder                                                              | On revocation of rights hide the content                                 | P04   |
| S39 | Session actions           | Pin, rename, move, create a fork                                                                            | Archive is reversible, deletion requires confirmation                    | P04   |
| S40 | Search and filters        | All, documents, sessions, code, projects and schedules                                                      | An empty result keeps the query                                          | P04   |
| S41 | Commands and templates    | Put a template into the draft without sending                                                               | Permissions are checked at launch                                        | P06   |
| S42 | File panel                | Tabs, tree, copying, expanding                                                                              | On access revocation close the preview                                   | P07   |
| S43 | Activity                  | Collapsing, section order and log                                                                           | No access: exclude the content                                           | P06   |
| S44 | Temporary session         | Do not add to search and history                                                                            | Hide until the server confirms a retention policy                        | P04   |
| S45 | Account                   | Profile, avatar, greeting, organization, two-step sign-in, sessions, passkeys, trusted devices and deletion | Confirm identity again before a critical operation                       | P03   |
| S46 | Billing                   | Subscription, payment methods, tax details, invoices and cancellation                                       | Use the provider's protected interface                                   | P04   |
| S47 | Usage                     | Session and weekly limits, discounts, credits, reset, auto top-up and invitations                           | Reconcile amounts and rights with the server                             | P04   |
| S48 | Appearance                | Theme, width, scale, interface, answer and code fonts, motion, contrast, scrolling                          | Check both themes and 200%                                               | P02   |
| S49 | Your Genyxo               | Instructions, history search, memory, apps with memory and reset                                            | Exclude temporary sessions                                               | P15   |
| S50 | Capabilities              | Files, sites, voice, computer, browser, models, projects and cloud environment                              | Check rights separately for each action                                  | P05   |
| S51 | Notifications             | Push, email, banners, sound and permission requests                                                         | Account for quiet hours and consent withdrawal                           | P10   |
| S52 | Privacy                   | Location data, cookies, model improvement, export, publications and deletion                                | Show the boundaries of deleting local and cloud data                     | P03   |
| S53 | Wellbeing                 | Breaks, quiet hours, days of the week and report                                                            | Handle an interval across midnight and a time zone change                | P15   |
| S54 | Plugins                   | Search, filters, connections, skills, local MCP and hooks                                                   | Revocation blocks all new calls                                          | P14   |
| S55 | Code                      | Instructions, output, import, PR, browser, cookies, folders, worktree, remote and cloud sessions            | Update available actions on a project change                             | P08   |
| S56 | Desktop app               | Version, channel, autostart, tray, shortcuts, sleep, storage, trusted folders, dictation and extensions     | Check system permissions on each OS                                      | P01   |
| S57 | Performance               | Device profile, limits for agents, browsers, builds and indexing                                            | When limits are lowered explain the wait                                 | P02   |
| S58 | Agent manager             | Shared Genyxo and Code queue, location, stage, pause, resume and stop                                       | On connection loss show the time of the last event and request the state | P02   |

## Settings

They open through profile → Settings, the system menu or Ctrl / Cmd + comma. On the left a search across names, groups and descriptions. On the right one section scrolls. In a narrow window the section list moves into a horizontal row. An empty search returns the last tab. Escape closes a nested window first. Closing settings returns focus to the workspace.

The phase in rows S45–S57 means the start of integration. Functions that depend on the cloud, a payment provider or the OS are enabled only after the corresponding contract is checked. The example in preview/settings.js contains 181 settings, including action groups and navigations. In it, changes apply in window memory. Real Claude settings, user data and external services are not connected to it.

Show the scope of the action, the source of the value and unavailability by role. For saving on the server show waiting, the result and retry after a failure. On an error return the last confirmed value. Hide unsupported actions in the public build. Show dangerous operations in a separate dialog with the exact object and consequences.

## Visual system

The sources of visual decisions are [ChatApp](../../apps/web/src/fsd/widgets/chat/ui/ChatApp.tsx), [WelcomeGreeting](../../apps/web/src/fsd/widgets/chat/ui/WelcomeGreeting.tsx), [WorkspaceSidebar](../../apps/web/src/fsd/widgets/workspace/ui/WorkspaceSidebar.tsx), [ComposerSurface](../../apps/web/src/fsd/widgets/chat/ui/ComposerSurface.tsx), [theme.css](../../apps/web/src/fsd/shared/styles/theme.css) and [workspace-premium.css](../../apps/web/src/fsd/shared/styles/workspace-premium.css). First check the dependencies and single out portable components. Do not load a remote site into a privileged window. Embed brand resources into the application package.

| Parameter      | Decision                                                                                                                                                                                                                           |
| -------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dark theme     | Nearly black background #0C0D0D and navigation #0B0C0C, graphite field #1F2020, text #F3F5F4. Turquoise accent on the name and voice button. In the working application take the actual variables of the site's active theme.      |
| Light theme    | Base values from theme.css. Background #FBFCFB, navigation #F3F5F4, white field, text #101614. Respect the system theme and the user's choice.                                                                                     |
| Typography     | Local Inter and Inter Tight. Greeting at weight 600 with tracking −0.045 em, system monospace font for code.                                                                                                                       |
| Reference size | On the 1918×902 screenshot without the browser, navigation takes 266 px, the visible orb about 112 px, the field about 877×72 px. Centre relative to the free area on the right. In smaller windows use the site's adaptive sizes. |
| Density        | One request field. No extra toolbar strip above the chat. In narrow windows collapse navigation and show the result separately with a way back. Keep the system window buttons outside interactive areas.                          |
| Change review  | Link conclusions to line ranges. Distinguish added and removed lines with + and − signs and colour. Visually separate an approved change from a proposal.                                                                          |

The user changes panel width directly, by keyboard in steps, or resets it with a double click. The position is saved separately per project. Auto-scroll works only at the bottom. When reading old messages, "Jump to the latest answer" appears. Collapse long output with search within it. Hidden panels do not intercept Tab.

## Behaviour and accessibility

- Ctrl or Cmd + N creates a task. Ctrl or Cmd + K opens search and commands, Ctrl or Cmd + B hides navigation. Enter sends, Shift + Enter adds a line. Do not send during IME composition. Escape closes the top panel and returns focus. For a dangerous action Enter does not give consent by default.
- Input, keyboard commands, conversation switching and tokens are displayed immediately. For the mouse the press response is instant, the action on release. Hover only for a fine pointer. Tooltip 140 ms, the infrequent side panel 220 ms, opacity and transform with exit along the same path. Use the shared ease-out; if absent, `cubic-bezier(0.23,1,0.32,1)`. A transition is interrupted by new input. With reduced motion remove movement; with increased contrast and reduced transparency use solid surfaces.
- The goal is [WCAG 2.2 AA](https://www.w3.org/TR/WCAG22/). Check text contrast 4.5:1, large text and meaningful boundaries 3:1, visible focus, 200% scale, Windows High Contrast, VoiceOver and NVDA. Announce stages and the outcome to a screen reader, without letter-by-letter reading of the stream. Charts have a table, diffs have linear reading.
- For each surface define loading, empty result, error and retry, expired session, offline and role restrictions, where applicable. On an error keep the local input. The retry button explains whether a new paid request will happen. An error never replaces the whole conversation.

## Acceptance of the mockup and the future client

| Scenario                                   | What a person should understand without hints                                                        |
| ------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| Saw 740 instead of 620                     | Where the A-102 duplicate is, why 120 was excluded and how to open both rows                         |
| Refused to transfer a file                 | The content stayed on disk, the task can be continued without it                                     |
| Saved the report and refused the code      | The report is available separately, the repository is untouched                                      |
| Selected only part of the patch            | Which lines will change and why a new check is required                                              |
| Closed the application during an operation | What got saved and how to restore the work without a repeat                                          |
| Spent the limit                            | Which step was stopped, how much has already been charged and whether the finished part can be taken |

The mockup works from the repository folder. It uses the web client's fonts and images, plus a static frame from the [WebGL orb renderer](../../apps/web/src/fsd/shared/ui/orb-renderer.ts). In the application, reuse [GenyxoOrb](../../apps/web/src/fsd/shared/ui/GenyxoOrb.tsx) respecting reduced motion. The mockup demonstrates the interface and actions on examples. Session, disk access, voice, model answers, test runs and payments are not connected. Before P04 check navigation comprehension with five participants.

## S57 and S58 in operation

From the side menu open Agent manager on top of the current session. At the top show the number of running and waiting tasks, the profile and a link to Performance. Below place device load, then the queue. Each row has a name, Local or Cloud, a stage and a text status. Pause frees a slot after the executor's confirmation. Stop requires confirmation with the action scope and does not undo already written files. After closing settings return focus to the manager. At a narrow width move the buttons, keep readable statuses and scrolling.

In the application group by parent task, show the reason for waiting, a link to the log and available actions per permissions. While there is no snapshot, show loading. With an empty queue hide group actions. On an error offer resynchronization. Mark unavailable metrics with a dash. In the demo there are seven independent examples and fixed metrics. A profile change recalculates the available slots immediately; in the product, running processes finish a safe step.
