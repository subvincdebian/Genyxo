# Native Desktop parity with the interactive prototype

The user selected [prototype.html](../prototype.html) as the visual source of truth. The earlier minimal Claude-inspired treatment is superseded. The public Web page was also compared: it has a different shell, showing a 236px sidebar and a 780px composer at the observed desktop viewport. Those dimensions were not used to override the approved prototype.

- The ordinary Tauri entry keeps its typed IPC and now uses the prototype's layout, local orb, Inter/Inter Tight, palette, icon family, navigation and Genyxo/Code switch, composer, session inspector, account footer and starting tiles. React owns interactions; the prototype's demo script and fixture data are not part of the app.
- Settings uses the prototype's two-pane dimensions and categorized search/navigation. Account status, theme, zoom, language, and the send shortcut use existing live or local sources as appropriate. Unimplemented settings lead to a truthful unavailable state, not a simulated invoice, device, permission, or control.
- Starter cards use explicitly labeled instructional artwork and existing local CSV/patch actions, not recent server records. Account credentials, credits, models, history, remote projects, and display names are never fabricated. Browser sign-in approval remains the only possible external browser handoff; it requires the same existing opt-in.
- No Web/backend change, production action, dependency update, or sign-in is part of this pass. The site account issue and production native chat remain separate from visual acceptance.

## Verification

- The unmodified prototype's local browser scenarios pass using installed Edge. Run `node docs/desktop/preview/check.mjs` with `GENYXO_VIEW` set to an installed Edge executable if the Playwright download is absent.
- The ordinary production assets are compared headlessly against the real prototype at 1918×968, 1366×768 and 390×740; the visual harness is [prototype-visual-browser.mjs](../../../apps/desktop/tests/prototype-visual-browser.mjs). The test uses local assets and isolated/mocked data, never a real Account. At 1918×968 the 290px rail, 800×110px composer, and 112px orb are common to both.
- The desktop TypeScript, lint and Node suite and the locked local Windows build are separate from the browser checks. Deployment or code signing is not implied by local evidence.

## Windows QA handoff

- Installed, opened, and left maximized the existing per-user QA app. In the installed WebView2, verified the prototype home screen, switching Genyxo→Code→Genyxo, Settings search layout and Escape, and opening/closing the local CSV card. No browser was opened by these actions.
- Scoped lint, TypeScript/Vite, all 106 desktop Node tests, the local prototype scenarios, the three-viewport geometry comparison and isolated Account/keyboard browser checks passed. The Settings regression includes resize across the breakpoint while the dialog is open; focus returns to the equivalent trigger after it was remounted. Browser tests do not certify live account or billing.
- Unsigned Windows x64 NSIS SHA-256: `C1BBB017E027928F7FBEC72FCDA4B4FB92CE04F4E159753B530EB4B970B0D3B1`; installed executable SHA-256: `7837FD6E2EDC14663A949428031885D7A372C029DB4B14E452C29A9D4720D644`. The prior verified QA executable is backed up beside the installer in the ignored `apps/desktop/src-tauri/target/windows-prototype-c1bbb017/` directory. To roll back, close the verified QA process, verify the backup matches the previous digest in [native-workspace-recovery.md](native-workspace-recovery.md), and restore only that per-user QA executable.
