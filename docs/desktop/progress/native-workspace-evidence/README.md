# Native workspace renderer evidence

These captures show the ordinary renderer, with no native Account capability available. They contain no personal data. All three were produced in headless Microsoft Edge at 100% scale against a local Vite build, not a signed-in account or an installed WebView2 window.

- [1918 × 1021, dark, Russian](ordinary-1918-dark-ru.png)
- [1366 × 768, light, English](ordinary-1366-light-en.png)
- [390 × 844, light, English](ordinary-390-light-en.png)

The layout uses Genyxo assets. The [Claude Desktop guide](https://support.claude.com/en/articles/18694317-get-started-with-the-new-look-in-claude) informed the hierarchy, not the branding: one New chat action, contextual recent chats/search, and account controls at the bottom. No ordinary control opens the web chat, profile, or workspace. The system browser is only used for explicit sign-in consent when the trusted native capability permits it.

## Reproduce

From the repository root with locked dependencies and Microsoft Edge available:

```powershell
pnpm --filter @genyxo/desktop build
node --test apps/desktop/tests/native-workspace.test.mjs
node apps/desktop/tests/native-workspace-renderer.mjs apps/desktop/dist docs/desktop/progress/native-workspace-evidence
node apps/desktop/tests/production-account-browser.mjs apps/desktop/dist
node apps/desktop/tests/offline-orders-browser.mjs apps/desktop/dist
node apps/desktop/tests/offline-patch-browser.mjs apps/desktop/dist
```

The renderer checks verify the responsive layout, local draft, focus trap and restoration, Escape in a nonempty search field, and no outbound web calls. With an injected **test-only** native contract they also verify sign-in/history/capability states, a bounded zero-cost token stream, literal text rendering, cleanup on sign-out, and an interrupted stream staying unknown without retry. CSV and patch checks exercise the actual local utilities.

These tests do not certify production sign-in, model dispatch, billing, remote cancellation, or macOS WKWebView. Native streaming is not advertised by the current product backend. Without a verified account and model capability the draft stays local and Send remains unavailable.
