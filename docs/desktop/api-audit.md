# P00 · Genyxo Desktop API audit

ProjectSite snapshot: `215e41f7da33dda7927c9d6c9639043cf6dccba2`, 22.12.2026. This is a **contract based on local code**, not an inventory of production. A check of the live proxy with a stand-in upstream is given below. Nest, the database, the paid provider, the installed Tauri client and the deployed route were not run in this pass.

**Conclusion.** The account API is responsible for web sign-in, projects, history and price. The Gateway for SDK clients is a different API with its own key and a different recovery protocol. Neither the web marker nor the Gateway key solves the native login problem. For the MVP, first confirm sign-in and revocation on two OSes, a stream with a single charge, reconciliation of an unknown result and consent for a specific recipient. Until then, mockups and local work without sending are safe.

## Sign-in → real proxy → end of response

1. The [sign-in page](../../apps/web/app/sign-in/page.tsx) opens [AuthPage](../../apps/web/src/fsd/pages/auth/ui/AuthPage.tsx). The form calls `postAuth("login", {email,password})` at `/api/auth/login`; for OAuth the page exchanges a one-time web code through `postAuth("exchange",{code})`. On success it stores the marker and navigates to the permitted screen. Do not carry password collection in the WebView or browser storage over as a separate native protocol.
2. [Catch-all Next](../../apps/web/app/api/%5B%5B...path%5D%5D/route.ts) exports the [proxyBackendRequest](../../apps/web/src/fsd/shared/server/backend-proxy.ts) methods. It strips only the `/api` prefix, builds the URL on the server-configured `BACKEND_URL`, carries over the query, permitted headers and body; Set-Cookie and the stream go back. Service endpoints are not part of the client contract. The limit on the declared Content-Length in the proxy is not a guarantee that a file is acceptable or that there is a right to hand it over.
3. [Auth](../../apps/backend/src/auth/auth.controller.ts) returns the JWT in the HttpOnly cookie `gx_session` (with Secure in production), and the JSON `access_token` is a **marker**, not a secret for a later call from another process. [Session extraction](../../apps/backend/src/auth/session-cookie.ts), [JWT strategy](../../apps/backend/src/auth/jwt.strategy.ts): expiry, version, user and revocation are checked. POST `auth/session` moves the former bearer into a cookie and does not create a native grant. The web OAuth callback returns to web sign-in, and the exchange DTO contains only code.
4. [ChatApp](../../apps/web/src/fsd/widgets/chat/ui/ChatApp.tsx) creates temporary records and makes `POST /api/chat/stream` with cookies, the message, the model and an optional conversationId. At this point the web code does not pass clientRequestId. [ChatController](../../apps/backend/src/chat/chat.controller.ts) takes userId from the guard, decides on the model for auto, rejects an unsupported model and an empty request, checks related objects, claims the retry key (if given), checks/charges the cost. Only then does it start SSE and call [ChatService](../../apps/backend/src/chat/chat.service.ts).
5. [Serializers](../../apps/backend/src/common/serializers/chat-events.serializer.ts) and writing in ChatService: conversation assigns the ID, token adds text, done carries the final messageId and creditBalance. Error branches may return error, conversationId and rolledBack; there is separate refund handling. Do not promise a refund on any stop. With an undetermined network outcome, re-read the history and balance, do not charge and do not retry automatically. Closing the response body is not equivalent to a confirmed stop of generation.
6. **Observed mismatch:** the server and its replay pass `token`; the current ChatApp branch appends `delta` or `content`. The proxy does not rename fields. The target desktop decoder must assemble two fragments, replace the temporary ID with the server one and show the current balance. The presence of HTTP 200, a single done or a closed reader is not proof of a visible answer. Do not execute an unsupported informational type; reject an important unknown action.

## Operation table and admission boundaries

Here `A` = the source of truth is the Genyxo account; identity is determined by the server, not by an ID passed from the UI. `G` = the separate Gateway. "0" means that no credit charge per call was found in the checked handler, not the absence of infrastructure expenses. The flag names in the table are **proposed release switches**, not existing keys. The owner is a role, not an assigned person. The checks in the last column are planned on a synthetic test environment unless marked PASS.

| Action and path (for A in the browser add /api)                                                                     | Input → output, access check                                                                                                                                                                                                                                                                                                                                                                                       | Data, owner, cost                                                                                                                                                   | Admission condition / missing API; test                                                                                                                                                                                                                                                                                                        |
| ------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A POST auth/login, auth/exchange; POST auth/session, auth/logout                                                    | LoginDto(email,password) or OAuthExchangeDto(code) → Set-Cookie + marker; session requires jwt; logout revokes the session and clears the cookie                                                                                                                                                                                                                                                                   | A/Identity; 0                                                                                                                                                       | web path confirmed in code; **nativeAuth OFF**. Test sign-in→profile→logout→401; an expired sign-in leaves the draft locally.                                                                                                                                                                                                                  |
| A GET profile; GET profile/sessions; POST profile/sessions/:id/revoke                                               | JWT → id,name,role,credits etc.; only the owner's sessions                                                                                                                                                                                                                                                                                                                                                         | A/Accounts, 0                                                                                                                                                       | **accountRead** after nativeAuth. A user change resets cache, windows, links, subscriptions; on refusal do not show the old profile. [Profile](../../apps/backend/src/profile/profile.controller.ts)                                                                                                                                           |
| A GET chat/projects, chat/conversations; GET chat/history/:id?before=&limit=                                        | guard → userId, numeric id; last page in message order; X-Has-More, next page by before                                                                                                                                                                                                                                                                                                                            | A/Chat, 0                                                                                                                                                           | **historyRead**: check the page boundary lookup, another user's object is not disclosed; offline, show only an explicitly permitted snapshot of one's own profile.                                                                                                                                                                             |
| A GET chat/workspace/projects/:id/files/:fileId; GET chat/workspace/library; PATCH chat/workspace/conversations/:id | userId from guard, both IDs when reading a file; patch body is checked in the service. A cloud link and a local folder are different object types                                                                                                                                                                                                                                                                  | A/Workspace, 0 for reading; the user's files on disk belong to the user, not the server                                                                             | **workspaceRead**: access revocation invalidates links/tabs. Require a test for profile change; until then, local files only through picker/IPC. [WorkspaceController](../../apps/backend/src/chat/workspace/workspace.controller.ts)                                                                                                          |
| A POST chat/route                                                                                                   | RoutePreviewDto: message?, metadata files?, mode?, preference? → RouteDecision; JWT; accounts for balance and price                                                                                                                                                                                                                                                                                                | A/Model routing, 0 for preview; this is not a public guarantee of price/provider                                                                                    | **routePreview**: check auto with a zero balance and a vanished model; display the new choice, do not silently replace the recipient.                                                                                                                                                                                                          |
| A POST chat/stream                                                                                                  | [StreamMessageDto](../../apps/backend/src/chat/dto/stream-message.dto.ts) extends [SendMessageDto](../../apps/backend/src/chat/dto/send-message.dto.ts): model, message? ≤2000, ≤20 files(name,mime_type,data?,size?), conversationId?, projectId?, presetId?, clientRequestId?, mode?, routePreference? etc. message or files are not empty. validateChatInput checks access to the conversation, project, preset | A/Chat + Billing; [Pricing](../../apps/backend/src/chat/pricing.service.ts) sets model.cost; >0 → deductCredits, shortfall → 403; 0 is not charged                  | **accountStream**: two tokens→one answer→done; separately, insufficient funds before SSE, SSE error after start, network loss and retry. Do not show the text of arbitrary errors as an action.                                                                                                                                                |
| A POST chat/stream retry                                                                                            | [WorkspaceService](../../apps/backend/src/chat/workspace/workspace.service.ts) claimRequest and the [unique record key](../../apps/backend/src/chat/workspace/workspace-record.entity.ts): userId+kind+key; 8–64 ASCII letters/digits/_/-. complete → replay of the stored answer before charging; processing/failed or changed fingerprint → conflict                                                             | A/Chat + Billing, replay is not a new paid request. The fingerprint includes message/model/conversationId/projectId/presetId/files; not all StreamMessageDto fields | **safeRetry OFF** until two simultaneous retries, a restart and reconciliation of the charge log. mode, recipient, grant keys and other parameters must not be changed with the same ID. WorkspaceService is registered [in the module](../../apps/backend/src/chat/chat.module.ts) but is optional in the controller: check the actual build. |
| A GET chat/workspace/generating; POST chat/workspace/stop                                                           | JWT → {conversationIds,nextTaskAt}; StopGenerationDto with conversationId **or** clientRequestId → {stopped}. Only the activeStreams of the current userId and instance; a stop does not roll back what is already written                                                                                                                                                                                         | A/Chat; does not initiate a new paid request. Final expenses only according to the server                                                                           | **cancelBasic** after stop/done and a stop during the first message on the test environment; stopped=0 is not proof of completion. On a disconnect, mark "reconciling", do not issue a false "cancelled".                                                                                                                                      |
| A GET chat/message-status/:id                                                                                       | Numeric **messageId**, owner check → isReady,isError,videoUrl,errorDetails. Not the status of an arbitrary request                                                                                                                                                                                                                                                                                                 | A/Media, 0                                                                                                                                                          | **requestStatus OFF**. A read status by (userId,clientRequestId) with canonical IDs and outcome is needed, including after a restart. For now show history/"unknown"; do not resend the request, do not zero the balance.                                                                                                                      |
| A POST chat/run                                                                                                     | RunSnippetDto: python, code ≤20000 → processing of a server snippet; jwt and throttling. This is not an environment for checking an arbitrary local repository                                                                                                                                                                                                                                                     | A/Sandbox, the price of a run is not separately confirmed. There is no repository executor                                                                          | **repoExec OFF**; in the MVP, diff/export; in V1, an isolated snapshot, CPU/RAM/time quotas, write restriction, no network/keys by default. Check stopping the process tree and that the original is unchanged. [Server runner](../../apps/sandbox/runner.py)                                                                                  |
| A GET profile/usage, profile/transactions, billing/purchases                                                        | JWT, userId of the current profile → usage/purchase history. Never confuse an external payment with an attempt to run a task                                                                                                                                                                                                                                                                                       | A/Billing, 0 for viewing, amounts authoritative on the server                                                                                                       | **billingRead** after reconciliation with the server transaction; when offline, the last check with its date, without the client calculating the debit. Mutations/purchase are hidden in the MVP. [Billing](../../apps/backend/src/billing/billing.controller.ts)                                                                              |
| G POST /v1/messages; POST /v1/chat/completions                                                                      | A different origin and a [scoped API key check](../../apps/ai-gateway/internal/auth/apikey.go), messages:write / chat:write; external Anthropic/OpenAI format, not an Account DTO. The [SDK](../../packages/sdk/src/client.ts) passes a Bearer API key                                                                                                                                                             | G/API Platform: org/user principal, quotas/accounting separately; do not promise the same balance or account price                                                  | **gatewayConsumer OFF**: the SDK is not a way around native login. The client for an individual does not ask for an API key. Check the SDK only on a separate developer test environment.                                                                                                                                                      |
| G GET /v1/streams/{stream_id}/events                                                                                | streams:read, stream_id + Last-Event-ID (or last_event_id), a different event type; [HTTP router](../../apps/ai-gateway/internal/httpapi/server.go)                                                                                                                                                                                                                                                                | G/Stream store; reading does not prove access to A events of the same name                                                                                          | The account UI has no such resume. Do not enable the bridge until the stream binding to the owner, retention and price plans are separately confirmed; check the lifetime and gaps only on the test environment.                                                                                                                               |

## Four blocking decisions

| Capability                                    | What the existing code does not confirm                                                                                                                                                               | Responsible / decision before enabling                                                                                                                                                                                                              | Test environment criterion                                                                                                                                                                                                    |
| --------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| System sign-in with return to the application | The web callback to sign-in and the exchange of one code are not a desktop contract with PKCE and an exact redirect                                                                                   | Identity + Desktop: block the P03 authorized mode, do not replace it with a built-in web password. Secret only in Rust system storage                                                                                                               | Two test profiles; one-time callback with state, expiry and cancel; a repeat does not create a session; revocation stops subsequent operations; the secret is not visible to the WebView                                      |
| Undetermined outcome                          | The request table stores state, but the checked controllers have no public get by clientRequestId. A POST replay is not a neutral read                                                                | Chat + Billing: offer no paid auto-retry until there is a contract; agree on the key retention period, handling of a stuck processing state and amount reconciliation                                                                               | A disconnect before the first conversation, after the last token and after done is saved; one final answer, one ledger entry or an explained refund, a retry with changed intent is rejected                                  |
| Recipient and provider switching              | RouteDecision/a manual model name, the proxy host filter and log editing do not provide a prohibition on passing data to the next provider. StreamMessageDto has no agreement on permitted recipients | Routing + Privacy: **recipientGrant OFF**, local preview before the first byte; the grant is bound to specific data, purpose, recipient, term. If the route cannot be pinned, disable sending of protected sources; do not disable only the warning | On a synthetic provider, primary refusal → nothing passed to the alternative without a new decision; a change of file, profile, recipient or revocation voids the permission. Test a simple chat and a file separately        |
| S57/S58 execution and cancel                  | The server Python snippet, a running browser or a Git worktree are not a sandbox for a local project, and the stopped counter is not a durable ack of the whole task                                  | Desktop Runtime + API: MVP read/export only; **isolatedChecks OFF** until P09; remote control/parallel writing separately after V1                                                                                                                  | Identical snapshot, a test process without secrets/network, refusal without the environment, limit/cancel free the slot only after ack; cancelling the parent does not start children. A previously created file is preserved |

**WebView → Rust → Account.** The WebView shows state and sends a typed intent (for example, open a provided fileId); there is no general fetch/exec/readPath. Rust rechecks the window, profile, grant, resource and its version at the operation, holds secrets and drafts, shows the exact outbound payload before transmission. The server again checks the owner/tenant, assigns the model, the charge effect and the finished state. For a cloud action without server confirmation the UI has no right to record "done" or issue a grant. For S57/S58, accept seq/runId and a snapshot on a gap, distinguish queue/execution/cancel request/confirmed outcome; the local slot limit does not raise the server quota or budget.

## Proxy check without a network

**Executed** on a working copy of Node 24.19.0 with TypeScript installed. Feed the following CommonJS fragment to stdin of `node` from the repository root. Exactly the function under test is transpiled; in the isolated context only the site address and a synthetic upstream are substituted. No env file, secret or running backend is required. There are no calls to a provider. This is not a test of Nest authorization, browser cookie policy, production ingress or a real debit.

```js
const fs = require("node:fs"),
  vm = require("node:vm"),
  ts = require("typescript"),
  assert = require("node:assert/strict");
const src = fs.readFileSync(
  "apps/web/src/fsd/shared/server/backend-proxy.ts",
  "utf8",
);
const js = ts.transpileModule(src, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2022,
  },
}).outputText;
const fixture =
  'data: {"status":"conversation","conversationId":7}\n\ndata: {"token":"OK","conversationId":7}\n\ndata: {"status":"done","messageId":8,"creditBalance":6}\n\n';
const seen = [],
  env = { NODE_ENV: "test", BACKEND_URL: "http://upstream.invalid" };
const ctx = {
  exports: {},
  require(id) {
    assert.equal(id, "@/shared/config/site");
    return { SITE_URL: "http://app.invalid" };
  },
  process: { env },
  URL,
  Request,
  Response,
  Headers,
  AbortController,
  AbortSignal,
  setTimeout,
  clearTimeout,
  fetch: async (url, opts) => {
    const body = opts.body ? await new Response(opts.body).json() : null;
    seen.push([url.href, body, opts.headers.get("cookie")]);
    if (url.pathname === "/auth/login")
      return Response.json(
        { access_token: "fixture-marker" },
        { headers: { "set-cookie": "gx_fixture=mock; HttpOnly" } },
      );
    return new Response(fixture, {
      headers: { "content-type": "text/event-stream" },
    });
  },
};
vm.runInNewContext(js, ctx);
(async () => {
  const routeExports = {};
  const route = ts.transpileModule(
    fs.readFileSync("apps/web/app/api/[[...path]]/route.ts", "utf8"),
    {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
      },
    },
  ).outputText;
  vm.runInNewContext(route, {
    exports: routeExports,
    require(id) {
      assert.equal(id, "@/shared/server/backend-proxy");
      return ctx.exports;
    },
  });
  const proxy = routeExports.POST;
  assert.equal(proxy, ctx.exports.proxyBackendRequest);
  const login = await proxy(
    new Request("http://app.invalid/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "fixture@example.invalid",
        password: "not-a-credential",
      }),
    }),
  );
  assert.equal((await login.json()).access_token, "fixture-marker");
  assert.match(login.headers.get("set-cookie"), /HttpOnly/);
  const body = {
    message: "fixture",
    model: "test-model",
    clientRequestId: "p00-case-0001",
  };
  const out = await proxy(
    new Request("http://app.invalid/api/chat/stream", {
      method: "POST",
      headers: { cookie: "gx_fixture=mock", accept: "text/event-stream" },
      body: JSON.stringify(body),
    }),
  );
  assert.deepEqual(
    seen.map((x) => x[0]),
    [
      "http://upstream.invalid/auth/login",
      "http://upstream.invalid/chat/stream",
    ],
  );
  assert.deepEqual(seen[1].slice(1), [body, "gx_fixture=mock"]);
  assert.equal(out.status, 200);
  assert.equal(out.headers.get("content-type"), "text/event-stream");
  assert.equal(await out.text(), fixture);
  console.log(
    "PASS: real proxy function; login + SSE; synthetic upstream only",
  );
})().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
```

Expected and received output: `PASS: real proxy function; login + SSE; synthetic upstream only`. When testing the integration on an agreed test environment, do not put passwords, cookies, user messages or file bodies into the report. Additional source tests for the next agreed run: [JWT](../../apps/backend/src/auth/jwt.strategy.spec.ts), [AuthController](../../apps/backend/src/auth/auth.controller.spec.ts), [ChatController](../../apps/backend/src/chat/chat.controller.spec.ts), [Workspace](../../apps/backend/src/chat/workspace/workspace.service.spec.ts), [web proxy](../../apps/web/tests/proxy.spec.ts). The presence of the files does not mean these suites were run in P00.
