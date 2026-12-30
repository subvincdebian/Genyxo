# Change brief

Copy the sections you need into the task. For unknown conditions, state how to check them and which decision depends on them.

## Result

- Who performs the action, where do they start and what gets in the way now?
- Which observable change means success? What is out of scope?
- Which route, component, endpoint, queue and storage are affected? Attach links to sources and tests.

## Acceptance scenarios

| Condition                | Action               | Observable result                                                | Check         |
| ------------------------ | -------------------- | ---------------------------------------------------------------- | ------------- |
| Access and data exist    | Main action          | The change persists after a refresh                              | Name the test |
| No data or rights        | Open the same screen | Empty state and refusal are distinguishable, others' data hidden | Name the test |
| Response delayed or lost | Retry the action     | No double effect, recovery available                             | Name the test |

## Handover

State consumer versions, rollout order and rollback method. For UI, add locales, themes, widths, focus and reduced motion. For data, describe the invariant and the check after migration. For an external operation, state the test environment and the limits of permission. Attach command results and the list of unchecked scenarios.
