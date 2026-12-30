# Genyxo Desktop

[Project documentation](../README.md) · Concept and demo prototype. Application readiness is checked separately.

**The choice for the first release is Tauri 2 + Rust, React, TypeScript and the existing Genyxo API.** Create a new client in `apps/desktop`. Ship Windows and macOS together. Then ship a Linux version. The main bet is a single task in which you can go from a question about data to a document and a code fix, verify them and accept each separately.

| What to open                             | What it is for                                                                                                                      |
| ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| [Interactive mockup](prototype.html)     | Open locally in a browser. Find a duplicate order, move from the report to the code and decide what to keep. All data is demo data. |
| [Design and 58 screens](design.md)       | Navigation, content, errors, accessibility, panel behaviour and keyboard shortcuts.                                                 |
| [Architecture and API](architecture.md)  | Stack choice, process boundaries, real controllers, server gaps, permissions, storage and updates.                                  |
| [18 phases and ready prompts](phases.md) | Copy the P00 block into a working chat. After checking the result, proceed along the dependencies.                                  |

The current state of the working window, the server routes and the boundaries of Code mode are described in the [workspace report](progress/workspace-client.md).

## Interface

The reference for all phases is the [Genyxo web chat](https://genyxo.com/chat). We keep the navigation, model, scope, greeting and message field. The switcher has two modes. Genyxo combines conversation, file analysis and document creation. Code is meant for repositories and reviewing changes. Folder, branch and permission controls appear where they are needed. At start the right panel is closed.

In the mockup, choose **Order analysis → Open report** to see document work inside a conversation. **Fix duplicate orders** opens Code. The two buttons on the right of the header toggle Activity and Files. The Ctrl / Cmd + K search has filters, and the session menu offers rename, pin, move, fork and archive. The mockup original uses resources from `apps/web/public` and `docs/desktop/preview`.

### When features become functional

| Phases  | Which actions become available                                                                  |
| ------- | ----------------------------------------------------------------------------------------------- |
| P01–P02 | Menu, back and forward, modes, panels and controls on fixtures                                  |
| P03–P04 | Profiles, projects, search, groups, pins, supported models and reasoning levels                 |
| P05–P06 | Folders, step log and the Manual / Auto / Read only policy                                      |
| P07–P09 | Recent artifacts, Outputs, Changes, branch viewing and isolated checks                          |
| P10–P12 | Updates, notifications, tests and a synchronous release for two OSes                            |
| P13–P15 | Parallel sessions, connections, controlling a task from another device, instructions and memory |
| P16–P17 | Linux, team permissions and version reconciliation                                              |

The new estimates are not confirmed. The original timelines below refer to the base scope. Recalculate P02, P04, P06, P14 and P15 after P00, especially the cost of remote control.

## Workspace settings

**Agent manager** opens from Genyxo and Code. In the demo, choose Performance → Eco, close the settings and compare the queue with Balanced. Pause a task to free the slot for the next one. Stop all requires confirmation. Reset demo restores the examples. CPU and memory figures are notional.

**Profile → Settings** or **Ctrl / Cmd + comma**. The [S45–S57 map](design.md#settings) describes 13 sections. The mockup uses local examples. External service and OS settings require separate integrations.

In P00, check the existing profile pages and the API. In P01–P04, create the shell, personalization, account and limit reading. In P05–P09, connect permissions, files and Code. In P10–P12, check notifications, updates and release. Implement the remaining settings together with the corresponding P13–P17 capabilities. Recalculate timelines in P00. The original estimate does not include the full scope of these integrations.

## Where to try to win

The first audience is developers, technical leads and small product teams who receive a task in chat, work through documents and fix code. The benefit for a person without a repository must be complete already at the finished report stage.

| Reference                                                                                                                                                                                                  | What it can already do                                                  | What to check in Genyxo                                                                                   |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| [Claude Cowork](https://support.claude.com/en/articles/13345190-get-started-with-claude-cowork) and [schedules](https://support.claude.com/en/articles/13854387-schedule-recurring-tasks-in-claude-cowork) | Working with files, connections and recurring tasks                     | Time from export to a finished report with reproducible figures and sources                               |
| [Claude Code](https://code.claude.com/docs/en/overview)                                                                                                                                                    | Reading and changing a project, running commands                        | Time from a disputed report line to a verifiable fix with a regression test                               |
| [ChatGPT](https://learn.chatgpt.com/docs/features) and [Codex](https://learn.chatgpt.com/docs/environments/git-worktrees)                                                                                  | Projects, tools, long-running tasks and parallel work through worktrees | How often context has to be repeated, how fast individual parts of the result can be checked and accepted |

These features already exist on the market. The Genyxo hypothesis is that the user will finish a mixed task faster when every conclusion is linked to a source, every change can be viewed before it is written, and costs and data recipients are visible before launch. Also check against the user's usual toolset, including an IDE and spreadsheets. Until measured, the claim "better" remains a goal.

## One scenario on which we build the product

1. The user opens the "Storefront" project and selects a synthetic order file. It has four rows of 300, 120, 120 and 200. The two identical rows have ID A-102. The export rule is one paid order per ID.
2. A local calculation shows 740 across all rows and 620 across unique orders. When the totals do not match, the user has to choose. The model explains the difference only after the data to be sent is confirmed.
3. The user clicks the conclusion "Duplicate of 120". Rows 3 and 4 open on the right. They save a Markdown report with links to the sources. The original export stays unchanged.
4. The user chooses "Fix calculation" and points to a repository. Genyxo proposes a patch and a regression test. Choosing code, permitting the transfer, running a check and applying are separate decisions.
5. The user keeps the report, accepts or rejects the patch. After applying, undo is available with a check that the file has not changed. After a restart, the result, checks and spend are visible.

Use the same route for other scenarios. For example, from customer reviews get a list of recurring problems and an interface test. From an error log, an incident summary and a verifiable fix. From a specification, a list of risks and a documentation patch.

## Release boundaries and timelines

A bottom-up estimate assuming stages are completed sequentially. The assumption is 2 desktop engineers, 1 backend/infrastructure engineer, 1 QA with automation, and a designer and a product lead part-time. The product lead is responsible for scenarios and acceptance. Desktop is responsible for the client and installers. Backend for permissions, API, budget and execution. QA for test data, compatibility and recovery.

| Milestone       | Phases  | From start            | When it can be shown                                                             |
| --------------- | ------- | --------------------- | -------------------------------------------------------------------------------- |
| Tauri prototype | P00–P01 | 2–3 weeks             | The built client opens on both OSes                                              |
| Alpha           | P02–P04 | 7–11 weeks            | Sign-in, projects, model choice, history, stream, stop and reconciliation        |
| Internal MVP    | P05–P08 | 15–23 weeks           | The connected path "file → answer → report → patch", preview and undo            |
| Closed beta     | P09–P10 | 20–31 weeks           | Isolated checks, signed builds and updates                                       |
| Version 1.0     | P11–P12 | 22–34 weeks           | Comparative report, general admission and simultaneous Windows and macOS release |
| Next versions   | P13–P17 | By priority after P12 | Parallel tasks, browser, MCP, memory, schedules, Linux and collaboration         |

This is a planning estimate, without waiting time for external access, certificates and approvals. Recalculate it after P01 and P05 before fixing a date. For a single developer, re-estimate the scope. The first cut when resources are short is to stop at P08 for an internal demand check. Do not promise to run other people's tests without P09. An external release of any scope still needs signatures, updates and P10–P12 acceptance.

**After P12**, start the P16 Linux port first by default. Order P13–P15 and P17 by beta results. Until demand is confirmed, postpone a full IDE, training our own model, control of the whole computer, local inference, an extension store and an editor for all Office formats. Port existing web features according to user tasks.

## Quality criteria and comparison

The values below are starting targets. There are no current measurements of the application yet.

| Metric              | Proposed condition                                                                                                                                                                                                       |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| First useful result | At least 4 of 5 pilot participants find the duplicate and save the report on their own within 5 minutes. This is a comprehension check.                                                                                  |
| Answer quality      | At least 27 of 30 reference tasks are accepted by criteria set in advance. Numeric conclusions contain no unconfirmed amounts.                                                                                           |
| Comparison          | On mixed tasks, the median time to an accepted result is at least 20% lower than the best comparable baseline scenario with no lower share of correct decisions. Count full cost and number of interventions separately. |
| Reliability         | Zero lost user changes, cross-account leaks, unauthorized actions and double charges in the mandatory matrix. Any such case blocks the release.                                                                          |
| Responsiveness      | On fixed Windows x64 and Mac arm64 machines with 16 GB of memory, p95 cold start to ready input ≤ 3 s, local input response ≤ 100 ms. Measure the network separately.                                                    |
| Resources           | Target up to 350 MiB of total private memory at idle without an editor after 60 s. Document the measurement method for each OS. Test 1000 messages and a 5000-line diff.                                                 |
| Beta                | Proposed threshold of 99.5% crash-free sessions with at least 1000 observed sessions per OS. With a small sample, state the exact number and make a separate risk decision.                                              |

**How to compare.** Prepare 10 chat tasks, 10 document tasks and 10 code tasks. In the last two groups, set aside 5 mixed tasks each in advance. Include a double order, conflicting values, a stale source, a user edit on top of a patch and a broken stream. Assign each task a correct result, prohibited effects and a timeout. Run at least three times per product, alternating the order. Use the same source material, time limit, permissions and instructions. Record the date, OS, plan, model, available tools and the reason for excluding a scenario. Do not zero the time of failures; count the timeout. Separately compare the same model class where possible. A person checks the result without the product name. Publish the sample size, spread and limitations. If there is no access to a competitor, mark the comparison as not performed.

**Economics.** Keep the Genyxo account and credits at first. Show the next step forecast, the permitted limit and the confirmed spend. Do not convert credits into money without a current price plan. Separately calculate the cost of an accepted task: model, execution and storage expenses of all attempts, divided by the number of accepted results. Compare with a subscription separately at the same amount of work. Design new price plans after beta data.

## The first ten working days

| Days | What to do                                                                                                                       | Output                                                    |
| ---- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| 1–2  | Walk users through the mockup. Check the availability of Mac, Windows, CI, test accounts, certificates and the test environment. | List of blockers and owners                               |
| 3–4  | Trace sign-in, routes, SSE, stop, payment and file transfer. Compile a task set.                                                 | P00 register and test data                                |
| 5    | Agree on MVP scope, authorization and measurement criteria.                                                                      | P00 decision                                              |
| 6–8  | Build the first local window and typed bridge, check SQLite and packaging.                                                       | Two builds or an explicit note on an unavailable platform |
| 9–10 | Run installation, measure resources, check a restart and write out the remaining risks.                                          | Preliminary P01 report and refined estimate               |

Start with the [P00 prompt](phases.md#p00). This set describes the project and demonstrates the interface. It deploys nothing and does not change the live API.

## How we introduce parallel work

P01 measures the shell and simulates load. P02 provides the S57–S58 interface on examples. In P06 we connect the log and limits of available operations, in P09 we check stopping isolated processes. Before P12 we publish only confirmed capabilities. P13 opens parallel development after queue and conflict testing. P14–P17 extend the rules to the browser, schedules, Linux and teams. In P01, re-estimate timelines taking into account Rust, the test bench and two system WebViews.
