# Choosing context by task

Start with one row. Widen the search if a contract at a boundary changes.

| Task                      | First document                                                             | Next check                                                              |
| ------------------------- | -------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| Fixing a function         | [Finding consumers](../graphs/README.md)                                   | Reproduce with the nearest test and check the direct consumer           |
| New function              | [Brief](../briefs/change.md)                                               | Identify the [domain](../domains/README.md) and acceptance criteria     |
| Screen or text            | [Design system](../design/README.md)                                       | States, focus, five locales and the [UX contract](../../UX-CONTRACT.md) |
| HTTP, SSE, SDK            | [API](../api/README.md)                                                    | Old client, broken stream, rights                                       |
| Schema, ledger, queue     | [Database](../database/README.md) and [execution](../domains/execution.md) | Concurrent retry and recovery                                           |
| Rights and organizations  | [Security](../security/README.md)                                          | Tenant switch, revocation, cache                                        |
| Incident or release       | [Diagnostics](../runbooks/README.md)                                       | Establish the environment and the rollout owner                         |
| New architecture decision | [ADR register](../adr/README.md)                                           | Describe the consequences and the condition for review                  |
| Desktop                   | [Plan](../desktop/README.md)                                               | Check the chosen phase and the availability of server functions         |

[Areas and sources](context-map.md) · [Handing over results](verification.md)
