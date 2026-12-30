# PostgreSQL 16: repeated Account request

Checked on isolated Docker containers, without AppModule, account, payment operations or provider. The test transpiles the current sources of the real [WorkspaceService](../../../../apps/backend/src/chat/workspace/workspace.service.ts) and [WorkspaceRecord](../../../../apps/backend/src/chat/workspace/workspace-record.entity.ts); modules not taking part in claim/replay are stubbed. TypeORM is connected to a real PostgreSQL 16.

To reproduce from the repository root, local images of PostgreSQL 16 Alpine and of the backend with runtime dependencies are already needed. The scenario does not download images, does not read the working env and does not publish ports. The password is random, the PostgreSQL storage is on tmpfs, containers and test credentials are cleaned up after the check:

```powershell
./docs/desktop/bench/docker-lab/request-claim-postgres-smoke.ps1 -BackendImage <local-backend-image>
```

**Confirmed:** the real unique index UQ_workspace_owner_key and the 23505/table/constraint fields from pg; six concurrent requests of one scoped key gave one capture and five 409s; a repeat reads the exact owner/kind/key through the master runner; a completed result is replayed; another owner has a separate key; a separately raised real primary key 23505 is not swallowed as a replay.

Two logical pools point to one disposable PostgreSQL: master selection and real SQL/errors are checked, but not the lag of a physical replica. The probe does not call ChatController, provider or debit. A separate [inert integration regression](../../../../apps/backend/src/chat/workspace/workspace.service.spec.ts) checks that the real ChatController does not call the payment/generation stubs a second time. A common atomic ledger, stop on a second replica, operability of the production route and release acceptance are not proven.
