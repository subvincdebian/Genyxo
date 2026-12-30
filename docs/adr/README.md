# Architecture decisions

Retrospective records describe a choice visible in the code. The discussion history, approval date and approvers are not confirmed by the source data.

| ADR                                             | Status              | When to revisit                                          |
| ----------------------------------------------- | ------------------- | -------------------------------------------------------- |
| [0001. Workspace management](0001-workspace.md) | Implemented         | Change of build tool or independent release of a service |
| [0002. API contracts](0002-api.md)              | Implemented         | Merging the generators or changing the transport         |
| [0003. Themes and components](0003-themes.md)   | Implemented         | A shared theme for several clients                       |
| [0004. Long-running tasks](0004-workers.md)     | Implemented in code | Change of runtime or moving a queue                      |

## New record

Create the next number and a short file name. Include the status, context and constraint, the decision taken, the options considered, the consequences, the check and the condition for review. For a proposal, state the open question and the decision owner, if known. After agreement, add a link to the confirmation. When replacing a record, keep the old text and link both records. Leave local implementation details in the relevant documentation.
