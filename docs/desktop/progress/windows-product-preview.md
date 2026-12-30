# Windows: ordinary build and official Genyxo

**Checked and left open:** Genyxo Desktop 0.1.0 Windows x64, ordinary interface (not Lab). Installer SHA-256 353D414D42C810B5B75F29983BFFC947568D754DD3F12FE3F78EDBAA5887AD68; installed EXE D267D48BEA67EBBA4337E2B23B1A4055491A55B9C19370625B11F9482567474E. The window is installed separately from Lab; at the check the PID was 2112, the original Lab was not closed. The artifact is in target/windows-account-preview-353D414D inside apps/desktop/src-tauri. Nothing was enabled or published in production.

In the installed WebView the model list reported "No native Account catalog is connected.", native chat sending was off. Pressing "Open Genyxo chat in browser" from the catalog actually opened the official https://genyxo.com/chat in the system browser, after which the Desktop window was returned to the foreground. Real web sign-in in this tab was left to the user; cookies, password and browser data were not passed to the application. No request to a model was sent. The flags of the real native Account are off, the ordinary bundle has no LAB IPC calls.

## Done in sources, not presented as production

- Windows contract of native Account: canonical HTTPS origin, separate PKCE exchange, system browser, Credential Manager and safe responses for the WebView; the catalog is available only after a verified session and does not by itself report permission to execute chat.
- The [server native Account](../../../apps/backend/src/auth/native-desktop/REAL-ACCOUNT.md) was checked through two local Nest instances, a real synthetic web login, primary MySQL and Redis. A repeat of the code is rejected, revocation is visible on both replicas, web logout revokes the issued native session. The official capability advertisement endpoint returned 404 in the public check.
- [Real catalog source and limited reading of conversation summaries](real-account-chat.md): server PricingService, exact current confirmed personal scope for the list, limit 25, without messages and mutations; the routes are not enabled in the standard AppModule. Stream/Stop are not announced for the product.
- Web Chat distinguishes traffic of token, done and a truncated response, does not lose the first visible response when an ID is assigned to the conversation. Three unsupported literal video IDs were removed, unavailability is shown explicitly. In PostgreSQL an exact repeat of an operation without a second capture was checked, with reading from the primary DB; the paid effect in the test was replaced with a stub.
- Local check: 102 Desktop Node tests, lint and production frontend build, 55 Windows Rust tests (2 optional lab skips); 49 targeted backend and 12 targeted web tests were additionally run in the merged tree. The Chrome/Edge TLS callback check, nginx and real activation on one working route are considered separately.

## Boundaries

This is not confirmation that real models work inside Desktop. For release, a closed product route with a verified BFF/ingress chain is needed, the real Account must be checked after an agreed activation, then an explicitly permitted test of the production chat stream, rights, idempotent spending and Stop. Do not treat synthetic tokens as real charges, do not transfer the browser session to the WebView, do not replace unsupported models with other models. A full comparison with Claude was not performed: [criteria](product-acceptance.md) and [parity map](product-parity.md).

## Reproduction

Windows Tauri x64: ordinary pnpm build, feature native-account, NSIS, Cargo --locked, unsigned for local check; do not add the LAB feature or frontend mode. Installation by digest into a new user folder through [windows-leave-running](../bench/windows-leave-running.ps1). The SeparateLab key checks the single known PID and its SHA-256, so as not to overwrite a previously installed copy. Removal of the new check is through the separate Genyxo Desktop entry, not Genyxo Desktop Lab. For the server test only the isolated [scenario](../bench/docker-lab/real-native-account-smoke.cjs), without keys of the working environment.

Additional local checks of the sign-in boundary: 2/2 responses of the real Nest controller (consent and refusal) passed through the current Web BFF policy. Edge confirmed a POST with exact Origin on IPv4 loopback; in an isolated pinned Nginx a full nginx -t and 13 proxied header variants were confirmed. The change removes the duplicate Referrer-Policy only for the exact POST address of consent with an allowed upstream policy; all other responses keep the common header. This is code and a local check, without deploying configuration or checking the domain with a real native session.
[Nginx test script](../bench/docker-lab/native-referrer-nginx-smoke.ps1)
