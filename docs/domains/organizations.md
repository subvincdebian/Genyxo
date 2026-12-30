# Organizations, access and enterprise sign-in

[Backend domains](README.md)

For role or key changes, trace the [controller](../../apps/backend/src/organizations/organizations.controller.ts), [API keys](../../apps/backend/src/organizations/api-keys.service.ts) and [tenant context](../../apps/backend/src/organizations/tenant-context.service.ts). Verify membership, role, key scope, workspace and the MCP policy decision. An identifier from the URL does not by itself grant access.

`TenantContextService.run` sets the process context. For PostgreSQL, [withTenantRls](../../packages/db/src/rls/postgres-rls.ts) sets the DB context separately. Check that queries run on the same connection in a transaction. With a regular role without BYPASSRLS, calls through a shared repository without context can hide keys and block audit writes. Also check reuse of a connection by another organization.

For [SSO](../../apps/backend/src/enterprise-auth/sso.service.ts), check the link of the callback to the organization and the connection settings. For [SCIM](../../apps/backend/src/enterprise-auth/scim.service.ts), check access revocation and sync retry. When changing provider, trace [ZDR](../../apps/backend/src/compliance/zdr.service.ts) and [BYOK](../../apps/backend/src/compliance/byok-crypto.service.ts) up to the real operation.

[Roles and policies](../../apps/backend/src/organizations/enterprise-phase7.spec.ts) · [MCP](../../apps/backend/src/organizations/mcp-policy.engine.spec.ts) · [PostgreSQL check](../../apps/backend/scripts/test-postgres-migrations.mjs)
