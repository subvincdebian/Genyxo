# P04: local response after signing in to Desktop

The [fixture route](../../../../apps/backend/src/chat/native-reconciliation/native-chat-lab.ts) is connected only by explicit registration in a separate P03 lab sidecar. It accepts HTTPS from the installed client through the test environment's listener; the regular AppModule, ChatController, web proxy, Gateway and paid provider do not get this route. The route tests listen only to IPv4 loopback HTTP and do not check TLS or the installed build.

| Action             | Fixture behaviour                                                                                                                                                                                                                                                                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Start              | `POST /chat/stream` on the same sidecar origin. Only an active separate lab bearer from P03; cookie, Origin and browser fetch headers are rejected. Exact JSON: `message` (non-empty, up to 4096 UTF-8 bytes), `model: "lab-deterministic"`, `clientRequestId` (8–64 ASCII characters of letters, digits, `_`, `-`).                                                           |
| Receive            | 200, SSE: conversation → `Genyxo stream check 🧪` → pause → `. Local fixture.` → done. `creditBalance: 0` exists solely for the shape of the transport DTO. No account and no real balance is read; the request text is not returned, not stored and not sent outside.                                                                                                         |
| Stop               | The native client closes reading of one response. The sidecar clears the wait on socket close; after a noticed close or a failed repeated session check it does not write done. Between revocation and the check, the current session may be in processing. This is not a remote server-side cancellation of generation: there is no separate stop endpoint, no model was run. |
| Repeat             | A repeat of an accepted `accountId + clientRequestId` gets 409, even after EOF, cancel or signing in again in the same process. Another account does not share the key. There is no auto-retry, replay, history, status for recovery or charge confirmation. After the fixture restarts, the table of accepted keys disappears; this is not production idempotency.            |
| Other capabilities | Documents, attachments, projects, tools, search, queue, shared history, real pricing and writing are turned off or outside this route. Do not present a demonstration success response as a supported product chat.                                                                                                                                                            |

Local check from the root, with backend dependencies installed:

```powershell
pnpm --filter subscription-api-backend test --runInBand src/chat/native-reconciliation/native-chat-lab.spec.ts
```

Confirmed on Windows: 4 HTTP loopback tests passed. One test detects the first token before the completion release gate and then the exact done; three more check authorization and DTO boundaries, key repeat after disconnect and account separation, and revocation after the first token. Scoped ESLint and the full backend tsc passed. These tests do not load AppModule and do not start a provider.

## Observation in the installed Windows application

This step is required separately; a green service test does not replace it.

1. Launch an allowed installed **lab** build and an isolated P03 sidecar. For observation, you can set `doneDelayMs: 4000` when registering the chat fixture (100–10000 allowed; 1500 by default). Sign in with a test account through the regular lab flow; leave a new empty chat. Do not publish the login, bearer or cookies.
2. In a separate PowerShell 7, start a passive observer on the already open program. If several windows are running, determine the PID of the right installation yourself; do not take the first process blindly.

   ```powershell
   pwsh -File docs/desktop/bench/docker-lab/native-chat-installed-check.ps1 -DesktopPid <PID>
   ```

3. Send one synthetic message. The observer does not activate the window, does not type text and does not connect to a debugging port; it checks exactly the window of the specified process. The result counts as successful only on two consecutive PASS: the first token is presented as visible UI Automation text while the final response and completion status are absent; then the full response and status are visible. A timeout, a minimized WebView, an unavailable accessibility tree or an already shown response are not success.
4. Separately, on a new message, stop the stream before done and make sure the part that appeared is kept without auto-retry. A repeat of an already used ID is checked per contract by the HTTP test; use only synthetic text, do not send documents or data. Sign out directly in the test environment's web Account and check that the next new launch is not authorized; the UI sign-out state is checked separately.

Not checked by this report: launch of the installed build, a specific window/DOM, production TLS/PKCE, the regular cloud chat, distributed reconciliation, performance and macOS.
