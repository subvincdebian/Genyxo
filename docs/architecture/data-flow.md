# Путь запроса и данных

[Контекст](system-context.md) · [Сервисы](services.md) · [Разбор сбоев](../runbooks/README.md)

## Выбор процесса

В [nginx](../../nginx/conf.d/default.conf) важен порядок совпадений. Для конкретного инцидента проверьте фактический ingress и используемый домен.

| Путь                                                    | Назначение в nginx                              |
| ------------------------------------------------------- | ----------------------------------------------- |
| `/api/*`, `/auth/*`                                     | Next.js и соответствующие серверные обработчики |
| `/socket.io/*`                                          | Отдельный upstream NestJS с `ip_hash`           |
| `/v1/messages`, `/v1/chat/completions`, `/v1/streams/*` | Go AI Gateway                                   |
| Остальные `/v1/*`, `/payment/*`, `/chat/webhook/video`  | NestJS                                          |

В Go зарегистрирован и `POST /v1/realtime/sessions`. Показанный nginx направляет этот путь по общему правилу в NestJS. Перед подключением клиента установите, какой процесс реально принимает запрос.

## Ответ модели и возобновление

1. [HTTP-обработчик](../../apps/ai-gateway/internal/httpapi/server.go) проверяет право на отправку. [Движок](../../apps/ai-gateway/internal/gateway/engine.go) работает с [маршрутизатором провайдеров](../../apps/ai-gateway/internal/providers/router.go).
2. При потоковом режиме клиент отслеживает идентификатор потока и последнего обработанного события. Для возобновления предусмотрен `GET /v1/streams/{stream_id}/events` с `Last-Event-ID` и отдельным правом чтения.
3. [Конфигурация запуска](../../apps/ai-gateway/cmd/ai-gateway/main.go) выбирает Redis Streams либо память процесса. При смене реплики локальная история может быть недоступна. Сверьте TTL и предел длины истории до автоматического повтора генерации. Ожидание провайдера ограничивают `PROVIDER_HEADER_TIMEOUT` (до первого ответа) и `PROVIDER_IDLE_TIMEOUT` (между частями), по умолчанию 120 секунд. `AI_GATEWAY_MODELS` задаёт список для `GET /v1/models`.

## Выполнение инструментов

[BrowserService](../../apps/backend/src/chat/agent/browser.service.ts) обращается к маршрутам `/session/{id}/{action}`. Если сервер вернул `needsConfirmation`, сравните действие, origin и подтверждение перед продолжением. [SandboxService](../../apps/backend/src/chat/sandbox/sandbox.service.ts) передаёт выполнение в `/run` отдельного процесса. Для обоих путей отделяйте проверку пользователя в API от проверки служебного токена исполнителем.

## Фоновая обработка

Для генерации медиа проследите [workflow](../../apps/workers/src/workflows/media-generation.workflow.ts), [activity](../../apps/workers/src/activities/media.activities.ts) и [служебный controller](../../apps/backend/src/temporal/internal-workers.controller.ts). Сопоставьте резервирование, завершение и возврат средств по одной операции. Потеря ответа после записи требует сверки состояния перед повтором. Для BullMQ действует [другая модель запуска](../adr/0004-workers.md).
