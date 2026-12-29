# Домены backend

Выберите сценарий и откройте только соответствующий раздел. Маршруты указаны относительно NestJS. Для проверки конкретного теста из корня передайте путь относительно backend, например `pnpm --filter subscription-api-backend run test --runInBand src/payment/payment.service.spec.ts`. Ссылки на тесты показывают ближайшие примеры. Дополнительные сценарии в разделах служат критериями проверки.

| Сценарий                                                     | Каталоги                                                                                                                                                                                                              |
| ------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Аккаунт и сессии](authentication.md)                        | [auth](../../apps/backend/src/auth), [users](../../apps/backend/src/users), [profile](../../apps/backend/src/profile), [account-data](../../apps/backend/src/account-data), [email](../../apps/backend/src/email)     |
| [Покупки, кредиты и счета](billing.md)                       | [billing](../../apps/backend/src/billing), [payment](../../apps/backend/src/payment), [transactions](../../apps/backend/src/transactions), [invoices](../../apps/backend/src/invoices)                                |
| [Диалоги, модели и рабочее пространство](chat.md)            | [chat](../../apps/backend/src/chat)                                                                                                                                                                                   |
| [Организации, доступ и корпоративный вход](organizations.md) | [organizations](../../apps/backend/src/organizations), [enterprise-auth](../../apps/backend/src/enterprise-auth), [compliance](../../apps/backend/src/compliance)                                                     |
| [Подключения и внешние действия](integrations.md)            | [integrations](../../apps/backend/src/integrations)                                                                                                                                                                   |
| [Администрирование, аудит и обращения](operations.md)        | [admin](../../apps/backend/src/admin), [staff](../../apps/backend/src/staff), [audit](../../apps/backend/src/audit), [support](../../apps/backend/src/support), [notifications](../../apps/backend/src/notifications) |
| [Фоновые операции и хранение](execution.md)                  | [queues](../../apps/backend/src/queues), [temporal](../../apps/backend/src/temporal), [database](../../apps/backend/src/database), [common](../../apps/backend/src/common)                                            |
| [Аналитика и состояние сервисов](observability.md)           | [analytics](../../apps/backend/src/analytics), [health](../../apps/backend/src/health), [metrics](../../apps/backend/src/metrics), [alerts](../../apps/backend/src/alerts)                                            |

Портал команды, роли и показатели описаны [отдельно](admin.md).

[Архитектура](../architecture.md) · [Карта документации](../README.md)
