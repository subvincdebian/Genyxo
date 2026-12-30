# Genyxo documentation

| Task                      | Where to start                                                              | What to check                                                                                                 |
| ------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Get into the project      | [Overview](../README.md), [local run](local-development.md)                 | [Web](../apps/web/README.md), [API](../apps/backend/README.md), [VS Code](../apps/vscode-extension/README.md) |
| Hand work to an agent     | [Instructions](../AGENTS.md), [change brief](briefs/change.md)              | [Definition of done](../CONTRIBUTING.md)                                                                      |
| Define a product scenario | [Product brief](briefs/product.md)                                          | [UX contract](../UX-CONTRACT.md)                                                                              |
| Design an interface       | [Visual rules](../DESIGN.md), [design system](design/README.md)             | [Tokens](design/tokens.md), [CSS and FSD](../apps/web/docs/styles.md)                                         |
| Change the API or storage | [Architecture](architecture.md), [ADR](adr/README.md)                       | [Compatibility and checks](../CONTRIBUTING.md)                                                                |
| Prepare a release         | [Deployment](../DEPLOYMENT.md), [package versions](../.changeset/README.md) | [Payments](payments-launch-checklist.md), [controls and recovery](SOC2-CONTROLS.md)                           |
| Report a vulnerability    | [Private channel](../SECURITY.md)                                           | Remove secrets and personal data from the example                                                             |
| Explore Desktop           | [Concept and prototype](desktop/README.md)                                  | [Design](desktop/design.md), [architecture](desktop/architecture.md), [phases](desktop/phases.md)             |

## Quick search

- [Agents](agents/onboarding.md) · [Choosing context](agents/task-routing.md) · [Checks](agents/verification.md)
- [Backend domains](domains/README.md) · [Team portal](domains/admin.md) · [Services](architecture/services.md) · [Context](architecture/system-context.md) · [Flows](architecture/data-flow.md) · [Dependency rules](architecture/dependency-rules.md)
- [Graph and change analysis](graphs/README.md) · [Package and entity map](graphs/overview.md)
- [API](api/README.md) · [Databases](database/README.md) · [Security](security/README.md) · [Tests](testing/README.md)
- [Operations](operations/README.md) · [Diagnostics](runbooks/README.md)

## How to keep this up to date

Commands belong to the manifest and workflow, style values to CSS, user expectations to the UX contract. An ADR explains the choice and the constraints. If behaviour diverges from the contract, record a reproducible example and agree the change of requirement separately.

When adding a document, include a link from here or from the relevant section. When moving a document, keep the old path through a short page with a link. For a new scenario, state the area, status, how to check it and the failure conditions. Keep data about a specific run in the check report.
