# Context map

| Fact needed            | Authoritative source                                                                                            |
| ---------------------- | --------------------------------------------------------------------------------------------------------------- |
| Command and version    | [Root manifest](../../package.json), the consumer's manifest, lockfile, [CI](../../.github/workflows/ci-cd.yml) |
| Process responsibility | [Services](../architecture/services.md), [flows](../architecture/data-flow.md)                                  |
| Affected files         | [Impact analysis](../graphs/README.md) and search by event or table name                                        |
| Real rights and writes | Guard, service, transaction and a negative test from the [relevant section](../domains/README.md)               |
| Expected behaviour     | Brief, UX contract, ADR and test specification                                                                  |

For a large task, first state the path and symbol. Open the implementation, one direct call and the neighbouring test. Extend the chain only when crossing between processes or when data diverges. In the report, link to files and checks. Do not copy the graph JSON, the full API specification or long logs.

Example for the profile: [client](../../apps/web/src/fsd/entities/session/use-session-profile.ts) → [controller](../../apps/backend/src/profile/profile.controller.ts) → [session checks](../domains/authentication.md). For a new user, check when the previous state is cleared.
