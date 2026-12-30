# Visual comparison of Genyxo Desktop with prototype.html

**Source of truth:** [prototype.html](../prototype.html) and its [chat.css](../preview/chat.css) / [settings.css](../preview/settings.css). The user's screenshots clarify the difference but do not override the sizes, structure and palette of the file. The user's screenshots were used only for reading; personal data and images were not copied into the repository.

- The 1918×968 web reference contains about 56 px of browser frame: sidebar about 266 px, sphere 112 px, compact composer about 877×72. Such a vertical center and the absence of cards in the frame do not repeat the prototype.
- The previous Desktop 1918×1023 contains about 54 px of Windows frame, a sidebar of about 310 px, only a logo instead of the sphere, a warm grey background and a composer of about 862×172. The local draft mode without a session is preserved as a real state, but not as a visual reference.
- The measurements below refer to the window content without the system frame, one CSS pixel per image pixel, Dark theme.

| Viewport | Sidebar | Sphere, Y / size |  Composer, X / Y / size | Recent artifacts, Y / width |
| -------- | ------: | ---------------: | ----------------------: | --------------------------: |
| 1918×968 |     290 |  181.1 / 112×112 |   704 / 433.1 / 800×110 |                 631.5 / 800 |
| 1366×768 |   248.6 |    132.9 / 91×91 | 407.3 / 337.5 / 800×110 |                 508.5 / 800 |
| 390×740  |  hidden |    119.2 / 85×85 |    14 / 328.2 / 362×110 |                 501.2 / 362 |

At 1918×968: background `#0c0d0d`, sidebar `#0b0c0c`, field `#1f2020` with a 25 px radius, main heading Inter Tight 46.72 px, top bar 57 px high. Settings: a centered 940×750 dialog, left column 230 px. In the ordinary build card names and functions may differ: real local tools and explicit limitations are preserved, not test files, profile, credits, synthetic interlocutors or non-working transitions.

## Repeating

`node apps/desktop/tests/prototype-visual-browser.mjs <ordinary Vite dist> [screenshot directory]`

The script loads the local HTML and the ordinary Vite dist in identical headless Edge windows. It checks the palette, radius, width/position of elements and settings sizes; with a directory given it saves new PNGs and geometry JSON. Separately, `node apps/desktop/tests/production-account-browser.mjs <ordinary Vite dist>` checks focus, accessibility, search over settings sections, history isolation and sending only when the capability is present.

This is not pixel-perfect acceptance and not a check of the installed WebView2, Windows system scale or a live account. The measurements describe the shape, and do not promise availability of tools, files, history or chat without a confirmed contract.

**Result:** the ordinary build passed the geometry check in headless Edge at all three sizes. At 1918×968 the main vertical coordinates differ from the prototype by 0.6 px, at 1366×768 by 1.8 px, at 390×740 by no more than 0.2 px for the sphere, field and card block. The field size matched at all three widths. At 1918×968 settings matched in coordinates and size (489, 109, 940×750), 22 px radius and 230 px column width. The screenshots were retaken only from local materials; the old Desktop without the sphere expectedly does not pass this test.

The keyboard run also passed after a fix: crossing 960 px rebuilt the "Settings" button, and after Escape focus previously went to the input field. Now focus is restored on the new equivalent button when returning to 1366 px. Checked: settings search for `theme` / `language` (entered in Russian), theme, local 200% scale, data isolation after sign-out and absence of Web transitions.

Other labels and states without an account remain intentionally; at 1366 and 390 px the top bar height is 52.8 px instead of the prototype's 48 px. A match of the measured reference points does not mean a match of all pixels.
