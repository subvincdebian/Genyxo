# Code graph

[Package and DB overview](overview.md) · [Dependency boundaries](../architecture/dependency-rules.md) · [Request path](../architecture/data-flow.md)

## Questions about the sources

Run from the root with Node 24 and dependencies installed. The queries analyse the current tree, including new files outside the Git index. They do not need a local JSON.

```sh
pnpm graph:focus ProfileController.getProfile
pnpm graph:focus /v1/messages
pnpm graph:focus org_memberships
pnpm graph:impact apps/backend/src/profile/profile.controller.ts
pnpm graph:impact packages/sdk/src
```

`focus` prints the number of matches and up to three entries per section. `impact` goes from a source file or directory along the reverse links of imports, calls and HTTP. Depth 1 means a direct consumer. Dependent packages are printed separately from the manifests, even if no specific import is found. Brief mode shows the first 20 results. For machine processing, use `pnpm --silent graph:impact packages/sdk/src --json`. An empty set of dependent files does not rule out external clients.

## Updating and CI

- `pnpm graph:generate` builds the overview and the local `docs/graphs/code.json`. The JSON file is ignored by Git. The overview includes a checksum of the structure without line numbers.
- `pnpm docs:generate` also checks links and directory coverage. Include the overview changes in the same commit. After renaming or changing a route, check the meaning of the related guide.
- `pnpm graph:check` compares the reproducible overview with the sources. `pnpm docs:check` additionally checks instructions, coverage, links and package boundaries. `pnpm architecture:check` combines the FSD check and the cross-package dependency check.
- CI checks freshness against the sources of a clean checkout. Regenerate the local JSON copy before reading it directly.

## JSON schema v1

| Section                    | Source and limitations                                                                                                                                                                     |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| packages, dependencies     | Direct internal dependencies of manifests, including development dependencies. Direction is from the consumer                                                                              |
| files, imports, unresolved | Local TS/JS imports and re-exports, literal require/import, web alias, simple Go internal imports and neighbouring Python modules. For Go, a package import expands into its files         |
| calls                      | Resolved TypeScript calls and constructors with a body in the indexed TS/JS files. Includes the line number, caller and callee. Anonymous functions may belong to the parent symbol        |
| routes, requests, api      | Nest decorators, literal Go HandleFunc, static fetch, apiSchemaFetch and request. A match by method and path, taking /api and parameter templates into account, gives a candidate to check |
| tables, relations          | TypeORM entities and properties with a static target. Check the driver schema and constraints against the migrations                                                                       |
| cycles, valueCycles        | Strongly connected components of the import graph with explicit type-only links and after excluding them. The second group may include imports that the compiler will remove               |

The analysis area is the source files in the application and package roots and under src, app, cmd, internal. Tests, declarations, generation into dist and third-party code are excluded. The graph does not model runtime DI, arbitrary URLs, environment-specific proxies, external events, reflection or execution order. For access, payment, migration and queues, read the corresponding [domain](../domains/README.md).
