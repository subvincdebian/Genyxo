# Genyxo product brief

Working description of the web product. Sources: [design](../../DESIGN.md), [workspace contract](../../UX-CONTRACT.md) and [routes](../../apps/web/app).

## Main task

The user picks a suitable model, sends a request, receives a response and returns to the conversation. Before a paid action, it is important for them to understand model availability and balance limits. An integration developer uses the API and client packages separately from the web session.

| Phase                | Expected result                                        | Edge case                                                    |
| -------------------- | ------------------------------------------------------ | ------------------------------------------------------------ |
| Introduction         | The model's purpose and the way to start are clear     | The demo does not promise provider access                    |
| Sign-in              | After confirmation, the right account is available     | An expired link gives a clear next step                      |
| Choosing and sending | The model and request state are visible                | Lack of credits does not destroy the draft                   |
| Response             | Progress, completion and available actions are visible | A broken stream is distinguishable from a completed response |
| Return               | The chosen history opens                               | On account switch, old data is hidden                        |
| Top-up               | The balance reflects a confirmed event                 | A repeated webhook does not double the credit                |

## How to evaluate a change

For the affected phase, reproduce the success and failure paths. Compare the result on a phone and from the keyboard. As signals, you can measure the share of completed responses among started requests and the time from sending to the first fragment. Count cancellations and provider errors separately. Target values require baseline measurements. Request content is not needed for these metrics.

[Desktop](../desktop/README.md) has its own scenario and release plan. The existence of a prototype does not confirm that server functions are ready.
