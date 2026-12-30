# P03: Account verification in an isolated lab

The [adapter](./lab-account-sessions.ts) is not imported into `AuthModule`/`AppModule` and adds no routes, tables, environment variables or background tasks. It is intended for a one-off lab process and synthetic accounts only. Live production cookies/keys must not be passed.

## Explicit wiring in a lab script

Use an already initialised TypeORM `DataSource` of a **disposable** Account DB (schema read mode; no need to run migrations for this adapter) and a `JwtService` with the same _lab_ key that the test environment uses. The launch working directory must not contain a user `.env`. First perform an ordinary login through Account / web proxy as a synthetic user. Pass only the raw value of the HttpOnly `gx_session`, not the UI marker and not the whole HTTP header. Do not print cookies, bearers or configuration values.

```ts
const nativeStore = new EphemeralLabNativeSessions();
const testAdapter = new LabNativeAccountSessions(
  labJwtService, // JwtService from lab Account or one configured with its lab key
  new PrimaryAccountBrowserSessions(disposableDataSource),
  nativeStore,
);

const browser = await testAdapter.fromBrowserCookie(labCookie);
// If null: do not continue. The HTTP contract has consent/PKCE/state separately.
const grant =
  browser && (await testAdapter.issueForActiveBrowserSession(browser));
const principal =
  grant && (await testAdapter.fromNativeBearer(grant.accessToken));
// To verify: a real /auth/logout with labCookie, then fromNativeBearer → null.
// Do not log principal IDs or credentials; output only the check results.
```

For a separate local harness with the [P03 HTTP module](./native-http.module.ts), pass the same adapter into `identity` and `sessions`, a separate `CodeStore`, the exact HTTPS consent origin and an explicit `nativeAuth: true`. Only a test module may import it. Do not call issue directly in a network route: it is an internal seam after the atomic use of the code.

## Verification boundaries

- The signature and lifetime of the browser JWT are verified by the existing Nest JwtService (HS256); the web marker and the lab bearer are not accepted as a cookie. The exact ID of the existing `AuthSession` is computed as a hash of the JWT, as in Account. Reading goes by the pair (ID, account) on master; the join checks the lifetime, revocation, owner and the current user version. The record's lifetime must match the signed lifetime of the JWT.
- The issued bearer is a new opaque secret with a separate namespace; the store holds only its digest and metadata. Its lifetime is no more than 5 minutes and no longer than the parent browser session. At issue, the source web session is re-checked, and on every use the active parent, the version and the currency of the separate native session are checked. Revoking the bearer itself does not revoke the web session; web logout and global revocation invalidate child lab sessions.
- The store is intentionally volatile (up to 100 records, one process, no automatic TTL service; expired entries are deleted on access and on insert). A restart breaks all lab tokens. Generation and the DB check do not form a distributed transaction; the repeated check narrows the race, but a request already executing after authorization is not revoked retroactively.
- The ordinary [JWT guard](../jwt.strategy.ts) **does not accept** the opaque lab bearer; the profile and other product routes do not start supporting it. In a separate lab-only guard, you may call `fromNativeBearer` and pass the Account principal only after success; permissions on the organisation and the object are checked further by the ordinary rules. The product needs a shared persisted session lifecycle/DB transaction boundary, device/tenant binding, subscription revocation, a separate decision on a native Account guard and issuer point, replica switching tests, the system browser and Keychain/Credential Vault. Do not substitute this by enabling the web JWT for native.
- The [regression spec](./lab-account-sessions.spec.ts) uses a real JwtService with random test keys, a fake primary query runner and a limited lab store; it does not access a real DB and by itself does not prove web/Rust/proxy E2E. For a real local MySQL, use the separate lab smoke above.
- The [Docker smoke](../../../../../docs/desktop/bench/docker-lab/native-account-smoke.cjs) passed separately with a real local AppModule, disposable MySQL/Redis and a synthetic profile: ordinary web login → primary read of `AuthSession` → one-time Redis code → separate lab bearer; reuse of the code was rejected, ordinary web logout invalidates the bearer. The script does not register native HTTP routes and does not replace an actual check of the system browser, Rust or two OSes.

Check: `pnpm --filter subscription-api-backend run test --runInBand src/auth/native-desktop/lab-account-sessions.spec.ts`.
