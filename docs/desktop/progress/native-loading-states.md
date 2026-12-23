# Native desktop loading states

The [shared skeleton](../../../apps/desktop/src/native-workspace/WorkspaceSkeleton.tsx) is a non-interactive visual placeholder for a pending, real read. Its [static CSS](../../../apps/desktop/src/native-workspace/workspace-skeleton.css) reserves space immediately, reveals the decoration after 150 ms, and has no animation. A fast completion cancels the pending paint. The existing localized loading announcement is kept available to assistive technology; the decoration is hidden from it and cannot take focus.

| Surface            | Genuine pending state                                                   | Exit                                                                                              |
| ------------------ | ----------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Account settings   | Initial Account status read not yet settled                             | Connected, unavailable, signed-out, or approval state. Browser consent is not a loading skeleton. |
| Capabilities       | Same unsettled Account read, in the main window only                    | Then actual permission rows (including negative permissions), not an assumed grant.               |
| Recent chats       | Authorized native summary list is pending or retried                    | Real summaries, genuine empty results, current permissions, or failure + retry.                   |
| Models             | Authorized catalogue being fetched or retried, inside the open picker   | Real models, empty results, no permission, or failure + retry.                                    |
| Saved conversation | User opened an authorized saved preview and its typed read is in flight | Read-only transcript, empty, error, or cleared on blur/timeout.                                   |

Does not simulate a draft or model answer, mask a disabled feature or an offline error, or add any network/IPC action. A write or cancellation can have an explicit status but is not a successful read. Native OS pickers, browser approval and local file controls retain their own context/status.

**Verification.** TypeScript and ordinary Vite release build passed. [Headless Edge test](../../../apps/desktop/tests/skeleton-browser.mjs) exercised the built app through Settings, history, model picker and transcript dialog, with test-only native responses under deterministic timers: hidden but reserved before paint; 150 ms branch; no late paint after a fast response; decoration non-focusable and not exposed to assistive technology; failures, empty responses, retries, and truly offline account state not showing a loader. No outbound request or real model send. Run `node apps/desktop/tests/skeleton-browser.mjs apps/desktop/dist` after a renderer build. This is separate from installed WebView2 or manual screen-reader verification.

**Rollback.** Remove the shared loading decoration and its five imports/call sites while retaining the underlying real states, validation, authorization, and failure announcements. No stored setting, server migration, or release feed involved.
