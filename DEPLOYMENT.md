# Deploying Genyxo

The applications are in `apps/backend`, `apps/web`, `apps/sandbox` (Python code execution sandbox, port `8080`) and `apps/browser` (Playwright headless browser service, port `8090`). Shared infrastructure
stays in the root: `nginx/`, `k8s/`, `helm/`, `gitops/`, `scripts/`.
Application configuration and module boundaries are described in `docs/architecture.md`.

## Environment compatibility matrix

The table reflects the target configuration. Before a release, confirm the actual limits, WebSocket transport, active consumers and availability of external services in the chosen environment. The maxDuration parameter by itself does not confirm WebSocket support. For Temporal, provide a separate [process](apps/workers/src/worker.ts).

| Feature                                                                         | Vercel (Serverless)                             | Docker Compose (Single-host)   | Kubernetes / Helm             |
| ------------------------------------------------------------------------------- | ----------------------------------------------- | ------------------------------ | ----------------------------- |
| Next.js Web + NestJS API                                                        | Yes (Fluid Compute, `maxDuration: 300s`)        | Yes                            | Yes                           |
| Socket.IO (Redis adapter)                                                       | Requires verification in the target environment | Yes (sticky `socket_upstream`) | Yes (`genyxo-socket-ingress`) |
| BullMQ workers / `ScheduledService` (`setInterval`) / `WorkspaceService` timers | No (disabled on serverless)                     | Yes                            | Yes (+ KEDA)                  |
| `apps/sandbox` (`SANDBOX_URL`, `SANDBOX_TOKEN`)                                 | No (requires an external service)               | Yes (optional)                 | Yes (optional Helm workload)  |
| `apps/browser` (`BROWSER_URL`, `BROWSER_TOKEN`)                                 | No (requires an external service)               | Yes (optional)                 | Yes (optional Helm workload)  |

## Vercel: Next.js and NestJS in one project

The root `vercel.json` defines the Services `web` and `backend`. In Vercel, Root
Directory is left empty, Application Preset is Services; Node.js 24 and Fluid
Compute are enabled. The domain belongs to one project. Next.js proxies `/api/*`
and `/auth/*` through the automatically created `BACKEND_URL` binding; do not set
it manually. `/socket.io/*`, `/health/*` and webhook endpoints go straight to NestJS.
`NEXT_PUBLIC_SOCKET_URL` is left empty for WebSocket on the current domain.

For the backend, `entrypoint: "src/main.ts"` and `outputDirectory: "."` are set explicitly.
This works around a [Services builder bug](https://github.com/vercel/vercel/issues/17651):
when `dist` is used, it places the entry point apart from the dependencies.
Building from sources keeps module resolution correct.

TiDB, Upstash and integration keys are configured in the project's Environment Variables.
`REDIS_URL` must start with `rediss://` for TLS. `FRONTEND_URL`, `SITE_URL`,
OAuth callbacks and the NOWPayments IPN URL must point to the public domain.
The production build of the backend on Vercel applies migrations itself after `nest build`
(`npm run db:migrate:vercel`; preview builds skip them, a migration error
stops the release). To run them manually, do so from `apps/backend`: `pnpm run db:migrate:prod`
after the backend build; production does not use schema synchronization.

NestJS uses one HTTP server with the Redis Socket.IO adapter. The client connects
with `transports: ["websocket"]`, `addTrailingSlash: false` and re-reads notifications
after reconnect. The `/socket.io` path avoids a redirect before the HTTP Upgrade; Vercel
closes the connection at the function duration limit (here 300 seconds).
Persistent BullMQ consumers are disabled on Vercel; SMTP sending is awaited before
the HTTP response, with no background retries. Paid AI APIs and payments have
their own terms and are not included in free hosting. Hobby allows only
non-commercial use; this deployment does not change the provider's terms.

Documentation: [Services](https://vercel.com/docs/services),
[NestJS](https://vercel.com/docs/frameworks/backend/nestjs),
[WebSockets](https://vercel.com/docs/functions/websockets).

## Local development

Follow the [run instructions](docs/local-development.md) for Node.js 24, pnpm 10.5.2 and Docker Compose. For sandbox and browser, set separate `SANDBOX_TOKEN` and `BROWSER_TOKEN`. Take into account the port remapping in the local overlay.

Before a migration, check the [DB type and lock support](docs/architecture.md). For PostgreSQL, follow the [instructions for a new database](apps/backend/README.md). Check RLS with the application role before enabling traffic.

## Production on a single Docker host

Prepare `apps/backend/.env` with real passwords and keys, correct
`SITE_URL`, `FRONTEND_URL`, `ALLOWED_ORIGINS` and provider callback URLs.
Passwords from the example must not be used. The production launcher does not create `.env`.

Place a valid TLS full chain in `nginx/ssl/cert.pem`, the private key
in `nginx/ssl/key.pem`. The files are ignored by Git and excluded from the Docker context;
in production they are mounted read-only. Configure DNS and certificate renewal
on the host. Self-signed certificates are allowed only for the basic local stack.

```sh
bash scripts/prod.sh up
# Windows: ./scripts/prod.ps1 -Action up
```

The launcher uses `docker-compose.yml` and `docker-compose.prod.yml`:
it checks the configuration, builds images, starts MySQL/Redis, runs
`db-migrate`, then starts the applications with `up -d --wait`.
A migration error stops the rollout. Already running applications remain active
during the migration: schema changes must be compatible with the previous
version (expand/contract). Rolling back images does not roll back database changes.
Before a risky migration, a verified backup and a recovery plan are needed.

The backend has three replicas, web two, Nginx one: its host ports are fixed.
This is a single-host configuration; multiple hosts are served by Kubernetes/Helm.
This Compose file is not a supported Docker Swarm stack.
To restart, use `restart`, to stop `down`, to view `status`
or `logs`. `down` without `--volumes` preserves data.

HTTP is redirected to HTTPS; `/health` and the ACME challenge are available over HTTP.
Nginx routes pages, `/api/*`, `/auth/*` to Next.js, Socket.IO and direct
backend endpoints to NestJS. The production stack does not expose MySQL/Redis externally.
Redis uses `noeviction`, because it also holds BullMQ jobs;
monitor memory, queues and write errors.

## Kubernetes: prerequisites

You need an available cluster, registry access to the images, a StorageClass/PVC for the DB,
MySQL and Redis, ingress-nginx, TLS/cert-manager and a configured ClusterIssuer.
HPA requires metrics-server; production Helm values with KEDA require the KEDA CRDs
and controller. The chart installs the applications and the migration Job, not the databases.

For raw manifests, prepare a real `k8s/02-secret.yaml` based on
`k8s/02-secret.example.yaml` and check `k8s/01-configmap.yaml`.
The file with real secrets is ignored by Git. Do not apply the example as production.
When internal databases are used, MySQL/Redis from `k8s/database/*-statefulset.yaml`
must be ready before the applications are deployed. The network policies assume
MySQL/Redis in the same namespace with the expected labels; external databases require
a corresponding egress change.

```sh
bash scripts/k8s-deploy.sh
```

The script checks the manifests, requires a real Secret, applies the base
configuration and policies, recreates the migration Job and waits for it to finish.
Only after success are the workloads applied and the rollout checked.
Set the same immutable image tag in the backend Deployment and the migration Job,
as well as the required frontend tag, before applying the manifests.

## Helm and secrets

Recommended path: a Secret `genyxo-secrets` prepared in advance in the release
namespace with the keys from `k8s/02-secret.example.yaml`. The values must match
the actually configured MySQL/Redis and the integrations in use.

```sh
helm lint helm/genyxo --set secrets.existingSecret=genyxo-secrets
helm template genyxo helm/genyxo \
  -f helm/genyxo/values-production.yaml \
  --set secrets.existingSecret=genyxo-secrets

# IMAGE_TAG: a published commit SHA or another immutable release tag.
helm upgrade --install genyxo helm/genyxo \
  --namespace genyxo --create-namespace \
  -f helm/genyxo/values-production.yaml \
  --set-string secrets.existingSecret=genyxo-secrets \
  --set-string backend.image.tag="$IMAGE_TAG" \
  --set-string frontend.image.tag="$IMAGE_TAG" \
  --atomic --wait --timeout 10m
```

A managed Secret is also supported through a private values file in `.secrets/`;
do not pass secret values in shell arguments and do not commit them.
Empty mandatory credentials and known placeholders stop rendering.
Without `existingSecret`, Helm stores the managed values in the release metadata: access
to it must be restricted. The presence of an external Secret and of services is checked
when the Job actually runs, not during offline `helm template`.

Pre-install/pre-upgrade and Argo PreSync run the migration before the workloads.
A separate migration ConfigMap is created for the Job, and for managed credentials
a separate migration Secret: a failed migration does not replace the configuration
of running applications. These passive hook resources are kept until the next
run and are not removed automatically together with the Helm release; after the
application is fully removed, clean them up separately. `--atomic` does not roll back DB data.

## Replicas and realtime

Socket.IO uses Redis Pub/Sub for notifications between backend replicas.
Polling needs affinity to a replica: Docker Nginx uses `ip_hash`,
Kubernetes uses a separate `/socket.io` Ingress with cookie `GENYXO_SID`, Path `/socket.io`.
Web enables credentials for cross-origin socket connections; allowed
origins must exactly match the frontend addresses.

Pub/Sub delivery is best effort; persistent notifications are read from the DB.
The auth cache is shared in Redis: a role change made by another replica becomes visible
after invalidation. This does not eliminate the existing race between cache filling
and simultaneous invalidation. Stopping the backend closes the local BullMQ
workers and does not pause the shared queue. A persistent backend/worker is mandatory
for queues and Socket.IO: the Vercel HTTP handler does not replace them by itself.

The migration runner holds an advisory lock on a dedicated MySQL master connection,
releases it after the migrations and exits the CLI with an error after cleanup.
Database errors are not printed in full in deployment logs.

## CI and GitOps

`.github/workflows/ci-cd.yml` checks paths/lockfiles, Compose, deployment
regressions, TypeScript/lint, backend tests, builds, API contract drift and browser
tests. It then publishes images to the lowercase GHCR repository and scans backend,
web and Nginx. HIGH/CRITICAL stop the deployment; findings require a fix
or a separate justified decision, they must not be silently ignored.

`.github/workflows/deploy-production.yml` runs after a successful build and
scan of a main branch commit and skips outdated commits. The production
job uses the GitHub environment `production`, the secret `KUBECONFIG`
(base64 kubeconfig), an already prepared `genyxo-secrets`, production values
and the same commit SHA for the backend and the migration Job. While the secret
`KUBECONFIG` is not set, the deployment is skipped with a warning, and the job
remains successful: a green status without a cluster does not mean a rollout. An invalid
secret or a Helm error stops the job. Configure environment protection and registry pull access
in GitHub/the cluster itself; the repository files do not create these settings.

CI owns the production rollout by default. The production Argo Application
is left with manual sync. To move to automatic GitOps, first disable
the CI deploy and set immutable image tags in the GitOps configuration; after that
enable automated sync. Two controllers must not change the release at the same time.
The staging Application uses a separate namespace and separate credentials.

## Backups and dev certificates

`bash scripts/db-backup.sh` saves the selected `MYSQL_DATABASE` (or
`MYSQLDATABASE`, default `genyxo`) from `MYSQL_CONTAINER` (default
`genyxo-mysql`). `BACKUP_DIR` sets the directory; `RETENTION_DAYS` is a whole number
of days to keep, default 14. The password is taken inside the container from
`MYSQL_ROOT_PASSWORD` and is not passed in Docker/mysqldump arguments.
After a successful dump and gzip, the temporary private file is renamed
into the finished archive; on error the incomplete file is deleted, old copies are kept.
Rotation is performed after a successful save. Verify restoration
in a separate DB and keep copies off this host; a local archive does not protect
against loss of the host. The dump does not include MySQL accounts or grants of other databases.

Local certificates are created with `bash nginx/generate-dev-certs.sh` or
`./nginx/generate-dev-certs.ps1` with OpenSSL in PATH. The scripts check the OpenSSL
result, clean up temporary files on error and keep an existing pair.
An incomplete existing pair requires a manual check. The certificate contains a SAN
for localhost/127.0.0.1 and is intended for development.

The container version is tied to the commit SHA. A separate [release process](.changeset/README.md) applies to the SDK, CLI and extension.

## Pre-release check

```sh
pnpm run check
pnpm run check:compose
pnpm run test:tooling
pnpm test
pnpm run build
pnpm run contracts:sync
# Browser tests after the build and Chromium installation:
pnpm run test:web
```

Backend e2e requires real test MySQL/Redis. The infrastructure tests
use mocked Docker/kubectl; Helm tests check real rendering.
These checks do not replace a staging rollout, CNI/Ingress checks, Redis failover,
backup restoration and load testing before production.

## Production page checks

After a successful Vercel Production deployment or a completed Helm upgrade,
`.github/workflows/check-production.yml` checks the public site at
`https://genyxo.com`. Run **Production page checks** manually in Actions to
repeat it. The workflow uses the default branch and never accepts a URL,
cookies or credentials from the deployment event.

The guest check exercises both health endpoints, 21 desktop routes in Chromium
and nine mobile routes in WebKit. It scrolls the catalog to load off-screen
logos. It fails on HTTP errors, failed network requests, missing checkout
methods, repeated document loads, blank or broken pages, horizontal overflow,
console errors and preload or policy warnings. It reports the route and failure
category without recording response bodies. A failure requires investigation
in Actions and does not roll back the release.

To check the local Docker stack with Playwright browsers installed, run
`node apps/web/scripts/check-release.mjs --local` from the repository root.
Run `pnpm --filter genyxo-frontend exec playwright install chromium webkit`
if the browser binaries are missing. Guest checks do not submit forms,
complete payments, validate signed-in account data or verify a release SHA.
