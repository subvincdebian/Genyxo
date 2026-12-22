# Аналитика и состояние сервисов

[Домены backend](README.md)

Для нового события `POST /analytics/events` проверьте допустимое имя и метки в [сервисе аналитики](../../apps/backend/src/analytics/analytics.service.ts). Сравните агрегирование повторов и ответ при недоступной БД. Ошибка записи события может не прерывать пользовательское действие. Перед изменением хранения изучите [ClickHouse](../../apps/backend/src/analytics/clickhouse.service.ts).

[Health](../../apps/backend/src/health/health.controller.ts) различает доступность процесса и готовность зависимостей. При отказе Redis или БД проверьте `/health/readiness` отдельно от `/health/live`. Для [Prometheus](../../apps/backend/src/metrics/metrics.controller.ts) проверьте формат ответа и отсутствие пользовательских идентификаторов в метках.

[Оповещения](../../apps/backend/src/alerts/alerts.service.ts) объединяют повторы в заданном окне. Проверьте две реплики, отсутствие каналов и экранирование текста с подменой доставки.

[События](../../apps/backend/src/analytics/analytics.service.spec.ts) · [Readiness](../../apps/backend/src/health/health.controller.spec.ts) · [Метрики](../../apps/backend/src/metrics/metrics.controller.spec.ts) · [Оповещения](../../apps/backend/src/alerts/alerts.service.spec.ts)
