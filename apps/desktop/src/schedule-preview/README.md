# P15: calendar preview

`previewSchedule` describes only the passed window of 1–366 calendar days in the schedule's time zone. `next` means the nearest slot with status `upcoming` in this window, not a permitted launch. It does not start a task, does not create a timer, does not read the clock, does not save the schedule or results and does not send notifications.

- When clocks move forward, a non-existent local time is marked as skipped without a UTC instant. A repeated local time corresponds only to the first UTC instant. A monthly schedule on the 29th–31st falls on the last day of a short month.
- Information about a closed folder, sleep and computer unavailability is taken only from the passed observations with boundaries `[fromMs, untilMs)`. It does not apply to the cloud executor. A past slot without a result and without a proven skip stays `past-unconfirmed`; there is no automatic catch-up run.
- A pause and a currently exhausted limit hide the future launch but do not rewrite history. If a limit is set but the counter is unknown, the slot stays `limit-unconfirmed`. A recorded key denotes a record, not confirmation of a result or a charge.
- `scheduleSlotKey` fixes the project, schedule and UTC instant. It is suitable for matching synthetic data but does not replace atomic slot capture and deduplication in durable storage.
- `isQuietAt` is applied to notifications separately from execution. For an interval crossing midnight, the start day is used, with an inclusive start and an exclusive end boundary.

The preview does not replace the authoritative server time. The server calculation `scheduled/schedule.ts` and the conversion to Temporal `temporal/temporal.service.ts` do not yet have a common confirmed contract for a short month and clock changes. Before connecting, agreed rules and identical control examples in the server and Rust are needed. Binding to a project and Outputs, a trial run with explicit permission, separation of memory/Instructions, budget, notification delivery and durable observe/claim remain the next steps of P15.
