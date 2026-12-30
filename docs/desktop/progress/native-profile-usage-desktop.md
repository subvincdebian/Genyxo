# Desktop: Account profile, balance and statistics

The Windows client reads name and email in the "Account" section, available credits in "Billing", and in "Usage" it shows a 7/30/90 day period, charged credits, requests, balance, daily UTC points and up to 64 models by completed charges. The chart has a metric switch; exact values are available in a table and a daily CSV. The sources correspond to the web section: the primary profile and server credit accounting, not test records or local request counts.

| Owner             | Action                                                  | Source and authority                                                                      | Without support                                                                    |
| ----------------- | ------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Account           | Profile (read only)                                     | `GET /api/auth/native/profile`, explicit consent to profile                               | No name/email before consent and a confirmed response                              |
| Account / Billing | Balance and statistics (read only)                      | `GET /api/auth/native/usage/7\|30\|90`, explicit consent to Usage                         | No zero substitution; the screen distinguishes missing consent from unavailability |
| Local export      | Save statistics CSV                                     | Days, credits and counters from the shown report; explicit press; without sending outside | The button exists only after a verified response                                   |
| Account / Billing | Edits of name, photo and email; payments and operations | Separate native server contracts are needed for these actions                             | No changes and no fake buttons                                                     |

[Rust](../../../apps/desktop/src-tauri/src/native_profile.rs) uses a pinned HTTPS origin, the standard session storage and its generation; a response is allowed only to the same active account. The Bearer does not leave Rust. The [ACL](../../../apps/desktop/src-tauri/product-capabilities/windows-native-account.json) is available only to the main packaged window; a separate Code does not get the data. Expiry and 401 do not create false activity. A native read 403 offers to return to the "Account" section and knowingly grant the needed consent. Closing the section, changing the period, sign-out, focus loss or expiry of the protective timer do not leave the previous private summary. Name and model names are shown as text. The CSV contains only date and numbers.

Tests: [contracts and export](../../../apps/desktop/tests/account-data.test.mjs), [native restrictions](../../../apps/desktop/src-tauri/src/native_profile.rs), [isolated Edge](../../../apps/desktop/tests/native-workspace-renderer.mjs). Edge checks the finished interface with a stand-in IPC, not real personal data or server deployment.

The [end-to-end server check](native-account-consent-wiring.md) separately compared the profile and 7/30/90 day statistics with the ordinary web interface on a synthetic account and isolated DBs. This is not a check of a live account with the installed Windows client.

Rollback requires no client migration: remove the two IPC accesses or disable the server option of native profile and Usage. A product update, a write to production and access to live accounts were not performed by this change.

## Verified Windows candidate

Built from pinned dependencies for Windows x64: `tauri build --features native-account --bundles nsis --config <QA> --no-sign -- --locked`. The local candidate is in the ignored `apps/desktop/src-tauri/target/windows-account-navigation-763ebde6/`. SHA-256 of the installer `763EBDE699CB5A63E7871E2890DFFE645ED1DDA3A792A5C1F6EF9FE1CF3E737E`, SHA-256 of the original EXE next to it: `76E9C786B31E7D752EA2ED8400C64B443B29D21C18AE4B906FA410491DF06823`. Renderer `NativeWorkspace-BMed0-lV.js`. This candidate was not published and is not a signed update channel.

130 JS and 61 Rust tests (one additional test is skipped by default), TypeScript, Vite, strict Clippy, Rust format and five Edge scenarios passed. The statistics check proved transitions between 30, 7 and 90 days, 403 handling without showing the former balance, an independent "Billing" section, a real local CSV download and clearing on focus loss. In the native client, the check of a future live consent remains a separate stage.
