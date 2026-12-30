# Conversations, models and workspace

[Backend domains](README.md)

| Change                       | Where to look                                                                                                                                                                                                                                                                  | What to check                                                                                                                                |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Model selection and launch   | [Controller](../../apps/backend/src/chat/chat.controller.ts), [routing](../../apps/backend/src/chat/routing), [price](../../apps/backend/src/chat/pricing.service.ts)                                                                                                          | Compare the decision of `POST /chat/route` and the launch of `POST /chat/run`. For a fallback model, check cost, access and provider error   |
| Generation                   | [Service](../../apps/backend/src/chat/chat.service.ts), [tests](../../apps/backend/src/chat/chat.service.spec.ts)                                                                                                                                                              | Run two conversations. Stopping one keeps the other. On a broken stream, check the history and the final charge                              |
| History, projects and memory | [Workspace](../../apps/backend/src/chat/workspace), [knowledge search](../../apps/backend/src/chat/knowledge), [recall](../../apps/backend/src/chat/recall), [public link](../../apps/backend/src/chat/share)                                                                  | Check another user's URL and metadata changes. Turning memory off keeps the response settings. Check access to the published copy separately |
| Tools                        | [Agent](../../apps/backend/src/chat/agent), [sandbox](../../apps/backend/src/chat/sandbox), [web](../../apps/backend/src/chat/web), [maps](../../apps/backend/src/chat/maps), [weather](../../apps/backend/src/chat/weather), [sources](../../apps/backend/src/chat/live-data) | Check empty result, timeout and tool unavailability separately. External changes go through [confirmation](integrations.md)                  |
| Response formats             | [Canvas](../../apps/backend/src/chat/canvas), [media](../../apps/backend/src/chat/media), [voice](../../apps/backend/src/chat/voice), [language](../../apps/backend/src/chat/language), [fact check](../../apps/backend/src/chat/fact-check)                                   | Compare a partial response and completion. Check cancel, language change and reopening                                                       |
| Other entry points           | [Gateway](../../apps/backend/src/chat/gateway), [schedule](../../apps/backend/src/chat/scheduled)                                                                                                                                                                              | Check the owner, limits and job retry after a failure                                                                                        |

Start with the [workspace tests](../../apps/backend/src/chat/workspace/workspace.service.spec.ts), [fallback](../../apps/backend/src/chat/routing/fallback.spec.ts) and [price](../../apps/backend/src/chat/pricing.service.spec.ts).

## Trash

- Deleting a chat, project, library file or a document next to a chat sets `deletedAt`. The record is kept for 30 days, then [maintenance](../../apps/backend/src/account-data/maintenance.controller.ts) removes it together with files and jobs. Files in the trash count towards the storage limit.
- `GET /chat/workspace/trash`, `POST .../trash/:kind/:id/restore`, `DELETE .../trash/:kind/:id` and `DELETE .../trash` work only with the owner's records. Kinds: `chat`, `project`, `library`, `artifact`.
- When a chat is deleted, the public link disappears immediately and does not come back. Project jobs and memory come back together with it.
- TypeORM hides deleted records in `find` and in relations. In your own SQL and in a join by entity, write the `deletedAt IS NULL` condition yourself.

## Search, response rating and jobs

- [Message search](../../apps/backend/src/chat/message-search.ts) uses a full-text index and matches words from the start. If the index found nothing or the query does not suit it, the search goes by substring.
- `POST /chat/messages/:id/rating` accepts `like`, `dislike` or `null` and stores the rating in the response's `meta.rating`.
- `GET /chat/workspace/scheduled/:id/runs` returns the last 20 runs. After five failures in a row the job is paused and the owner gets a notification.

## Your own API keys

The [module](../../apps/backend/src/chat/own-keys) stores one key each for OpenRouter, OpenAI, Anthropic and Google Gemini per user and up to five other services with an OpenAI-compatible API (`custom-1` … `custom-5`). The addresses of the four providers are hardcoded, the address of another service is entered by the user.

- `GET /chat/workspace/own-keys` returns the connected providers and their models. `POST /chat/workspace/own-keys/:provider` checks the key with the provider and saves it, `POST .../refresh` updates the model list, `DELETE` removes the key. All responses contain only the last 4 characters of the key.
- The key is encrypted with AES-256-GCM (`INTEGRATIONS_ENCRYPTION_KEY`, fallback `WORKSPACE_ENCRYPTION_KEY`) and bound to the user and provider. Records are in `chat_workspace_records` with kinds `own-key` and `own-models`.
- The address of another service goes through [own-service.ts](../../apps/backend/src/chat/own-keys/own-service.ts): HTTPS on port 443 only, without internal addresses and redirects. The address is checked at the connection itself, so DNS spoofing does not help. The key is encrypted together with the address: with a different address in the record it will not decrypt.
- If the service does not serve `/models`, the user enters the names manually. Then the key is checked by a short request to the first model. Otherwise the key is checked only by the list request, and on some services it is open to everyone.
- If another service responds with 400 or 422, the request is repeated once without tools and extra fields.
- A model is selected by the id `own/<provider>/<model>`. Genyxo credits are not charged. On a provider error the response comes with a clear text, there is no substitution with a Genyxo model.
- The site and the app translate the error texts from `own-key-failure.ts` by exact match. When changing a text, update `entities/own-keys` on the site and `workspace/own-keys.ts` in the app.
- Voice, images, video, Auto and scheduled jobs run on Genyxo models. The chat title and summary are made by the same own model. If it did not answer, the first title stays, and old messages are shortened without AI.

Checks: [keys](../../apps/backend/src/chat/own-keys/own-keys.service.spec.ts), [provider streams](../../apps/backend/src/chat/own-keys/own-model-streams.spec.ts).
