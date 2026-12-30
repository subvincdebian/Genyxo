# P02 · Shell check in the browser

Windows, Microsoft Edge 159.0.4402.78 (headless). The inputs are two local **built** applications: the ordinary one and one explicitly built with `--mode fixture`. No production, authentication, charges, external services or access to user folders are used. This is not a test of the installed Tauri app and not a WKWebView check.

## How to repeat

In a workspace with the desktop and web dependencies installed (the already used Playwright is taken from there):

```text
pnpm --filter @genyxo/desktop build
pnpm --filter @genyxo/desktop exec vite build --mode fixture --outDir dist-fixture
node apps/desktop/tests/p02-browser.mjs apps/desktop/dist apps/desktop/dist-fixture docs/desktop/progress/P02-evidence
node --test apps/desktop/tests/p02.test.mjs apps/desktop/tests/fixtures.test.mjs
```

The installed Edge channel is used by default; another Chromium channel can be specified explicitly through `BROWSER_CHANNEL`. Two static HTTP servers listen **only on loopback** on temporary ports. The CSP of the test page prohibits connections. The browser is closed after the check. The output PNG and JSON files can be recaptured into another folder. The ordinary distribution and the exact copies of the seed data are separated at build time: the check scans JS, CSS and source maps and searches for five unique markers in both distributions with opposite expected results.

## What was checked

- Exactly two mode switch buttons; the inspector is closed by default. Switching there and back does not carry drafts between modes. In the ordinary build, Enter explains that there is no connection and keeps the draft.
- 13 settings tabs, search with no results and search for a specific item, a nested dialog, focus returning to the invoking row after Escape, RU/EN switching, reading settings after reload; the live light theme is cancelled by Escape and saved only after "Apply".
- S57/S58: opening Performance from the task manager, the Balanced → Eco → Balanced transition (6/1 → 4/3 → 6/1 running/waiting, two of them cloud tasks); cancelling the confirmation of a group stop, focus on the safe action and return first to the command, then to the task manager. Metrics in the demo build are marked as an example; in the ordinary build they are absent.
- On a wide screen, Activity and Files open separately, and files stay in tabs. The test opens Activity with its button and Files with Ctrl+Shift+F, and checks Escape and focus. At widths 960 and 480, dialogs are used and navigation opens. For 1918, 1440, 1366, 1200, 960 and 480 CSS px, the absence of horizontal page overflow was checked; at 480×500 with 200% interface scale, the availability of the mode switch and the files panel was also checked. This is not a claim about every possible DPI or screen.
- A failure was found during the comparison: Escape in a nested dialog closed the parent settings; it is now checked that the parent stays open and focus returns to the search item. A separate regression at 200% was fixed by moving the header elements to the next line.

## Screenshots and comparison

- [Genyxo 1918×902](fixture-genyxo-1918.png) · [Code 1918×902](fixture-code-1918.png)
- [Genyxo 1366×768](fixture-genyxo-1366.png) · [Code 1366×768](fixture-code-1366.png)
- [Ordinary build, light theme](ordinary-light-1918.png) · [Task manager, Eco](fixture-manager-eco.png) · [Narrow window, 200%](fixture-narrow-200.png)
- [Mockup and implementation coordinates](geometry.json): for both modes at both target widths, the horizontal coordinates and widths of the left panel, the sphere, the composer and the artifacts block matched. Compared with the local `prototype.html`, the implementation keeps an explicit test build indicator and a taller input field (124 instead of 110 px); the sphere sits 15 px higher at 1918×902 and 29 px higher at 1366×768. This is not a pixel-perfect match. Unavailable sources, the microphone and the balance are marked explicitly instead of imitating working features.

No separate original screenshot of /chat was provided as an input file: the visual reference is the repository's #welcome, the design and the interactive mockup. No interviews or user observations were conducted. Keyboard, focus and visual states in the installed WKWebView, VoiceOver, physical devices and system scaling are to be checked separately from the browser scenario.
