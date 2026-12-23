# Browser P03 sidecar: disposable Account lab only

This dedicated process uses the existing isolated Docker Account laboratory; the ordinary `AppModule`, its public routes, the web app, and the user's operating-system trust store are unchanged. Browser approval is explicitly for a new synthetic account. It is **not** production Account sign-in and cannot switch to an existing user.

## Run only for final QA

1. From ProjectSite run `pnpm --filter subscription-api-backend run build`. Launcher mounts the compiled native auth directory and the one compiled chat fixture file read-only into the already verified lab Account image.
2. Generate a short-lived lab TLS leaf with an IPv4 SAN for **127.0.0.1** and a separate PEM CA trusted only by the testing Rust program/browser profile. Provide separate server certificate and private-key PEMs, not PFX. Do not commit, print or install private lab root keys or modify system trust. Set the native process's explicit CA **PEM** path as required by Desktop; the backend never receives the CA private key.
3. Use the **existing** lab’s project and fixture env file. The launcher checks the exact Docker Desktop Linux engine and internal network, expects a running unpublished Account instance, uses its local image ID (`--pull never`), and refuses to replace a matching sidecar.

```powershell
$lab = 'docs/desktop/bench/docker-lab'
& "$lab/native-sidecar.ps1" -Project <lab-project> -EnvFile <lab-fixture-env> `
  -ComposeFile "$lab/compose.yml" -BackendComposeFile "$lab/backend.yml" `
  -CertFile <server.pem> -KeyFile <server.key> -RelayOnly
# The identical command with -Start runs the dedicated sidecar for final QA.
```

Without `-Start` there is no container or port change. With it, the sidecar joins the private lab network, publishes **no Docker ports**, and listens only on **127.0.0.1:38443 inside its own container**. Use the dedicated host TLS byte relay bound only to **127.0.0.1:38443** and connected to that named container's literal loopback; it must not terminate TLS or accept arbitrary destinations. The only private services called are internal MySQL, Redis and `http://backend:3000` readiness and Account login. Only the fixture MySQL password, Redis password and Account JWT key are inherited, never the MySQL root credential. Deploy-time readiness: request `GET https://127.0.0.1:38443/auth/native/lab-health` using the CA PEM with normal TLS validation; expect `{"status":"ok","scope":"disposable-lab"}`. Do not use TLS bypasses. A failed startup logs a redacted fixed stage name and can be diagnosed without exposing credentials.

From ProjectSite, run [the relay](./native-tls-relay.cjs) as `node docs/desktop/bench/docker-lab/native-tls-relay.cjs <lab-project>` while the dedicated sidecar is running. An independent smoke test is `node docs/desktop/bench/docker-lab/native-sidecar-flow.cjs <ca.pem>`. It pins normal TLS trust to the supplied CA, simulates explicit browser POSTs, and verifies real Account login, MySQL ownership, Redis one-time code, local callback, PKCE mismatch/replay refusal and revoke. On the same relay it verifies that the P04 fixture rejects missing/revoked bearer, and a valid bearer receives a token before terminal `done`. **PASS** on the Windows Docker Desktop lab through the actual relay; this test does not launch a browser or inspect operating-system credential storage.

Closing the dedicated container sends SIGTERM; cleanup closes connections and attempts to delete only the synthetic owner this process seeded. Restart loses all in-memory native credentials. Redis authorization codes expire after 60s. Do not stop the existing Compose project or remove unrelated containers. If keeping the test Desktop running, keep the dedicated sidecar and its TLS PEMs available; closing or rotating that environment invalidates the lab login.

## Flow and constraints

- Native `POST /auth/native/start` exact PKCE S256 JSON gives `201 {browser_url, verification_code}`. URL path is `/auth/native/browser/<public lookup ID>` under the exact HTTPS origin; there is no query, redirect URI, state, code, password, verifier or bearer in it. The public locator alone cannot sign a user in, approve or exchange. Expired attempt and wrong browser get the same 404.
- **System browser** compares the eight digits shown in Desktop, clicks explicit synthetic-account sign-in, then explicit consent. The sidecar calls the native lab Account’s normal login with one randomly seeded test user, verifies the resulting real HttpOnly cookie by JWT and authoritative primary AuthSession/MySQL, then discards that cookie. Browser receives only a separate Secure HttpOnly SameSite=Strict cookie scoped to the consent page path. Each form requires exact Origin, that path-scoped browser binding and an independent CSRF value. Changing the lab account/session, decline, expiry or incompatible permission fails closed. No browser TLS downgrade.
- Approved browser returns **only** code and state in the POST form body to the exact IPv4 Rust callback; no JWT, bearer or verifier is returned through the browser. The origin and callback data remain pinned in Rust. Rust uses native `POST /auth/native/exchange`; replay, incorrect verifier or mismatched state are rejected. `GET /auth/native/session` checks the new opaque lab bearer, `POST /auth/native/revoke` revokes it. The ordinary direct browser authorize/cancel paths are unavailable in this sidecar: start/explicit consent cannot be skipped there.
- This listener also can host the deterministic **P04 chat fixture** via the same injected native bearer verifier. No provider request, data transmission to a third party, persistence of chat output, billing or payment is part of this fixture. `/chat/stream` is the isolated fixture, not the normal ChatService. Stop closes that SSE response; it does not prove production cancellation semantics.
- `LAB_JWT_SECRET`, the Account cookie, synthetic password and native bearer must never appear in console output, URLs, renderer, or screenshots. Browser acceptance/prerequisites on Windows/macOS and secure durable OS-secret storage are separate. This opt-in isolation does not enable a default production route or certify all product functions.

Regression checks: backend `src/auth/native-desktop/native-lab-browser.spec.ts` uses an isolated Nest/Fastify composition and injected synthetic sessions. The existing `native-account-smoke.ps1` checks real lab Account/MySQL/Redis independently; only the real browser/native run through this HTTPS listener establishes their composition.
