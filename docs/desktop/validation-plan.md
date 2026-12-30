# P00 · Test environment, manager and research

A protocol draft; the test environment is not ordered, not deployed and not started. Approving roles: product (scope and thresholds), Backend/SRE (route/queue), Security (recipients and isolation), Billing (ledger), QA (matrix and artifacts). Before launch, record the owners by name, a non-production origin, revision, seed, configuration and infrastructure budget. Test accounts, isolated secrets, synthetic data and a stub provider; real charges and external calls are prohibited. The [tasks.md](fixtures/tasks.md) rows are references, not test results.

## S57: device limits

| Profile     | Local tasks | Browsers | Builds | Indexing |
| ----------- | ----------: | -------: | -----: | -------- |
| Eco         |           2 |        1 |      1 | Minimal  |
| Balanced    |           4 |        2 |      1 | Adaptive |
| Performance |           8 |        4 |      2 | Full     |

Rust owns the snapshot of profile, capacity, lease and health. The server separately limits the account, model, tools and cloud budgets. A browser and a build occupy a local slot plus their own; resources are reserved atomically; one user input and one mutating run per folder. A profile change applies to new starts: an already issued slot gets the chance to finish its step safely, new ones wait until the load drops below the limit. A pause frees resources only on the executor's confirmation. An unsupported counter is a dash; server policy cannot be raised by a device setting. Test: all profile combinations, including a reduction 8→2 with busy slots, cancelling a waiting one and zero slot leaks.

## S58: event model, limits and stop

- The server and local journals do not replace each other. Proposed envelope: `schemaVersion, profileId, tenantId?, taskId, runId, parentRunId?, clientRequestId?, seq, timestamp, type, state, source, budgetDelta, reasonCode`. Source = Rust for local execution, Backend for cloud. The UI receives a filtered snapshot and sequence numbers; ignores duplicates, requests a snapshot on a gap, shows staleness when offline. No messages, keys, paths or hidden reasoning in telemetry.
- States: queued → running → paused/awaitingApproval → running → completed/failed; cancelRequested → cancelled only after confirmation. Isolation unavailable → blocked until resolved; a discrepancy → unknown until reconciliation. Terminal happens once; in a stop/done race show the outcome that actually won and the actual charges. Commands use an idempotency key and an expected version; a late ACK does not revive a deliberately stopped task.
- A grant is bound to the profile, project, task, resource/version, action, recipient and TTL. Strict deny for an unknown action, profile change, revocation or unsupported capability. A run fixes the model, CPU/RAM/time and credit limit; child tasks share one budget within the parent's reserve and cannot expand authority. The backend atomically reserves, records the actual spend and frees the remainder; the UI does not recompute the ledger.
- Stop of a selected run requires an owner check and an exact scope; Stop all explicitly confirms the set shown. When a parent is cancelled: prohibition of new children, cancellation of the queue and confirmations from already running children; a timeout expiry means partial/unknown stop and reconciliation, not a false success. Stop does not undo a written file; rollback is separate, by version. After the process closes do not promise local continuation; reconcile cloud status before a retry.

## Test environment plan: 100 × 5 = 500 logical tasks per run

1. Generate 100 independent test users with separate profiles and a fake ledger. For each, five deterministic tasks with the key `user-index/task-index` (2 chat, 2 document, 1 code/read-only). Use a fixed seed, reference revisions and zero network for the provider. Store only technical counters and pseudonymous IDs.
2. Three modes of 500 tasks each: (A) ordinary Account chat/stream and document/code mockups without Temporal, (B) Temporal/queue on fixtures separately from chat, (C) mixed load with a reserve for ordinary chat. Warm-up of 10 users, then steps of 25/50/100; repeat the runs three times, do not add up duplicates as new tasks. 500 tasks does not mean 500 executors running simultaneously.
3. Inject failures in separate sub-series: drop the stream after the first token and before done, retry of the same ID, unavailable executor, grant revocation in the queue, budget exhaustion, stop/done race, parent cancel and worker restart. Do not treat a stuck status as a free retry. Match the journal, outcome and ledger for every logical task.
4. Measure separately queue wait, first token, UI p95, time to final state/stop ACK, CPU/peak RSS of the whole tree, fairness between accounts, errors, reserves/charges. Stop on a foreign object, an unconfirmed recipient, real external traffic, a double charge, a run outside isolation, a lost effect or a secret leak. Proposed invariants: 0 foreign resources and repeat charges, 100% of tasks with a reconcilable state, 0 unclosed slots after drain. The UI p95 threshold is ≤100 ms from the Desktop plan; first measure network TTFT and stop ACK on a baseline and agree on an SLO; do not mix the P01 thresholds with the release ones from the README.
5. Save the config, seed, versions, a summary CSV with p50/p95/p99 and denominators, separately A/B/C and infrastructure errors. Clean the test tenant and queues only in the test environment, after first checking origin/namespace; export an anonymized protocol. A repeated attempt with a paid live provider is not part of the plan.

## Five interviews (a plan, not answers)

| Participant              | Observed task                                               | Hypothesis / check                                                        |
| ------------------------ | ----------------------------------------------------------- | ------------------------------------------------------------------------- |
| 1. Analyst               | Reconcile 740 and 620, open both A-102 rows                 | Finds the source and explains the difference without a hint               |
| 2. Operations specialist | Refuse cloud sending, continue locally                      | Distinguishes content on disk from what went to the recipient             |
| 3. Developer             | Select parts of the patch, reject the code, keep the report | Understands separate acceptance and checking against the current snapshot |
| 4. Reviewer/security     | Change project and recipient, stop a run                    | Understands revocation, confirmation and the boundaries of stopping       |
| 5. Keyboard/AT user      | Switch mode, find an artifact and leave the panel at 200%   | Focus returns, the order of actions and statuses are clear                |

30 minutes each: consent, a demo scenario without recording secrets, observations, then the questions "What has already been saved? What will be sent? What will undo affect?". Record time, hints, errors and verbatim answers only after consent. Zero interviews collected so far.

## Competitor measurement (not performed)

Candidates: Claude Code Desktop, ChatGPT Desktop and VS Code/Copilot Chat as different points of comparison; check the availability of specific functions and versions before measuring. On identical Windows x64/macOS arm64 16 GB machines, versions/plan/locale and network profile, use identical synthetic inputs: new chat + cancel; CSV→report with source and refusal of transfer; Git→diff viewing and selection of parts. Clean profile, 3 cold and 5 warm repeats, alternate the order; explicitly separate "capability absent" from "could not check". Record steps/errors/acceptance, UI p50/p95 and TTFT separately, process tree memory, presence of consent, outcome and recovery. Do not connect client data; compare public scenarios/permitted demos, make no real payments.
