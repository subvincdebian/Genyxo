# System context

[Architecture](../architecture.md) · [Services](services.md) · [Routes](data-flow.md) · [Dependencies](dependency-rules.md)

The diagram shows the variant with [nginx](../../nginx/conf.d/default.conf). A service being present in the sources does not confirm that it runs in the chosen environment.

```mermaid
flowchart LR
  User[User browser] --> Edge[nginx]
  Client[API client] --> Edge
  Edge --> Web[Next.js]
  Web --> API[NestJS]
  Edge -->|Socket.IO and webhooks| API
  Edge -->|selected v1 paths| Gateway[Go AI Gateway]
  API --> DB[(SQL)]
  API --> Redis[(Redis)]
  API --> Tools[Browser and Sandbox]
  API --> Temporal[Temporal]
  Workers[Workers] -->|queue polling| Temporal
  Workers -->|internal HTTP calls| API
  Gateway --> Providers[Model providers]
  Gateway -.->|when configured| Redis
  Probes[Synthetics] -->|checks| Edge
  Probes --> Snapshot[status.json]
  Status[Status page] -->|read| Snapshot
```

## Trust boundaries

- The browser sends requests on behalf of the user. On account switch, check server authorization, clearing of the client cache and closing of subscriptions.
- An external client has its own key and permission set. For stream reading, check access to the specific object separately from permission for the method.
- The worker and tool executors use internal routes. Protect them with the network and authentication. A request to act on behalf of a user requires a separate access decision.
- The status page is public. Before publishing, check that no request bodies, tokens or information about individual customers got into the snapshot.

For Vercel, compare the [rewrites](../../vercel.json) and the [deployment variants](../../DEPLOYMENT.md). Services with a persistent process require an explicitly assigned environment.
