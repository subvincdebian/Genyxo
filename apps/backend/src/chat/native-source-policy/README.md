# P05: restricting source transfer

The [policy](./source-policy.ts) is an isolated contract of the Account API. It does not read data, does not build an ordinary chat prompt, does not connect plugins and does not call a provider. There is no Nest registration, no product enable flag, no table changes and no network calls here. **Source transfer remains disabled; only local viewing is available.**

## What is allowed

1. Rust shows the exact fragments, the recipient and a price estimate (or honestly states it is unknown); excluded fragments are not part of the confirmation. Read access to a file by itself does not grant permission to transfer it. The source and the manifest use opaque IDs; a new version/a change of ranges requires a new confirmation.
2. Account permits one specific request from a verified `accountId + tenantId + sessionId`. The grant binds it to a project, a complete ordered source manifest (source + version + ID of the exact set of bytes/ranges) and an immutable recipient + model pair. The ID and version of the effective dispatch configuration are additionally bound. The recipient is the actual handler, not the model name. A browser request, header, DTO or renderer setting cannot declare this scope trusted by themselves.
3. Only a separate ephemeral desktop mode, only the first direct call, without redirects, fallback or automatic retries. Tools, plugins, web, memory, code execution, scheduler and shared history/collaborative saving are explicitly off. An undefined function, route or handler means rejection. Even the same model on a new profile or a repeat call to the same recipient requires new consent.
4. `consumeIfCurrent` must, in **one atomic action**, compare the whole scope, pending/TTL/revocation/single use, check that the session is active and check the current Tenant/Project/Source permissions, manifest versions and route configuration. The authoritative state is used, not a fallback cache. The storage itself determines the moment of expiry; reading and then deleting the record is not enough. On a storage error the outcome is unknown and no transfer is performed.
5. The permission is not cached and does not carry over to the next turn or to the web. On a provider refusal, do not repeat the request, do not substitute a fallback and do not copy the context into an ordinary chat. Subsequent messages need a new check/grant; a source from a previous request must not be attached automatically. A separate policy for unavailability/deletion of already visible previews and quotes remains mandatory.

## Why the current chat is not suitable

- [Routing](../routing/providers.ts) determines the provider by the model name/prefix; some models named Gemini are sent through OpenRouter. That is not enough to confirm the recipient and further handlers. Use only an explicitly verified direct provider adapter, without SDK retries/redirects/intermediary routing.
- [Fallback models](../routing/fallback.ts) and the `nextReserve` call in [ChatService](../chat.service.ts) are needed by the ordinary chat but are prohibited for this mode. The general chat/stream, the SDK gateway, history, the repeat route and the web UI must not accept or reproduce the protected context.
- [P05 architecture](../../../../../docs/desktop/architecture.md) requires that restrictions persist after history is opened from the web and at every following step. The module is not proof of history isolation and does not activate routing.

## Evidence and blockers

- The [tests](./source-policy.spec.ts) use a fake authority with comparison and consumption in one atomic section. They check two account scopes, parallel consumption, missing scope, an old/revoked grant, a retry and a change of model/recipient/route, a manifest change, incompatible web/fallback/tools/history, and loss of storage. No provider is called.
- **Before any enabling:** Identity/Chat/Billing must implement and verify a real issuer/grant store that checks the active permissions and lifetimes, a trusted link to an immutable preview and the chosen endpoint, limits/audit without the source content, an exact price or an explicit upper bound, as well as all history and web transitions. Do not use renderer IDs, hashes from an untrusted body or a purely local flag as authority.
- **Revocation and races:** tie the atomic consumption to the last handoff point (without deferred or repeated use); check revocation and version change between preview, queuing, reading and the start of transfer. Revocation after the actual transfer cannot take back data already sent. A test environment with two accounts, two replicas, isolated history and an artificial provider error is needed, demonstrating 0 fallback attempts and 0 unauthorized outgoing requests.
- **Rollback:** connect nothing, leave the policy off. There are no live grants or data to delete.

From the repository root: `pnpm --filter subscription-api-backend run test --runInBand src/chat/native-source-policy src/chat/routing`.
