# Genyxo design system

[Visual direction](../../DESIGN.md) · [Interaction contract](../../UX-CONTRACT.md) · [Token reference](tokens.md) · [Connecting CSS](../../apps/web/docs/styles.md)

## Choosing the surface

On the home page, the visual hierarchy helps understand the product and move on to the first task. On the sign-in page, the form keeps priority over the illustration. In the workspace, the history, response and input field stay available when secondary panels open. The [Desktop](../desktop/design.md) prototype has separate navigation.

## Choosing a component

1. Find the closest scenario on the same route. For workspace menus, tooltips, icons and dialogs, check [workspace.tsx](../../apps/web/src/fsd/shared/ui/workspace.tsx).
2. Compare the API with the [shared package components](../../packages/ui/src/components). Check exports, styles, focus management and the portal in a real context.
3. Keep a rule for a single scenario next to the feature. Before moving it into the shared package, list the consumers and check their themes and keyboard navigation.

| Element             | Working states                                            | Acceptance criterion                                                                                                  |
| ------------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Button or icon      | Default, hover, focus-visible, pressed, pending, disabled | The accessible name explains the action. Repeating during submission does not create a second request                 |
| Field or composer   | Empty, draft, error, sending, stopping                    | The label persists without a placeholder. The error is linked to the field. After a failure, the text can be restored |
| Menu                | Closed, open, selected item, submenu                      | Keyboard operable. Escape closes the current level and returns focus                                                  |
| Modal dialog        | Opening, confirmation, refusal, error                     | The title is accessible. Focus stays inside and returns to the initiator after closing                                |
| History and library | Loading, empty, no matches, error, data                   | First use differs from an empty search. Retrying a request keeps the filters                                          |
| Response stream     | Waiting, fragments, completion, cancellation, error       | A break is noticeable without colour. The screen reader does not get the whole response repeated on each fragment     |

## Check before handover

Check a narrow screen with the keyboard, tablet and desktop, text enlargement, light and dark themes. Move between routes and go back. Make sure that styles and scroll lock did not remain from the previous screen. Repeat the main path without a mouse and with reduced motion.

Compare long strings and wrapping in the [locales](../../apps/web/public/locales). Attach the route, window size, theme, state and check result to the review. For a changed interaction, extend the [browser tests](../../apps/web/tests).
