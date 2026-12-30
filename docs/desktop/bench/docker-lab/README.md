# Isolated Docker Desktop lab

A disposable local test environment. The `isolated` network has no external route. Backend, MySQL and Redis do not publish ports to the host, do not read existing `.env` files and do not mount working folders. MySQL and Redis data are temporary, in `tmpfs`; removing the containers destroys them. Do not store test passwords in the repository or chat.

- `compose.yml` brings up MySQL 8.4 and Redis 7. `backend.yml` adds the current AppModule with a test schema and external transport turned off.
- Use only the verified local context `desktop-linux`, a unique project name and an explicit `--env-file` with random `LAB_MYSQL_PASSWORD`, `LAB_MYSQL_ROOT_PASSWORD`, `LAB_REDIS_PASSWORD`, `LAB_JWT_SECRET` and a local `LAB_IMAGE`. The regular dev Compose reads the existing backend `.env` and uses fixed names: do not use it for this run.
- Build `LAB_IMAGE` from a cleaned local snapshot of the sources with the [backend Dockerfile](../../../../apps/backend/Dockerfile). Do not include `node_modules`, working environments, tokens or keys. The build may download dependencies; anonymous builder telemetry may be turned off in the local copy. The runtime stays only in the closed network.
- Check: `docker --context desktop-linux compose --env-file <fixture> -p <lab> -f compose.yml -f backend.yml up -d --wait`, then `exec -T backend` and Node fetch only to `http://127.0.0.1:3000/health/readiness`. Do not run chat/model, payments, SMTP or publishing. Redis CAS is checked through a separate disposable protected IPv4 loopback probe, if a test from the Docker host is needed.
- To stop, use only the identifier of your own temporary Compose project and the same files; do not apply a global `prune`.

The real AppModule does not enable the new opt-in adapters P03–P05 by default. Backend readiness does not prove end-to-end sign-in, native credentials, cancellation, charge or recipient confirmation.

Current build status: [test environment report](../../progress/local-docker.md). The runtime layout is fixed in the regular Dockerfile. The historical backend-layout.Dockerfile was applied only to old local images; it is not needed for the fixed image.

## Opt-in native session on real local storage

The additional [native-account-smoke.ps1](native-account-smoke.ps1) starts one temporary process inside the backend container. Before starting, it requires exactly the closed Docker lab, no published port and a test schema. It creates a synthetic Account, takes a real HttpOnly cookie through the regular login, verifies `AuthSession` with a query to the primary MySQL, passes a one-time code through Redis, issues a separate lab bearer and confirms that a real web logout revokes it. Reuse of the code is checked. It prints nothing from a credential and does not connect native endpoints to the regular AppModule. The native bearer lives in the bounded memory of this test process; Desktop browser/IPC, Keychain/DPAPI, the two OSes and production bearer storage are not checked by this.

The same script checks an isolated P04 reader on a synthetic row of a real MySQL WorkspaceRecord: processing → complete, another owner does not find the row, an amount without a final ledger entry stays unknown. The probe row is deleted only by the owner/id created by this check, the regular AppModule and ledger are not changed.

The [redelivery probe](scheduled-delivery-smoke.ps1) runs the [fixture](scheduled-delivery-smoke.cjs) only inside a verified lab backend. The native Account smoke is needed first. Pass the same Project, EnvFile, ComposeFile, BackendComposeFile. It checks a real MySQL unique index, a synthetic paused job and an executor stub; a repeat does not call the executor, the script deletes only its own rows.

The [lease check in PostgreSQL 16](scheduled-lease-postgres-smoke.ps1) uses the real ScheduledService and TypeORM driver, with stubs instead of the provider, payment and sending. It requires only a local backend image with dependencies and a previously available local postgres:16-alpine; it publishes no ports, does not read the working env and removes its own containers.

The [lease check in MySQL 8.4](scheduled-lease-mysql-smoke.ps1) uses the same local lab and two independent TypeORM connections. It checks concurrent capture, lease preservation on edit, takeover and rollback on a real unique constraint. Charges, provider and notifications are replaced by stubs; only synthetic rows are used.

The Docker-independent [stream smoke through the real web proxy and HTTP controller](chat-stream-proxy-smoke.md) uses only loopback and stubs for external effects. It complements, and does not replace, the Account smoke in containers.
