# Windows Desktop: the site's working window and visual correspondence

The user's 1918×1021 screenshot shows the earlier problem: the ordinary Desktop window is dimmed by a dialog that says the model catalog is not connected. This is a symptom, not a design reference. The guest [official chat](https://genyxo.com/chat) and the current web interface sources were read as the reference.

## What was measured on the site

| Surface          | Data from the public Web check run                                                                                                                                               |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Window 1918×1021 | Sidebar 280 px, chat header 64 px, central input 780×64 px. Sign-in and credits buttons on the right in guest mode, model selection on the left.                                 |
| Typography       | Inter in controls, Inter Tight 44 px heading at 1918 px. Sign-in and credit details do not substitute local numbers.                                                             |
| Adaptation       | Widths 1918, 1366, 1024, 768 and 390 px checked; narrow mode opens a 320 px drawer. Collapsing the web panel gives a compact width of 64 px.                                     |
| Safe smoke       | The model selection opened, Escape closes it; the burger opens and closes the panel. There were no sends, no disclosure of other accounts' data, no user sign-in and no charges. |

## The two modes do not substitute for each other

- **The Genyxo working window** opens the real site as a separate window of the existing Chrome/Edge, if it is the default HTTPS handler in a known installation location. The browser itself picks the ordinary profile; the application does not read, copy or change cookies/profiles. If the closed launch rule does not match, the ordinary system browser opens. No page of the site gets Tauri IPC.
- The window command allows only a closed set of sections: chat, schedule, library, plugins, agents and profile. Without a parameter, chat opens; a URL string or a set of flags from the renderer is not accepted. Rights and application functions in the working window belong to the real Genyxo, not to a desktop fixture.
- **The local shell** keeps CSV and diff and stays separate from the real site. We bring its form, sizes and icons closer to the measured Web, but do not pass off a stub of the catalog, account or schedule as a working native port. The optional native Account and lab session are not needed to launch the site. For product Native, [separate gates](product-parity.md) remain.

## Repository and release

The checked remote repositories have master as the default branch, not main. CI on the main branch can build and promote images; on a successful check, the configured workflow can deploy to production. The current working tree contains the user's earlier uncommitted edits. A remote push is not needed to open the working window of the already deployed site. main was not created, no changes were sent and production was not changed.

## Verified Windows installation

- Only the separately created QA installation **Genyxo Desktop Workspace 0.1.0 x64** was updated, not the earlier Preview or Lab. Final NSIS: SHA-256 F866F42271ECCCB892618E841C72FD9FD529DDE94903E2093C49425B81813555; installed EXE: 0255DCE7E584780741AA6DA068A274AF5691A28155388B2A1B4DD4B13066408E. The installed binary matches the build except for three bytes of the standard Tauri bundle type marker (NSS instead of UNK). PID 2376; the site's working window was left open separately.
- In the installed shell, the "Open workspace" button was checked. Chrome opened a separate window with exactly https://genyxo.com/chat. In that window the real model selection opens; no messages, files, paid requests or credentials were sent. History in the selected Chrome profile showed Unauthorized before and after Retry. The site may have shown a cached profile, so this is not proof of a valid session or of lost history. The session, cookies and profile were not changed.
- [Screenshots and geometry of the ordinary shell](web-workspace-evidence/README.md): rail 280/64, header 64, central composer 780×64 on desktop, footer 57; at 390 px the header stays 64, composer 360×64 and drawer 320. Widths 1918×1021, 1366×768, 390×740, themes and RU/EN, keyboard and focus return were checked. The model controller opens a popover instead of a dimming modal. Test divergence from Web is possible in the local tools; the full visual and functional content is in the opened window of the site itself.
- 103 desktop Node tests, 5 targeted Rust tests of the Windows launcher, Scoped lint, TypeScript, Vite and a local NSIS build passed. No release/push. A repeated sign-in is needed when the session is unconfirmed in the same Chrome profile; the safe point is the [official sign-in](https://genyxo.com/sign-in?next=%2Fchat). Do not clear the profile for the sake of a check. Paid models, charges and protected history are not confirmed by this run.

After removing Desktop's direct dependency on the Web source, a test confirms that the local copy of the shader matches. A new Vite build reproduced the same JS and CSS identifiers as in the installed verified build; there is no external change.
