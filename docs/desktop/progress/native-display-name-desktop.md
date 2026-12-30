# Desktop: changing your own name in Account

The name field in "Settings → Account" appears as an action only after a confirmed permission to edit. Viewing the profile, correspondence and statistics does not give the right to change the name. For old sessions it is explained how to sign out and, at a new sign-in, choose the separate consent; without route support or for an unsupported old name the editor is unavailable.

- The [typed client](../../../apps/desktop/src/native-workspace/ProfileNameEditor.tsx) receives the exact current value `expectedName` (including spaces and Unicode form) from `GET /api/auth/native/profile/name`. The input text is trimmed at the edges and normalized to NFC; 2–50 code points without control characters and angle brackets are allowed.
- Only an explicit "Save name" calls the [native operation](../../../apps/desktop/src-tauri/src/native_profile.rs). Rust reads the confirmed snapshot once more and checks that it matches the old value. `POST /api/auth/native/profile/name` passes exactly `{name,expectedName}`; the final comparison is performed by the server in the write operation, not only by the application.
- On a conflict or unconfirmed result the draft stays in the open form, but sending is blocked until the current name is explicitly loaded. There is no automatic resend. Success is visible only after exact confirmation by the server. Signing out of the account, closing the profile or losing focus removes personal data and the local draft; on return it is not restored and not sent. It is impossible to write to another account or change email, photo or settings through this form.
- The "Billing" section without sign-in offers to sign in to check the balance, not to read statistics. Numbers without server confirmation are not shown.

Checks: [DTO and normalization](../../../apps/desktop/tests/account-data.test.mjs), [main window and ACL](../../../apps/desktop/tests/boundary.test.mjs), [Edge interface](../../../apps/desktop/tests/native-workspace-renderer.mjs). The isolated Edge route checks loss of rights, a conflict from another session, the draft, the exact snapshot, the necessary reload, an indeterminate result and confirmation. This is not a write to a live account. The [server check](native-account-consent-wiring.md) was performed separately on synthetic data.

Rollback: turn off the server opt-in of the operation or use the previous ready installer without the write command. The change requires no profile migration on the client. The live server, accounts and signed channel were not changed.

## Verified Windows candidate

Windows x64, `Genyxo Desktop Workspace 0.1.0`. QA installer in the ignored `apps/desktop/src-tauri/target/windows-account-navigation-4314284f/`, SHA-256 `4314284F039A9267DE28709F357394FC8DB631846CA7C7A95B7DA3E2B29CAABC`; the original EXE next to it has SHA-256 `9CE00F20785ED4F274957641F81A2B0098DB937A624FDAAC43E88699E03E51C3`. Renderer `NativeWorkspace-BvH3vlNO.js`. NSIS was built with `--features native-account --locked`, without signing or publication.

131 JS tests, 62 Rust tests (one separate test is skipped by default), strict Clippy, TypeScript/Vite and five Edge scenarios passed, including name editing, Account rights, accessibility, skeletons and geometry. The synthetic server check and the IPC simulation in Edge do not confirm saving a real user's name from the installed Windows client.

## Installed application check

Candidate `4314284F` was installed into a separate Windows QA user profile. The expected resource label change at NSIS installation was checked. SHA-256 of the installed EXE: `D3FD54BE441BAB6E757B09B1715E6E2E4A97F0136057106C00E1D13D930A0098`.

In the native window, "Settings → Account" without an available server does not show name editing or an action promising an account change. In "Billing" without sign-in an invitation to sign in to see the credit balance is shown. The profile did not change; the main window was left open and maximized. Successful save and conflict are covered separately: the interface with test IPC and a real isolated HTTP route with PostgreSQL. Changing the name of a live account from the installed application was not checked.
