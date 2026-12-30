# Real Desktop based on prototype.html

Screenshots of the ordinary build in headless Edge without an account, system window frame or test history. The source of the form is [prototype.html](../../prototype.html); the geometry comparison is in [visual verification](../prototype-visual.md).

- [1918×1021, dark theme, Russian](ordinary-1918-dark-ru.png)
- [1366×768, light theme, English](ordinary-1366-light-en.png)
- [390×740, light theme, English](ordinary-390-light-en.png)
- [390×740, dark theme, scale 200%](ordinary-390-dark-en-200.png)

The cards show placeholder shapes, not history and not the user's files. CSV and patch check open real local tools. Documents and unsupported actions are not imitated. There is no button to go to the web chat.

After the build `pnpm --filter @genyxo/desktop build`:

```powershell
node apps/desktop/tests/native-workspace-renderer.mjs apps/desktop/dist docs/desktop/progress/prototype-renderer-evidence
node apps/desktop/tests/offline-orders-browser.mjs apps/desktop/dist
node apps/desktop/tests/offline-patch-browser.mjs apps/desktop/dist
```

The response stream is reproduced by a test native contract, not by a live provider. These screenshots do not confirm production sign-in, paid calls or an installed WebView2.
