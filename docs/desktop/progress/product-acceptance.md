# Genyxo Desktop: product connection check and comparison

## Real account and models

| Boundary       | Acceptance                                                                                                                                                                                                                                                                                                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Entry point    | "Open web version" leads only to the official HTTPS Genyxo in the system browser, which manages the existing session itself. This is access to the standard product, not a native sign-in.                                                                                                                                                                         |
| Native account | A canonical origin and explicit server compatibility; separate browser consent, PKCE, one callback, a limited lifetime, revocation and refusal on another's/expired session. The WebView does not receive a cookie, bearer, verifier or provider keys; local tests do not use working accounts.                                                                    |
| Models         | Desktop gets the permitted IDs/availability from the Account API. A missing or unknown permission does not turn into a default model. A public per-request price or a reasoning setting is not assumed from the model name; only confirmed contract fields are displayed.                                                                                          |
| Chat           | The same server rule of access, calculation, charging and routing as for web. Text is visible before done. On EOF without done the result is not considered complete. Do not replace a confirmed Stop with closing the window. Check one request, replay, the real balance and ledger only with a separately agreed test budget; until then, stubs and no payment. |
| Data           | Do not read working documents, correspondence or production environment variables for the sake of a run. Do not promise history synchronization or organization projects until the real scope, revocation and integration on both surfaces are confirmed.                                                                                                          |

A release of the standard routes and use of a real provider do not follow from a successful local build. If the remote Account does not declare compatibility, the standard web stays the working option; Native does not disguise the unavailability.

## What "better" means and how to measure it

[The official Claude Desktop help](https://support.claude.com/en/articles/10065433-install-claude-desktop) already describes local files, several parallel pieces of work and the limitations of the Cowork environment. The presence of these features is not by itself an advantage of Genyxo.

1. **Provable result:** on the same synthetic [30 tasks](../fixtures/tasks.md), count successful results, the share of conclusions with a link to an exact line or artifact, and manual corrections. A strong demonstration: a CSV total and the source rows can be recalculated locally without sending the file.
2. **Stop and predictable cost:** count the time until an actually confirmed stop, the number of indeterminate runs and the difference between the estimate and the confirmed spend. Neither EOF nor a retry after an unknown result counts as success.
3. **Change control:** for identical Code tasks, count the share of cases where the user can select a hunk, see the exact version of the source and return the change without editing the source on their behalf. Application and automation are assessed separately and only in a permitted environment.

First local reproducibility, then the same versions of the screen, OS, account, model budget and inputs. If the models are not comparable, compare the whole scenario and state this explicitly. Publishing comparisons, buying a subscription and real requests are not part of the current check. There is no result of a comparative test yet.

## Check of the live surface on 2026-12-22

The official [Genyxo /chat](https://genyxo.com/chat) opened in a guest browser and showed sign-in and a choice of text, image and video modes. This is not a check of tariffs, of model availability for a specific account or of generation. GET https://genyxo.com/api/auth/native/capabilities returned HTTP 404. The native contract is not declared in the checked installation; the working portal stays in the browser. No model request, user session or charge was performed.

[The new ordinary Windows build was checked on the computer](windows-product-preview.md): the official browser chat opens; enabling real Native remains a separate server task.
