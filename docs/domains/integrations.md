# Connections and external actions

[Backend domains](README.md)

The [controller](../../apps/backend/src/integrations/integrations.controller.ts) separates plugin authorization and the callback of the provider family. Check the binding of the OAuth state to the user and PKCE in the [connections service](../../apps/backend/src/integrations/integrations.service.ts). When the encryption key is missing, check that connecting is unavailable and that the UI explains it.

[Tools](../../apps/backend/src/integrations/integration-tools.service.ts) use the authority of the connected account. Reading and proposing to send an email have different consequences. For an email, check the confirmation card before sending. Compare `POST /integrations/actions/:id/confirm` and `POST /integrations/actions/:id/cancel` for the owner, another account, a disabled plugin and a repeated request.

After a timeout, check the result with the provider before retrying. For MCP, check that the tool is still current at confirmation. Use test accounts and a substituted transport.

[OAuth and storage](../../apps/backend/src/integrations/integrations.service.spec.ts) · [Execution and confirmation](../../apps/backend/src/integrations/integration-tools.service.spec.ts)
