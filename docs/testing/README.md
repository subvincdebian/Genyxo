# Choosing checks

[Commands by package](../../CONTRIBUTING.md) · [CI](../../.github/workflows/ci-cd.yml) · [Launch conditions](../local-development.md)

| Level        | What it proves                                       | What to check separately                           |
| ------------ | ---------------------------------------------------- | -------------------------------------------------- |
| Unit         | Logic branches and dependency errors                 | Network protocol and real transactions             |
| Contract     | Request and response shape and client types          | Rights, status, event order                        |
| Integration  | Compatibility of a specific driver, schema and roles | Another engine, recovery and rollout               |
| Browser      | Route behaviour in the chosen configuration          | Real providers when fixtures are used              |
| Static graph | Known dependencies, controllers and entities         | Calls through DI, dynamic paths and queue delivery |

At the start of a regression, record the original failure. After the fix, check the main scenario, refusal and retry. For infrastructure, use an allowed test environment. Report skip, cache, absence of suitable tests and successful execution separately.

To change the analyser, run `node --test scripts/tests/graph.test.mjs scripts/tests/docs.test.mjs`, then `pnpm docs:check`. For migration checks, use an [isolated database](../../apps/backend/README.md).
