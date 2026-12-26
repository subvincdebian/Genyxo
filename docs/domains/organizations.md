# Организации, доступ и корпоративный вход

[Домены backend](README.md)

Для изменений роли или ключа проследите [контроллер](../../apps/backend/src/organizations/organizations.controller.ts), [ключи API](../../apps/backend/src/organizations/api-keys.service.ts) и [контекст tenant](../../apps/backend/src/organizations/tenant-context.service.ts). Сверьте членство, роль, область ключа, рабочее пространство и решение MCP-политики. Идентификатор из URL сам по себе не даёт доступа.

`TenantContextService.run` устанавливает контекст процесса. Для PostgreSQL [withTenantRls](../../packages/db/src/rls/postgres-rls.ts) отдельно задаёт контекст БД. Проверьте выполнение запросов на том же соединении в транзакции. С обычной ролью без BYPASSRLS вызовы через общий repository без контекста могут скрывать ключи и блокировать записи аудита. Проверяйте также повторное использование соединения другой организацией.

Для [SSO](../../apps/backend/src/enterprise-auth/sso.service.ts) проверьте связь callback с организацией и настройками подключения. Для [SCIM](../../apps/backend/src/enterprise-auth/scim.service.ts) проверьте отзыв доступа и повтор синхронизации. При смене провайдера проследите [ZDR](../../apps/backend/src/compliance/zdr.service.ts) и [BYOK](../../apps/backend/src/compliance/byok-crypto.service.ts) до реальной операции.

[Роли и политики](../../apps/backend/src/organizations/enterprise-phase7.spec.ts) · [MCP](../../apps/backend/src/organizations/mcp-policy.engine.spec.ts) · [Проверка на PostgreSQL](../../apps/backend/scripts/test-postgres-migrations.mjs)
