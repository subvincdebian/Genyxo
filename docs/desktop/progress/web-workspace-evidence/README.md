# Desktop and the current Genyxo Web

Comparison with the public [`/chat`](https://genyxo.com/chat) without sign-in: Edge, width 1918 CSS px, height 1021, DPR 1, dark theme, English language. For the public view only GET requests of the needed origin were used, without a profile, sending messages or charges. The desktop screenshots were taken from a local build in headless Edge with only typed IPC responses substituted; these are not screenshots of a working account.

| Metric                            |    Genyxo Web |      Desktop |
| --------------------------------- | ------------: | -----------: |
| Left panel, px                    |           280 |          280 |
| Header, px                        |            64 |           64 |
| Lower account/menu area, px       |            57 |           57 |
| Sphere, px                        |           112 |          112 |
| Heading, top edge / font size, px |     ≈522 / 44 |     523 / 44 |
| Composer, x / size, px            | ≈709 / 780×64 | 709 / 780×64 |
| Composer, top edge, px            |          ≈637 |          631 |
| Collapsed panel, px               |            64 |           64 |
| Open panel at 390 px, px          |           320 |          320 |

The same Inter/Inter Tight files for Cyrillic and Latin, the logo, icons and the WebGL sphere shader from Web were used. The desktop variant keeps the local actions visible and the explanation that the draft is not sent; therefore it is not a pixel copy. The credit count and name are not substituted without a confirmed session. Model choice opens at its button, does not darken the window and, when there is no access, offers a path to the real web catalog. Activity and Files remain available in a narrow window below the composer.

- [1918×1021, dark, EN](desktop-web-1918-dark-en.png) · [Catalog without a native session, RU](desktop-web-1918-model-popover-ru.png)
- [1366×768, light, RU](desktop-web-1366-light-ru.png) · [390×740, light, RU](desktop-web-390-light-ru.png)
- [Desktop measurements in CSS px](desktop-geometry.json)

Repeating the local browser check:

```powershell
pnpm --filter @genyxo/desktop build
node apps/desktop/tests/production-account-browser.mjs apps/desktop/dist docs/desktop/progress/web-workspace-evidence
```

Checked: restoring the narrow panel by keyboard, preserving width and collapse after a page reload, focus return after Escape, two languages and themes, a visible state of the official opening and absence of unconfirmed sending. The real chat, scheduled, library, plugins, agents and profile are opened through fixed routes in a separate window of a supported browser or an ordinary browser; cookies and profile stay there. An IPC response about window choice does not mean sign-in. This scenario did not check native payment, paid generation or WKWebView.
