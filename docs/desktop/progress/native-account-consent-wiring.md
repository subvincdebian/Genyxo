# Native Account: separate personal-history approval and local HTTP acceptance

**Local source and isolated Docker acceptance only.** The public production site, ordinary users, browser profiles, credentials, providers and databases were not accessed for this check.

## User-visible contract

- Default sign-in still grants Account identity only. With the separate, explicitly provisioned history option, a **new** consent page also offers "Sign in and allow reading personal chat history". It says what can be read and excludes projects, attachments and sending messages. Deny and sign-in-only remain available.
- A widened decision is recorded when the browser attempts to approve it, not at token exchange. The option must have been offered on that attempt, still enabled on that replica, and selected on the separate form bound to the same browser account/session. Existing attempts, codes and native sessions do not gain rights on rollout. No extra grant is accepted in the native start/exchange body. Browser and renderer never receive the bearer.
- The ordinary Account entry points, browser return form and login-only response shape are unchanged. The shared AppModule native issuer is reused by the optional [history module](../../../apps/backend/src/chat/native-reconciliation/native-personal-history-app.module.ts) and the signed-in [price metadata endpoint](../../../apps/backend/src/chat/native-reconciliation/native-product-models.module.ts). An entry in the configured catalog is neither a provider authorization nor evidence that a model can run.
- [Exact BFF form route](../../../apps/web/src/fsd/shared/server/native-handoff-policy.ts), [Account consent and registration](../../../apps/backend/src/auth/native-desktop/real-native-account.module.ts), [regressions](../../../apps/backend/src/auth/native-desktop/real-native-account.spec.ts).

## Reproduction

From repository root, on Docker Desktop with the dedicated internal, no-host-port lab already running:

```powershell
& docs/desktop/bench/docker-lab/native-consent-http.ps1 -Project <existing-dedicated-lab-project>
```

The [launcher](../bench/docker-lab/native-consent-http.ps1) verifies the exact engine, role labels, a single internal network and no published ports. Only then the [source packer](../bench/docker-lab/native-consent-http-pack.cjs) passes the checked-out web and backend handlers to a separate disposable process. Each Nest server listens only on its container loopback. The web route forwards by real HTTP; choosing a replica does not replace the handler, Account session store, SQL or Redis. Only runtime fixture values are generated; no production configuration, TLS root, user profile, migration or paid call is needed.

**Observed on Windows Docker Desktop:** ordinary login issued the disposable Account's HTTP-only cookie; signing into the native flow without that cookie showed sign-in; login-only and a separate explicit personal history decision produced different effective permissions. The actual Next decision response preserved the reviewed form. PKCE exchange succeeded once across two independently composed Nest instances; a fresh third instance handled existing sessions. Recent list/detail read the two newly persisted synthetic turns from MySQL; a login without history approval could not read them, and moving a chat to a project or archiving it excluded it. Revocation and browser logout subsequently invalidated native verification. The browser is simulated in this Docker run. The [test data helper](../bench/docker-lab/native-personal-history-smoke.cjs) cleans only rows it created.

The same HTTP run checked the configured signed-in model catalogue: an unsigned guest got 401; login-only access returned a nonempty, no-store price listing with stream and stop disabled.

**Windows browser callback, independent transport pass:** an ephemeral headless Edge profile displayed the exact BFF-reviewed, synthetic return form at an in-memory `.invalid` origin, then submitted it to an actual ephemeral IPv4 listener from the Desktop Rust source. The browser formed its own Origin, body and headers; Rust accepted the code, Edge displayed the successful return, and the code was absent from the response. Only the localhost callback was allowed on the wire. No ignored certificate error, trust root or DNS override was used. This is a transport check with synthetic values, not a browser login against the deployed issuer.

```powershell
# VS developer environment, from apps/desktop/src-tauri, with repo web dependencies and installed Edge
cargo test --locked --offline --features native-account --bin genyxo-desktop edge_submits_approved_form_to_real_windows_listener -- --ignored --nocapture
```

[Windows browser driver](../../../apps/web/tests/windows-native-callback.mjs) · [actual Rust callback and opt-in test](../../../apps/desktop/src-tauri/src/native_loopback.rs).

## Limits and rollback

This is not a deployed workflow or an installed-user acceptance. In particular, a fresh Nest replica is **not** an application restart, a Redis failover or a Windows vault restoration. The release executable pins `https://genyxo.com`, accepts only the real issuer, uses the system trust store, and opens the system browser; it cannot honestly be pointed at this private Docker test. The earlier lab executable uses a different bearer and test chat provider. No DNS/hosts changes, OS root import, TLS exceptions or use of an existing profile are part of this run. Real deployment readiness still requires approved canonical ingress, ops-managed keys, authoritative DB configuration and Redis failover procedures. Per-user model entitlement, actual generation, stop and billing are separate and unverified by these checks.

To disable optional personal history, disable its dedicated deployment gate and remove the optional reader: no new scope is offered and there is no serving history route. Decommission outstanding scoped sessions before reenabling any incompatible issuer. To disable the native rollout altogether restore the default unregistered Account composition. No schema changes or production cleanup were made or required by this work.

## Native Profile and Usage reads

A deployment with `GENYXO_NATIVE_WORKSPACE=1` serves these routes without `GENYXO_NATIVE_PROFILE_USAGE`: the workspace grant already covers both reads. The separate flag still decides whether the narrower Profile and Usage choices are offered. The workspace changes the name through its own `name-save` operation, and `account-avatar` also returns a Google or Facebook picture, loaded by the server only from those hosts.

The native Account deployment additionally requires `GENYXO_NATIVE_PROFILE_USAGE=1` to offer Profile or Usage consent or serve these routes. An existing native token remains at its original scope; the user must approve the separately labelled choice on a new browser sign-in. Login-only, history-only, profile-only, profile and usage, and combinations with personal history remain distinct. Each form is bound to the offered attempt and the same browser Account session. Denying or signing in alone grants no new read and never permits changes, spending, or model calls.

| Exact GET                                | Data and authority                                                                                                                                                                                                                                                                                                                |
| ---------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/api/auth/native/profile`               | Bounded display name and email projected from the current Account master. Existing Account identity alone does not reveal these fields.                                                                                                                                                                                           |
| `/api/auth/native/usage/7`, `/30`, `/90` | Current Account credit balance and approved spend-ledger summaries by UTC day and ledger label. At most 64 top breakdown labels; totals cover **all** approved spend rows. Pending spend, purchases, refunds and other owners are excluded. Requests count ledger entries, not free model activity, raw requests or chat history. |

The [native module](../../../apps/backend/src/profile/native-account-profile.module.ts) independently verifies scope and identity before and after master access. Missing route/config is 404, missing grant on a valid login is 403, and revoked/invalid tokens are 401. It does not send avatar data, payment items, security metadata, provider availability, organizations or settings changes. Responses are private and not cached. The [shared ledger reader](../../../apps/backend/src/profile/profile-usage.ts) is called by the ordinary Web Profile and native API; it chooses only the known database-specific day expression while sharing the owner/status/type/time predicates, descriptions and totals. The desktop output bounds and redacts unsupported controls; it does not supply fictional zeros when the ledger cannot be read.

The Docker command above **passed** for real synthetic MySQL and Redis: the native projection agreed with actual regular Web Profile name/email; the native credit balance plus all three time windows matched actual Web Profile/Usage API requests. Confirmed the expected totals for approved spends and excluded pending and out-of-window rows and a purchase. Guest and identity-only calls could not read, Profile-only did not grant Usage, combined consent enabled both, and web logout invalidated Usage. No model requests or production operations were performed. To roll back only Profile/Usage, remove its deployment flag plus routes and revoke the affected outstanding consent sessions before a future re-enable if policy changes.

## Display-name write is a separate opt-in

`GENYXO_NATIVE_PROFILE_NAME_WRITE=1` is additionally required, alongside the independently enabled native Profile gate and canonical Account provisioning. A new consent page offers a dedicated **Sign in and allow changing my display name** choice. The form names exactly what can change and requires the same active browser Account, a write-specific CSRF token and an attempt whose stored offer included name editing. Neither an older attempt nor an Account, history, Profile or Usage token becomes editable. The name-write session can read the basic profile to show it before editing; it does not receive Usage, history, tools or billing rights. It remains a short-lived native session; the write boundary checks the same Redis permission plus the locked parent session and Account before storage.

The [native name route](../../../apps/backend/src/profile/native-display-name.module.ts) provides exact `GET /api/auth/native/profile/name` to disclose edit readiness and its current raw, bounded name baseline only to a write-consented client; unsupported legacy values are reported as conflicts. The only write is exact `POST /api/auth/native/profile/name`; ordinary Web mutation remains independent. The body has only the new display name and the last read name (or null). Two edits from the same previous name cannot both overwrite it; a conflict requires reloading and reviewing before retrying. No email, password, avatar, security, billing or workspace changes are accepted. Names displaying differently from their stored legacy value may conflict and must use the regular Web editor until an exact native baseline is available. Rollback is disabling the dedicated write flag and revoking outstanding write sessions if re-enabling under a different policy. No production flags were changed.

## Production receipt: auth-only issuer (2026-12-22)

The final signed-origin v2 candidate is live on the canonical alias `https://genyxo.com` (Vercel deployment `dpl_Gce6z6pLtKaMkRtf91Bdk9pvU16W`). The homepage returned HTTP 200, and a guest request to `GET /api/auth/native/capabilities` returned HTTP 200 with `no-store` and exactly `genyxo-native-account-v1` as the public protocol. The v2 version applies to the internal signed Web-to-Nest assertion; it does not change the Desktop protocol. The production native profile, history and models routes still returned 404. The profile write, generation, cancellation and billing were not activated.

The no-DDL release guard read the actual MySQL migration ledger: 26 applied and 0 pending. It did not run migrations or write the schema. The repository’s `master` was not changed by the Vercel promotion. Earlier failed candidates were rolled back by restoring the previous deployment to the production alias and rechecking homepage HTTP 200. Keep that rollback path if the canonical capability or homepage check regresses.

This production check did not use a real user account. The installed Windows flow still needs an explicit browser approval and verification of the native session and logout before sign-in is marked complete end to end.

### Production follow-up: direct normal sign-in (2026-12-22)

Vercel deployment `dpl_HSK3SB7Zf9xRe3pHtLdewGNkuCgG` is live on the canonical alias. The guest checks confirmed native start HTTP 201, direct HTTP 303 to normal `/sign-in`, sign-in HTML HTTP 200, and terminal HTTP 401 on the exact resume route without an Account session, with no redirect loop. The homepage and guest capability remained HTTP 200. Native profile, history and models remained HTTP 404. The no-DDL guard reported 26 applied MySQL migrations and zero pending; no migration was run.

A separate isolated Edge run rendered the candidate normal sign-in component, submitted a disposable Account over actual HTTPS to the local Docker test bridge, automatically returned to the exact consent screen, and completed explicit approval, the real browser loopback POST, one-time exchange and revocation on test MySQL/Redis. The source-exact full HTTP run also verified consent was still required. Neither check used a production account; Google sign-in was not exercised.
