# Подключения и внешние действия

[Домены backend](README.md)

[Контроллер](../../apps/backend/src/integrations/integrations.controller.ts) разделяет авторизацию плагина и callback семейства провайдеров. Проверьте привязку состояния OAuth к пользователю и PKCE в [сервисе подключений](../../apps/backend/src/integrations/integrations.service.ts). При отсутствии ключа шифрования проверьте недоступность подключения и объяснение в UI.

[Инструменты](../../apps/backend/src/integrations/integration-tools.service.ts) используют полномочия подключённого аккаунта. Чтение и предложение отправить письмо имеют разные последствия. Для письма проверьте карточку подтверждения до отправки. Сравните `POST /integrations/actions/:id/confirm` и `POST /integrations/actions/:id/cancel` для владельца, другого аккаунта, отключённого плагина и повторного запроса.

После тайм-аута проверьте результат у провайдера перед повтором. Для MCP проверьте актуальность инструмента при подтверждении. Используйте тестовые аккаунты и подмену транспорта.

[OAuth и хранение](../../apps/backend/src/integrations/integrations.service.spec.ts) · [Выполнение и подтверждение](../../apps/backend/src/integrations/integration-tools.service.spec.ts)
